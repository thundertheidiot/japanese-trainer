import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { afterMarkedKnown } from './grammar.ts'
import { afterAnswer, skillId, splitSkill } from './schedule.ts'
import type { CheckRequest, CheckResult, FailedSentence, HistoryRow, ItemStat, StoryEpisode, StoryLookup, StoryReply, StoryState, StudyEvent, SyncRequest, SyncResponse } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
/** Devices get lookups this long, for the end of the episode. Those that are still trouble words stay longer. */
const LOOKUP_DAYS = 30

/** Everything the trainer and the AI know about the learner, in one SQLite file. */
export class Store {
  #db: DatabaseSync
  /**
   * When each history row last changed, counted since the server started. Kept in memory only: after a restart, which may
   * come with a restored backup, every device gets everything once.
   */
  #changed = new Map<string, number>()
  #changes = 0
  /** The same for the lookups, all together. */
  #lookupsChanged = 0
  #started = randomUUID()

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.#db = new DatabaseSync(path)
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, last INTEGER NOT NULL, stat TEXT);
      CREATE TABLE IF NOT EXISTS events (
        uid TEXT PRIMARY KEY, at INTEGER NOT NULL, item_id TEXT NOT NULL, prompt TEXT NOT NULL,
        reading TEXT, meaning TEXT, mode TEXT NOT NULL, correct INTEGER NOT NULL, wrong TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_at ON events (at);
      CREATE INDEX IF NOT EXISTS events_item ON events (item_id, at);
      CREATE TABLE IF NOT EXISTS practice (
        id INTEGER PRIMARY KEY, at INTEGER NOT NULL, ja TEXT NOT NULL, en TEXT NOT NULL,
        direction TEXT NOT NULL, grammar TEXT, answer TEXT NOT NULL, verdict TEXT NOT NULL, feedback TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rounds (
        uid TEXT PRIMARY KEY, at INTEGER NOT NULL, mode TEXT NOT NULL, source TEXT NOT NULL, items INTEGER NOT NULL,
        correct INTEGER NOT NULL, seconds REAL NOT NULL, wpm REAL, accuracy REAL
      );
      CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS anki_log (id INTEGER PRIMARY KEY, card INTEGER NOT NULL, ease INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS awards (id TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (id, day)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS episodes (day TEXT PRIMARY KEY, at INTEGER NOT NULL, episode TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lookups (
        day TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL, reading TEXT NOT NULL, meaning TEXT NOT NULL,
        joined INTEGER, PRIMARY KEY (day, id)
      ) WITHOUT ROWID;
    `)
    this.#upgrade()
  }

  /** Columns added after the first version. */
  #upgrade(): void {
    const add = (table: string, column: string, type: string) => {
      if (this.#db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(column)) return false
      this.#db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
      return true
    }
    // When each item's progress was last reset; answers from before that never count again.
    if (add('history', 'reset_at', 'INTEGER NOT NULL DEFAULT 0')) this.#db.exec('UPDATE history SET reset_at = last WHERE stat IS NULL')
    // Studied words in a practice sentence, and which of them were missed.
    add('practice', 'words', "TEXT NOT NULL DEFAULT '[]'")
    add('practice', 'missed', "TEXT NOT NULL DEFAULT '[]'")
    // A redo round needs the word ids and readings, not just the names in the history.
    add('practice', 'retry_words', "TEXT NOT NULL DEFAULT '[]'")
    this.#db.exec('BEGIN')
    try {
      if (add('practice', 'retry_pending', 'INTEGER NOT NULL DEFAULT 0')) {
        this.#db.exec(`UPDATE practice SET retry_pending = 1 WHERE verdict IN ('close', 'wrong') AND id IN (
          SELECT MAX(id) FROM practice WHERE direction IN ('ja-en', 'en-ja')
          GROUP BY ja, en, direction, COALESCE(grammar, '')
        )`)
      }
      this.#db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS practice_retry ON practice (ja, en, direction, COALESCE(grammar, '')) WHERE retry_pending = 1;
        CREATE INDEX IF NOT EXISTS practice_retry_order ON practice (id) WHERE retry_pending = 1;
        COMMIT;
      `)
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
    // The other item of a duel.
    add('events', 'against', 'TEXT')
  }

  /**
   * Merge a device's changes and return the history, or just what's new to that device. Answers are applied to the server's own
   * schedule, so a device that hadn't caught up yet doesn't replace months of progress with one answer.
   */
  sync(req: SyncRequest): SyncResponse {
    const get = this.#db.prepare('SELECT last, stat, reset_at FROM history WHERE id = ?')
    const set = this.#db.prepare(
      `INSERT INTO history (id, last, stat, reset_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET last = excluded.last, stat = excluded.stat, reset_at = excluded.reset_at`,
    )
    const putEvent = this.#db.prepare('INSERT OR IGNORE INTO events (uid, at, item_id, prompt, reading, meaning, mode, correct, wrong, against) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const eventsAfter = this.#db.prepare('SELECT at, correct FROM events WHERE item_id = ? AND at > ? ORDER BY at')
    const load = (id: string) => {
      const r = get.get(id)
      return r ? { last: r.last as number, stat: r.stat ? (JSON.parse(r.stat as string) as ItemStat) : null, resetAt: r.reset_at as number } : null
    }
    const save = (id: string, stat: ItemStat | null, resetAt: number) => {
      set.run(id, stat?.last ?? resetAt, stat && JSON.stringify(stat), resetAt)
      this.#changed.set(id, ++this.#changes)
    }

    // Older versions of the app sent a reset as a row without progress.
    const resets = { ...req.resets }
    for (const [id, row] of Object.entries(req.rows)) if (!row.stat) resets[id] = Math.max(resets[id] ?? 0, row.last)

    const lookups = validLookups(req.lookups)

    this.#db.exec('BEGIN')
    try {
      for (const [id, at] of Object.entries(resets)) {
        const mine = load(id)
        if (mine && mine.resetAt >= at) continue
        // The reset may arrive after answers given later on another device: keep just those.
        let stat: ItemStat | null = null
        for (const e of eventsAfter.all(id, at)) stat = afterAnswer(stat, !!e.correct, e.at as number)
        save(id, stat, at)
        const { id: word, skill } = splitSkill(id)
        if (skill === 'meaning' && this.#db.prepare('DELETE FROM lookups WHERE id = ? AND at <= ?').run(word, at).changes) this.#lookupsChanged = ++this.#changes
      }
      // Another device may have answered since: that says more than "I know this". Older answers don't.
      for (const [id, at] of Object.entries(req.known ?? {})) {
        const mine = load(id)
        if (Math.max(mine?.stat?.last ?? 0, mine?.resetAt ?? 0) < at) save(id, afterMarkedKnown(mine?.stat, id, at), mine?.resetAt ?? 0)
      }
      const answered = new Set(req.events.map((e) => e.itemId))
      /** Items whose sent progress was taken over, which already includes the answers sent along. */
      const taken = new Set<string>()
      for (const [id, { stat }] of Object.entries(req.rows)) {
        if (!stat) continue
        const mine = load(id)
        // Progress from before there were events, or whose events were dropped.
        const extra = !!mine && !mine.resetAt && !answered.has(id) && stat.last > mine.last && stat.seen >= (mine.stat?.seen ?? 0)
        if (mine && !extra) continue
        save(id, stat, 0)
        taken.add(id)
      }
      for (const e of [...req.events].sort((x, y) => x.at - y.at)) {
        const isNew = putEvent.run(e.uid, e.at, e.itemId, e.prompt, e.reading ?? null, e.meaning ?? null, e.mode, e.correct ? 1 : 0, JSON.stringify(e.wrong), e.against ?? null).changes
        const mine = load(e.itemId)
        if (!isNew || taken.has(e.itemId) || e.at <= (mine?.resetAt ?? 0)) continue
        save(e.itemId, afterAnswer(mine?.stat, e.correct, e.at), mine?.resetAt ?? 0)
      }
      const putRound = this.#db.prepare('INSERT OR IGNORE INTO rounds VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      for (const r of req.rounds ?? []) putRound.run(r.uid, r.at, r.mode, r.source, r.items, r.correct, r.seconds, r.wpm ?? null, r.accuracy ?? null)
      this.#addLookups(lookups, (id) => load(skillId(id, 'meaning'))?.resetAt ?? 0)
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
    const rows: Record<string, HistoryRow> = {}
    const cursor = `${this.#started}:${this.#changes}`
    const [started, seen] = String(req.since ?? '').split(':')
    if (started === this.#started && Number(seen) >= 0) {
      const ids = new Set([...Object.keys(resets), ...Object.keys(req.known ?? {}), ...Object.keys(req.rows), ...req.events.map((e) => e.itemId)])
      for (const [id, change] of this.#changed) if (change > Number(seen)) ids.add(id)
      for (const id of ids) {
        const mine = load(id)
        if (mine) rows[id] = { last: mine.last, stat: mine.stat }
      }
      // A device takes the reply to what it sent as a sign that it arrived.
      return { rows, cursor, ...((req.lookups?.length || this.#lookupsChanged > Number(seen)) && { lookups: this.#lookups(lookups) }) }
    }
    for (const r of this.#db.prepare('SELECT id, last, stat FROM history').all())
      rows[r.id as string] = { last: r.last as number, stat: r.stat ? (JSON.parse(r.stat as string) as ItemStat) : null }
    return { rows, cursor, lookups: this.#lookups(lookups) }
  }

  /** The first lookup of a word in an episode counts, and the first time that was finished. */
  #addLookups(lookups: StoryLookup[], resetAt: (id: string) => number): void {
    const put = this.#db.prepare(`INSERT INTO lookups (day, id, at, text, reading, meaning, joined) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (day, id) DO UPDATE SET at = MIN(at, excluded.at), joined = MIN(COALESCE(joined, excluded.joined), COALESCE(excluded.joined, joined))
      WHERE excluded.at < at OR (excluded.joined IS NOT NULL AND (joined IS NULL OR excluded.joined < joined))`)
    for (const l of lookups) {
      // From a device that hadn't heard of the reset.
      if (l.at <= resetAt(l.id)) continue
      if (put.run(l.day, l.id, l.at, l.text, l.reading, l.meaning, l.joined ?? null).changes) this.#lookupsChanged = ++this.#changes
    }
  }

  /** Recent ones, those not asked about since, however old, and the ones just `sent`. */
  #lookups(sent: StoryLookup[]): StoryLookup[] {
    const rows = this.#db.prepare(`SELECT l.* FROM lookups l LEFT JOIN history h ON h.id = l.id || '#meaning'
      WHERE l.at >= ? OR (l.id NOT LIKE 'word:%' AND (h.last IS NULL OR h.last <= l.at))
        OR EXISTS (SELECT 1 FROM json_each(?) s WHERE s.value ->> 0 = l.day AND s.value ->> 1 = l.id)
      ORDER BY l.at`).all(Date.now() - LOOKUP_DAYS * DAY, JSON.stringify(sent.map((l) => [l.day, l.id])))
    return rows.map(({ joined, ...l }) => ({ ...l, ...(joined !== null && { joined }) }) as unknown as StoryLookup)
  }

  /** A complete copy in a new file, also while the database is in use. */
  async copyTo(path: string): Promise<void> {
    await backup(this.#db, path)
  }

  /** Returns the id of the stored answer. */
  addPractice(req: CheckRequest, result: CheckResult, now = Date.now()): number {
    const { ja, en } = req.sentence
    const pending = result.verdict !== 'correct'
    this.#db.exec('BEGIN')
    try {
      // Only the latest attempt can be in the queue, but every attempt stays in the history.
      this.#db.prepare("UPDATE practice SET retry_pending = 0 WHERE retry_pending = 1 AND ja = ? AND en = ? AND direction = ? AND COALESCE(grammar, '') = ?")
        .run(ja, en, req.direction, req.grammar ?? '')
      const { lastInsertRowid } = this.#db.prepare(`INSERT INTO practice (at, ja, en, direction, grammar, answer, verdict, feedback, words, missed, retry_pending, retry_words)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          now, ja, en, req.direction, req.grammar || null, req.answer, result.verdict, result.feedback,
          JSON.stringify(req.words.map((w) => w.text)), JSON.stringify(req.words.filter((w) => result.missedIds.includes(w.id)).map((w) => w.text)),
          Number(pending), JSON.stringify(pending ? req.words : []),
        )
      this.#db.exec('COMMIT')
      return Number(lastInsertRowid)
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
  }

  /** The learner says an answer was right after all: nothing of the mistake is kept. False when there is no such answer. */
  overrule(id: number): boolean {
    return !!this.#db.prepare("UPDATE practice SET verdict = 'correct', feedback = '', missed = '[]', retry_pending = 0, retry_words = '[]' WHERE id = ?").run(id).changes
  }

  /** Oldest pending attempt first, so an unsuccessful redo goes to the back. */
  failedSentences(count: number): FailedSentence[] {
    return this.#db.prepare(`SELECT ja, en, direction, grammar, answer, verdict, feedback, retry_words
      FROM practice WHERE retry_pending = 1 ORDER BY id LIMIT ?`).all(count).map((r) => {
      const words: FailedSentence['words'] = JSON.parse(r.retry_words as string)
      return {
        sentence: { ja: r.ja as string, en: r.en as string, wordIds: words.map((w) => w.id) },
        words, direction: r.direction as FailedSentence['direction'], grammar: (r.grammar as string | null) || undefined,
        previous: { answer: r.answer as string, verdict: r.verdict as FailedSentence['previous']['verdict'], feedback: r.feedback as string },
      }
    })
  }

  addNote(author: string, text: string, now = Date.now()): void {
    this.#db.prepare('INSERT INTO notes (at, author, text) VALUES (?, ?, ?)').run(now, author, text)
  }

  /** One story episode per study day; the first one stays. */
  addEpisode(e: StoryEpisode, now = Date.now()): void {
    this.#db.prepare('INSERT OR IGNORE INTO episodes VALUES (?, ?, ?)').run(e.day, now, JSON.stringify(e))
  }

  /** Puts new versions in the place of the episodes of the same days: all or none. */
  replaceEpisodes(episodes: StoryEpisode[], now = Date.now()): void {
    const put = this.#db.prepare('INSERT OR REPLACE INTO episodes VALUES (?, ?, ?)')
    this.#db.exec('BEGIN')
    try {
      for (const e of episodes) put.run(e.day, now, JSON.stringify(e))
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
  }

  episode(day: string): StoryEpisode | null {
    const row = this.#db.prepare('SELECT episode FROM episodes WHERE day = ?').get(day)
    return row ? JSON.parse(row.episode as string) : null
  }

  /** Adds what the learner wrote about an episode; the oldest go when there are very many. */
  addReply(day: string, reply: StoryReply, max: number): StoryEpisode | null {
    const e = this.episode(day)
    if (!e) return null
    e.replies = [...(e.replies ?? []), reply].slice(-max)
    this.#db.prepare('UPDATE episodes SET episode = ? WHERE day = ?').run(JSON.stringify(e), day)
    return e
  }

  /** Newest first. */
  episodeList(): StoryState['episodes'] {
    return this.#db.prepare("SELECT day, episode ->> 'number' AS number, episode ->> 'title' AS title FROM episodes ORDER BY day DESC").all() as unknown as StoryState['episodes']
  }

  addAnkiLog(rows: { id: number; card: number; ease: number }[]): void {
    const put = this.#db.prepare('INSERT OR IGNORE INTO anki_log VALUES (?, ?, ?)')
    this.#db.exec('BEGIN')
    try {
      for (const r of rows) put.run(r.id, r.card, r.ease)
      this.#db.exec('COMMIT')
    } catch (e) {
      this.#db.exec('ROLLBACK')
      throw e
    }
  }

  /** Something earned on a day; `once` in a lifetime, else once a day. */
  addAward(id: string, day: string, once = false): void {
    if (once && this.#db.prepare('SELECT 1 FROM awards WHERE id = ?').get(id)) return
    this.#db.prepare('INSERT OR IGNORE INTO awards VALUES (?, ?)').run(id, day)
  }

  awards(): { id: string; day: string }[] {
    return this.#db.prepare('SELECT id, day FROM awards').all() as { id: string; day: string }[]
  }

  /** Settings all devices share, as JSON. */
  setting<T>(name: string): T | null {
    const row = this.#db.prepare('SELECT value FROM settings WHERE name = ?').get(name)
    return row ? (JSON.parse(row.value as string) as T) : null
  }

  setSetting(name: string, value: unknown): void {
    this.#db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, JSON.stringify(value))
  }

  /** Schedules of the grammar points met so far, by item id. */
  grammarStats(): Record<string, ItemStat> {
    const rows = this.#db.prepare("SELECT id, stat FROM history WHERE id LIKE 'grammar:%' AND stat IS NOT NULL").all()
    return Object.fromEntries(rows.map((r) => [r.id as string, JSON.parse(r.stat as string) as ItemStat]))
  }

  /** The learner at a glance: what an AI needs to pick up where the last session left off. */
  profile(days = 30, now = Date.now()) {
    const since = now - days * DAY
    const totals = this.#db
      .prepare('SELECT COUNT(*) AS answered, COALESCE(SUM(correct), 0) AS correct FROM events WHERE at >= ?')
      .get(since)!
    const weak = this.#db
      .prepare(
        `SELECT item_id AS id, prompt, reading, meaning, COUNT(*) AS seen, SUM(1 - correct) AS missed,
                json_group_array(json(wrong)) AS wrong, MAX(at) AS lastSeen
         FROM events WHERE at >= ? GROUP BY item_id HAVING missed > 0
         ORDER BY missed DESC, 1.0 * missed / COUNT(*) DESC LIMIT 40`,
      )
      .all(since)
      .map((r) => ({
        ...r,
        lastSeen: new Date(r.lastSeen as number).toISOString(),
        wrong: [...new Set((JSON.parse(r.wrong as string) as string[][]).flat().filter(Boolean))].slice(0, 5),
      }))
    const iso = (r: Record<string, unknown>) => ({ ...r, at: new Date(r.at as number).toISOString() })
    return {
      days,
      drills: { answered: totals.answered as number, correctFirstTry: totals.correct as number },
      weak,
      sentenceMistakes: this.#db
        .prepare("SELECT at, ja, en, direction, grammar, answer, verdict, feedback FROM practice WHERE at >= ? AND verdict != 'correct' ORDER BY at DESC, id DESC LIMIT 20")
        .all(since)
        .map(iso),
      notes: this.#db.prepare('SELECT at, author, text FROM notes ORDER BY at DESC, id DESC LIMIT 20').all().map(iso),
    }
  }

  /** Rows of a read-only query, for server/learner.ts. */
  all(sql: string, ...params: (string | number)[]): Record<string, unknown>[] {
    return this.#db.prepare(sql).all(...params)
  }
}

/** What can be kept of what a device sent. Refusing the rest would keep everything else on that device waiting too. */
function validLookups(lookups: unknown, now = Date.now()): StoryLookup[] {
  const time = (t: unknown): t is number => typeof t === 'number' && t > 0 && Number.isFinite(t)
  return (Array.isArray(lookups) ? lookups : []).flatMap((l) => {
    if (!l || !/^\d{4}-\d\d-\d\d$/.test(l.day) || typeof l.id !== 'string' || !l.id || l.id.length > 200 || !time(l.at)) return []
    const [text, reading, meaning] = [l.text, l.reading, l.meaning].map((s) => (typeof s === 'string' ? s.slice(0, 500) : ''))
    // A clock that is ahead would keep an answer from clearing it.
    const past = (t: number) => Math.min(Math.floor(t), now)
    return [{ day: l.day, id: l.id, at: past(l.at), text, reading, meaning, ...(time(l.joined) && { joined: past(l.joined) }) }]
  })
}

export type Profile = ReturnType<Store['profile']>
export type { StudyEvent }
