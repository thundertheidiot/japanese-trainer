import { AnkiCallError, type AnkiCall } from './anki.ts'
import { KNOWN_BOX, splitSkill, studyDay, type Skill } from './schedule.ts'
import type { Store } from './store.ts'
import type { ItemStat } from './types.ts'

/** Questions about how the learner is doing, answered from everything stored. Used by the MCP server. */

const DAY = 24 * 60 * 60 * 1000
const iso = (ms: unknown) => new Date(ms as number).toISOString()
const percent = (part: number, all: number) => (all ? Math.round((1000 * part) / all) / 10 : null)

export type Status = 'due' | 'learning' | 'known'

function statusOf(s: ItemStat, now: number): Status {
  return s.due <= now ? 'due' : s.box >= KNOWN_BOX ? 'known' : 'learning'
}

/** What an item is, from its id without the skill: "katakana:シ", "vocab:学校|がっこう", "anki:123", "grammar:te-iru". */
const kindOf = (id: string) => id.slice(0, id.indexOf(':'))
/** The item as shown, for progress from before answers were stored one by one. */
const promptFrom = (id: string) => id.slice(id.indexOf(':') + 1).split('|')[0]

/** Grammar is recognised in stories, or used to build sentences, which is production. */
type Tested = Skill | 'grammar'

/** An id from the history as agents see it: the item, and separately what was tested. */
function parseId(key: string): { id: string; skill: Tested } {
  const { id, skill } = splitSkill(key)
  return { id, skill: kindOf(id) === 'grammar' && skill === 'reading' ? 'grammar' : skill }
}

/** One schedule: an item appears once for each skill it was tested on. */
interface Item {
  id: string
  skill: Tested
  kind: string
  prompt: string
  reading: string | null
  meaning: string | null
  status: Status
  box: number
  seen: number
  misses: number
  due: string
  lastSeen: string
}

export function items(store: Store, now = Date.now()): Item[] {
  return store
    .all(
      `SELECT h.id, h.stat, e.prompt, e.reading, e.meaning FROM history h
       LEFT JOIN events e ON e.uid = (SELECT uid FROM events WHERE item_id = h.id ORDER BY at DESC LIMIT 1)
       WHERE h.stat IS NOT NULL`,
    )
    .map((r) => {
      const { id, skill } = parseId(r.id as string)
      const s = JSON.parse(r.stat as string) as ItemStat
      return {
        id, skill, kind: kindOf(id), prompt: (r.prompt as string) ?? promptFrom(id), reading: r.reading as string | null, meaning: r.meaning as string | null,
        status: statusOf(s, now), box: s.box, seen: s.seen, misses: s.misses, due: iso(s.due), lastSeen: iso(s.last),
      }
    })
}

/** Study days in a row up to today, or up to yesterday if today hasn't started yet. */
function streak(days: Set<string>, now: number): number {
  let at = days.has(studyDay(now)) ? now : now - DAY
  let n = 0
  while (days.has(studyDay(at))) {
    n++
    at -= DAY
  }
  return n
}

export function overview(store: Store, days: number, now = Date.now()) {
  const since = now - days * DAY
  const byDay = new Map<string, { answers: number; correct: number; minutes: number; sentences: number; sentencesCorrect: number }>()
  const day = (at: unknown) => {
    const key = studyDay(at as number)
    if (!byDay.has(key)) byDay.set(key, { answers: 0, correct: 0, minutes: 0, sentences: 0, sentencesCorrect: 0 })
    return byDay.get(key)!
  }
  for (const e of store.all("SELECT at, correct FROM events WHERE at >= ? AND mode != 'sentences'", since)) {
    const d = day(e.at)
    d.answers++
    d.correct += e.correct as number
  }
  for (const r of store.all('SELECT at, seconds FROM rounds WHERE at >= ?', since)) day(r.at).minutes += (r.seconds as number) / 60
  for (const p of store.all('SELECT at, verdict FROM practice WHERE at >= ?', since)) {
    const d = day(p.at)
    d.sentences++
    if (p.verdict === 'correct') d.sentencesCorrect++
  }
  const studied = new Set(store.all('SELECT at FROM events UNION ALL SELECT at FROM practice').map((r) => studyDay(r.at as number)))
  const counts: Record<string, Record<Status, number>> = {}
  for (const i of items(store, now)) (counts[i.skill === 'reading' || i.skill === 'grammar' ? i.kind : `${i.kind} (${i.skill})`] ??= { due: 0, learning: 0, known: 0 })[i.status]++
  const { weak, notes, drills } = store.profile(days, now)
  return {
    days,
    streakDays: streak(studied, now),
    drills: { ...drills, percentCorrect: percent(drills.correctFirstTry, drills.answered) },
    byDay: [...byDay].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, d]) => ({ date, ...d, minutes: Math.round(d.minutes * 10) / 10 })),
    byMode: store
      .all('SELECT mode, COUNT(*) AS answers, SUM(correct) AS correct FROM events WHERE at >= ? GROUP BY mode ORDER BY answers DESC', since)
      .map((r) => ({ ...r, percentCorrect: percent(r.correct as number, r.answers as number) })),
    itemsByKind: counts,
    weakest: weak.slice(0, 10).map((w) => ({ ...w, ...parseId((w as unknown as { id: string }).id) })),
    notes: notes.slice(0, 5),
  }
}

export function answers(store: Store, q: { days: number; result?: string; mode?: string; search?: string; limit: number; offset: number }, now = Date.now()) {
  const where = ['at >= ?']
  const params: (string | number)[] = [now - q.days * DAY]
  if (q.result) where.push(`correct = ${q.result === 'correct' ? 1 : 0}`)
  if (q.mode) {
    where.push('mode = ?')
    params.push(q.mode)
  }
  if (q.search) {
    // Not LIKE, where % and _ in the text would mean something.
    where.push('(instr(item_id, ?) OR instr(prompt, ?) OR instr(reading, ?) OR instr(lower(meaning), lower(?)))')
    params.push(q.search, q.search, q.search, q.search)
  }
  const sql = `FROM events WHERE ${where.join(' AND ')}`
  return {
    total: store.all(`SELECT COUNT(*) AS n ${sql}`, ...params)[0].n as number,
    answers: store
      .all(`SELECT at, item_id AS id, prompt, reading, meaning, mode, correct, wrong, against ${sql} ORDER BY at DESC, uid LIMIT ? OFFSET ?`, ...params, q.limit, q.offset)
      .map((r) => ({ ...r, at: iso(r.at), correct: !!r.correct, wrong: JSON.parse(r.wrong as string), ...parseId(r.id as string), against: r.against ? parseId(r.against as string).id : undefined })),
  }
}

export function findItems(store: Store, q: { search?: string; status?: string; kind?: string; skill?: string; sort?: string; limit: number; offset: number }, now = Date.now()) {
  const text = q.search?.toLowerCase()
  const found = items(store, now).filter(
    (i) =>
      (!q.status || i.status === q.status) &&
      (!q.kind || i.kind === q.kind) &&
      (!q.skill || i.skill === q.skill) &&
      (!text || [i.id, i.prompt, i.reading, i.meaning].some((s) => s?.toLowerCase().includes(text))),
  )
  const by = { misses: (a: Item, b: Item) => b.misses - a.misses, due: (a: Item, b: Item) => (a.due < b.due ? -1 : 1), recent: (a: Item, b: Item) => (a.lastSeen > b.lastSeen ? -1 : 1) }
  found.sort(by[(q.sort as keyof typeof by) ?? 'recent'])
  return { total: found.length, items: found.slice(q.offset, q.offset + q.limit) }
}

export function sentences(store: Store, q: { days: number; verdict?: string; limit: number; offset: number }, now = Date.now()) {
  const params: (string | number)[] = [now - q.days * DAY, ...(q.verdict ? [q.verdict] : [])]
  const sql = `FROM practice WHERE at >= ?${q.verdict ? ' AND verdict = ?' : ''}`
  return {
    total: store.all(`SELECT COUNT(*) AS n ${sql}`, ...params)[0].n as number,
    sentences: store
      .all(`SELECT at, ja, en, direction, grammar, answer, verdict, feedback, words, missed ${sql} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`, ...params, q.limit, q.offset)
      .map((r) => ({ ...r, at: iso(r.at), words: JSON.parse(r.words as string), missed: JSON.parse(r.missed as string) })),
  }
}

export function rounds(store: Store, q: { days: number; mode?: string; limit: number; offset: number }, now = Date.now()) {
  const params: (string | number)[] = [now - q.days * DAY, ...(q.mode ? [q.mode] : [])]
  const sql = `FROM rounds WHERE at >= ?${q.mode ? ' AND mode = ?' : ''}`
  return {
    total: store.all(`SELECT COUNT(*) AS n ${sql}`, ...params)[0].n as number,
    rounds: store
      .all(`SELECT at, mode, source, items, correct, seconds, wpm, accuracy ${sql} ORDER BY at DESC LIMIT ? OFFSET ?`, ...params, q.limit, q.offset)
      .map((r) => ({ ...r, at: iso(r.at) })),
  }
}

const STUCK_DAYS = 30
/** Failed on this many different days, or this many times in all. A new card is often failed a few times on its first day. */
const STUCK_ON = 3
const STUCK_TIMES = 5
/** Days with nothing but right answers after which a card is off the list. */
const CLEAN_DAYS = 3
const MAX_STUCK = 20

/** Ids of the Anki cards that keep being failed, from the copy of Anki's log: the least recovered first, then the most failed. */
export function stuckCards(store: Store, now = Date.now()): number[] {
  const cards = new Map<number, { failedOn: Set<string>; times: number; cleanOn: Set<string> }>()
  for (const r of store.all('SELECT id, card, ease FROM anki_log WHERE id >= ? ORDER BY id', now - STUCK_DAYS * DAY)) {
    const day = studyDay(r.id as number)
    let c = cards.get(r.card as number)
    if (!c) cards.set(r.card as number, (c = { failedOn: new Set(), times: 0, cleanOn: new Set() }))
    if (r.ease === 1) {
      c.failedOn.add(day)
      c.times++
      c.cleanOn.clear()
    } else if (!c.failedOn.has(day)) c.cleanOn.add(day)
  }
  return [...cards]
    .filter(([, c]) => (c.failedOn.size >= STUCK_ON || c.times >= STUCK_TIMES) && c.cleanOn.size < CLEAN_DAYS)
    .sort(([, a], [, b]) => a.cleanOn.size - b.cleanOn.size || b.times - a.times)
    .slice(0, MAX_STUCK)
    .map(([id]) => id)
}

const plain = (html: string) => html.replace(/\[sound:[^\]]*\]/g, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

/** Reviews of one Anki deck, wherever they were done, from Anki's own log. */
export async function ankiReviews(anki: AnkiCall, deck: string | null, days: number, now = Date.now()) {
  const decks = await anki<string[]>('deckNames')
  // Asking AnkiConnect about a deck that doesn't exist creates it.
  if (!deck || !decks.includes(deck)) throw new AnkiCallError(`Choose one of these decks: ${decks.join(', ')}`)
  const log = (await anki<number[][]>('cardReviews', { deck, startID: now - days * DAY }))
    .map(([id, card, , ease, , lastIvl, , time]) => ({ id, card, ease, lastIvl, time }))
    // Grade 0 is a manual reschedule.
    .filter((r) => r.ease > 0)
  const stats = Object.values(await anki<Record<string, Record<string, number>>>('getDeckStats', { decks: [deck] }))[0]
  const byDay = new Map<string, { reviews: number; again: number; minutes: number }>()
  const failed = new Map<number, number>()
  for (const r of log) {
    const key = studyDay(r.id)
    const d = byDay.get(key) ?? { reviews: 0, again: 0, minutes: 0 }
    d.reviews++
    d.minutes += r.time / 60_000
    if (r.ease === 1) {
      d.again++
      failed.set(r.card, (failed.get(r.card) ?? 0) + 1)
    }
    byDay.set(key, d)
  }
  /** Share remembered among cards last seen at least a day before, as Anki counts it. */
  const retention = (from: number, to: number) => {
    const some = log.filter((r) => r.lastIvl >= from && r.lastIvl < to)
    return { reviews: some.length, percentRemembered: percent(some.filter((r) => r.ease > 1).length, some.length) }
  }
  const worst = [...failed].sort((a, b) => b[1] - a[1]).slice(0, 20)
  const cards = worst.length ? await anki<{ cardId: number; interval: number; lapses: number; fields: Record<string, { value: string; order: number }> }[]>('cardsInfo', { cards: worst.map(([id]) => id) }) : []
  const info = new Map(cards.map((c) => [c.cardId, c]))
  return {
    deck,
    days,
    leftToday: { new: stats?.new_count ?? 0, learning: stats?.learn_count ?? 0, review: stats?.review_count ?? 0 },
    retention: { young: retention(1, 21), mature: retention(21, Infinity) },
    byDay: [...byDay].sort(([a], [b]) => (a < b ? 1 : -1)).map(([date, d]) => ({ date, ...d, minutes: Math.round(d.minutes * 10) / 10 })),
    mostFailed: worst.map(([id, times]) => {
      const c = info.get(id)
      const fields = Object.entries(c?.fields ?? {}).sort(([, a], [, b]) => a.order - b.order)
      return {
        timesFailed: times, cardId: id, lapses: c?.lapses, intervalDays: c?.interval,
        fields: Object.fromEntries(fields.map(([k, f]) => [k, plain(f.value).slice(0, 120)] as const).filter(([, v]) => v).slice(0, 4)),
      }
    }),
  }
}
