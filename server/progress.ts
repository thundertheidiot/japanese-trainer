import { randomUUID } from 'node:crypto'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { GRAMMAR } from './grammar.ts'
import { items } from './learner.ts'
import { afterAnswer, growth, KNOWN_BOX, stageOf, studyDay } from './schedule.ts'
import type { Store } from './store.ts'
import type { Badge, ItemStat, Plant, ProgressState, Quest } from './types.ts'

/**
 * XP, levels, streaks, quests and the garden. All of it is worked out from the answers that are stored
 * anyway, so it's the same on every device and can't get out of step with them.
 *
 * XP is for learning, not for clicking: a word pays once a day, and most when it was remembered after a
 * longer wait than before, which can't be hurried.
 */

const DAY = 24 * 60 * 60 * 1000
/** No study day begins in the middle of one, not even where clocks are half or three quarters of an hour off. */
const SLOT = 15 * 60 * 1000
/** For the day's first right answer on an item, by how much it takes to give one. */
const RIGHT: Record<string, number> = { type: 1, sentences: 1, grid: 2, single: 2, match: 2, duel: 2, meaning: 3, listen: 4, dictation: 4, produce: 4, story: 4, build: 4, conjugate: 3, sense: 3 }
/** For the day's first wrong one: trying counts. */
const TRIED = 1
/** Times the new box, for each step up the schedule, and once more on reaching "known". */
const STEP = 2
const KNOWN = 20
const SENTENCE: Record<string, number> = { correct: 8, close: 5, wrong: 2 }
const STORY = 20
const CARD = 3
const QUEST = 25
const ALL_QUESTS = 50

/** A day with less doesn't keep a streak going: about ten answers. */
const DAY_COUNTS = 20
const CHARM_EVERY = 7
const MAX_CHARMS = 2
export const GOALS = [100, 200, 400]

/** XP needed to reach a level: quick at first, about level 15 after a month of 300 a day, 60 after a year. */
export const xpFor = (level: number): number => (level <= 1 ? 0 : Math.round((60 * (level - 1) ** 1.8) / 10) * 10)
export function levelOf(xp: number): number {
  let level = 1
  while (xpFor(level + 1) <= xp) level++
  return level
}
const RANKS: [from: number, ja: string, en: string][] = [
  [1, 'たまご', 'egg'], [5, 'ひよこ', 'chick'], [10, 'うさぎ', 'rabbit'], [15, 'たぬき', 'raccoon dog'], [20, 'きつね', 'fox'], [27, 'さる', 'monkey'],
  [35, 'おおかみ', 'wolf'], [45, 'くま', 'bear'], [55, 'とら', 'tiger'], [70, 'りゅう', 'dragon'], [90, 'かみさま', 'god'],
]

/** What happened on one study day. */
interface Tally {
  xp: number
  /** Right first answers of the day by mode. */
  right: Record<string, number>
  /** Items that went up a step. */
  steps: number
  cards: number
  sentences: number
  story: boolean
  cleanDuel: boolean
}
interface Totals {
  days: Map<string, Tally>
  known: number
  listened: number
  grammar: number
  duels: number
  stories: number
  cards: number
}

/** What has been counted so far, and up to where. Everything is only ever added to the tables it comes from. */
interface Counted extends Totals {
  /** By item, going by the answers alone: forgetting progress to earn it again doesn't pay. */
  stats: Map<string, { stat: ItemStat | null; rightOn: string; wrongOn: string; known: boolean }>
  /** The day each card was last seen, and whether it was right then. */
  seen: Map<number, string>
  event: number
  lastAnswer: number
  practice: number
  round: number
  card: number
  /** How many reviews were counted. */
  reviews: number
}
const nothing = (): Counted => ({
  days: new Map(), known: 0, listened: 0, grammar: 0, duels: 0, stories: 0, cards: 0,
  stats: new Map(), seen: new Map(), event: 0, lastAnswer: -Infinity, practice: 0, round: 0, card: 0, reviews: 0,
})

/** Years of answers take a while to go through, and this is asked for after every drill. */
const counted = new WeakMap<Store, Counted>()

/** For when something that may have been counted was changed, rather than added. */
export const recount = (store: Store): void => void counted.delete(store)

function tallies(store: Store): Totals {
  const before = counted.get(store)
  // Not kept if it fails halfway.
  counted.delete(store)
  const now = (before && countNew(store, before)) ?? countNew(store, nothing())!
  counted.set(store, now)
  return now
}

/** Adds what was stored since. Null, with nothing changed, when some of it belongs before what was counted already. */
function countNew(store: Store, c: Counted): Counted | null {
  // The index on `at` helps with all of them, but would be gone through from start to end to find the few new ones.
  const answers = store.all(`SELECT rowid AS row, at, item_id, mode, correct FROM events ${c.event ? 'NOT INDEXED' : ''} WHERE rowid > ? ORDER BY at, rowid`, c.event)
  if (answers.length && (answers[0].at as number) < c.lastAnswer) return null
  // Reviews are numbered by their time, so a late one from another device has a lower number.
  const reviews = store.all('SELECT id, card, ease FROM anki_log WHERE id > ? ORDER BY id', c.card)
  if (c.reviews + reviews.length !== store.all('SELECT COUNT(*) AS n FROM anki_log')[0].n) return null

  const { days, stats, seen } = c
  // Answers come in order, so nearly all are on the same day as the one before.
  let same = { from: 0, to: 0, day: '' }
  const dayOf = (at: number) => {
    if (at < same.from || at >= same.to) {
      const from = Math.floor(at / SLOT) * SLOT
      same = { from, to: from + SLOT, day: studyDay(from) }
    }
    return same.day
  }
  const on = (at: unknown): [Tally, string] => {
    const day = dayOf(at as number)
    let t = days.get(day)
    if (!t) days.set(day, (t = { xp: 0, right: {}, steps: 0, cards: 0, sentences: 0, story: false, cleanDuel: false }))
    return [t, day]
  }

  for (const e of answers) {
    c.event = Math.max(c.event, e.row as number)
    c.lastAnswer = e.at as number
    const [t, day] = on(e.at)
    const id = e.item_id as string
    const mode = e.mode as string
    let s = stats.get(id)
    if (!s) stats.set(id, (s = { stat: null, rightOn: '', wrongOn: '', known: false }))
    const before = s.stat?.box ?? 0
    s.stat = afterAnswer(s.stat, !!e.correct, e.at as number)
    if (!e.correct) {
      if (s.wrongOn !== day && s.rightOn !== day) t.xp += TRIED
      s.wrongOn = day
      continue
    }
    if (s.rightOn !== day) {
      s.rightOn = day
      t.xp += RIGHT[mode] ?? 1
      t.right[mode] = (t.right[mode] ?? 0) + 1
      if (mode === 'listen' || mode === 'dictation') c.listened++
    }
    if (s.stat.box > before) {
      t.steps++
      t.xp += STEP * s.stat.box
      if (s.stat.box >= KNOWN_BOX && !s.known) {
        s.known = true
        t.xp += KNOWN
        c.known++
        // Each point once, however many ways it's practiced.
        if (id.startsWith('grammar:') && !id.includes('#')) c.grammar++
      }
    }
  }
  for (const p of store.all('SELECT id, at, verdict FROM practice WHERE id > ? ORDER BY id', c.practice)) {
    c.practice = p.id as number
    const [t] = on(p.at)
    t.sentences++
    t.xp += SENTENCE[p.verdict as string] ?? 0
  }
  for (const r of store.all('SELECT rowid AS row, at, mode, items, correct FROM rounds WHERE rowid > ? ORDER BY rowid', c.round)) {
    c.round = r.row as number
    if (r.mode !== 'duel' && r.mode !== 'story') continue
    const [t] = on(r.at)
    if (r.mode === 'duel') {
      c.duels++
      if (r.items === r.correct) t.cleanDuel = true
    } else if (!t.story) {
      t.story = true
      c.stories++
      t.xp += STORY
    }
  }
  for (const r of reviews) {
    c.card = r.id as number
    c.reviews++
    const [t, day] = on(r.id)
    const card = r.card as number
    // A card comes back until it's right; it counts when it is, or once for trying.
    if (seen.get(card) === `${day} right`) continue
    const right = (r.ease as number) > 1
    if (right) {
      t.cards++
      c.cards++
      t.xp += CARD
    } else if (seen.get(card) !== day) t.xp += TRIED
    seen.set(card, right ? `${day} right` : day)
  }
  return c
}

/** Days in a row. Every 7th earns a charm (お守り), which is used up on a missed day instead of the streak. */
export function streakOf(active: (day: string) => boolean, first: string, today: string): { days: number; charms: number; best: number } {
  let days = 0
  let charms = 0
  let best = 0
  // Noon, so that changing clocks never skip a date.
  for (let at = Date.parse(`${first}T12:00:00Z`); ; at += DAY) {
    const day = new Date(at).toISOString().slice(0, 10)
    if (day > today) break
    if (active(day)) {
      days++
      best = Math.max(best, days)
      if (days % CHARM_EVERY === 0) charms = Math.min(MAX_CHARMS, charms + 1)
    } else if (day === today) break
    else if (charms) charms--
    else days = 0
  }
  return { days, charms, best }
}

type Task = Omit<Quest, 'done' | 'xp'> & { count: (t: Tally) => number }
const sum = (t: Tally, ...modes: string[]) => modes.reduce((n, m) => n + (t.right[m] ?? 0), 0)
/** One of each group a day: remembering, understanding, and something different. */
const TASKS: Task[][] = [
  [
    { id: 'cards', text: 'Get 25 Anki cards right', goal: 25, go: 'review', count: (t) => t.cards },
    { id: 'meanings', text: 'Recall 15 meanings', goal: 15, go: 'drill', count: (t) => sum(t, 'meaning') },
    { id: 'steps', text: 'Move 15 words up a step', goal: 15, go: 'drill', count: (t) => t.steps },
  ],
  [
    { id: 'story', text: "Read today's story and answer its questions", goal: 1, go: 'story', count: (t) => Number(t.story) },
    { id: 'sentences', text: 'Translate 3 sentences', goal: 3, go: 'sentences', count: (t) => t.sentences },
  ],
  [
    { id: 'listen', text: 'Understand 8 recordings', goal: 8, go: 'listen', count: (t) => sum(t, 'listen', 'dictation') },
    { id: 'duel', text: 'Win a duel without a miss', goal: 1, go: 'mixups', count: (t) => Number(t.cleanDuel) },
    { id: 'speed', text: 'Speed type 40 words', goal: 40, go: 'anki', count: (t) => sum(t, 'type') },
  ],
]
/** Instead of the story and sentences. The latter work without an AI too, but other quests would change the XP of days gone by. */
const NO_AI: Task = { id: 'readings', text: 'Read 20 words', goal: 20, go: 'anki', count: (t) => sum(t, 'single', 'grid', 'type') }

function tasksFor(day: string, ai: boolean): Task[] {
  const n = Math.floor(Date.parse(day) / DAY)
  return TASKS.map((group, i) => (i === 1 && !ai ? NO_AI : group[(n + i) % group.length]))
}

const EMPTY: Tally = { xp: 0, right: {}, steps: 0, cards: 0, sentences: 0, story: false, cleanDuel: false }

const PLANT = /^(anki:\d+$|vocab:|phrase:|hiragana:|katakana:)/

function garden(store: Store, now: number): Plant[] {
  const plants = new Map<string, Plant & { points: number }>()
  for (const i of items(store, now)) {
    if (!PLANT.test(i.id) || i.skill === 'grammar') continue
    let p = plants.get(i.id)
    if (!p) plants.set(i.id, (p = { id: i.id, prompt: i.prompt, reading: i.reading, meaning: i.meaning, stage: 0, thirsty: [], points: 0 }))
    // A word heard in a sentence has the sentence as its prompt.
    if (i.skill !== 'listening' || [...i.prompt].length < [...p.prompt].length) Object.assign(p, { prompt: i.prompt, reading: i.reading, meaning: i.meaning })
    p.points += growth(i.id, i.box)
    if (i.status === 'due') p.thirsty.push(i.skill)
  }
  return [...plants.values()].map(({ points, ...p }) => ({ ...p, stage: stageOf(points) }))
}

const BADGES: { id: string; name: string; about: string; goal: number; count: (x: { totals: Totals; best: number; level: number; blooming: number; quests: number }) => number }[] = [
  { id: 'streak-7', name: 'One week', about: '7 days in a row', goal: 7, count: (x) => x.best },
  { id: 'streak-30', name: 'One month', about: '30 days in a row', goal: 30, count: (x) => x.best },
  { id: 'streak-100', name: 'Hundred days', about: '100 days in a row', goal: 100, count: (x) => x.best },
  { id: 'known-25', name: 'It sticks', about: '25 things known for a week or more', goal: 25, count: (x) => x.totals.known },
  { id: 'known-250', name: 'It really sticks', about: '250 things known for a week or more', goal: 250, count: (x) => x.totals.known },
  { id: 'bloom-1', name: 'First flower', about: 'A word you can read, understand and hear', goal: 1, count: (x) => x.blooming },
  { id: 'bloom-100', name: 'Flower field', about: '100 words in bloom', goal: 100, count: (x) => x.blooming },
  { id: 'cards-1000', name: 'Card shark', about: '1,000 Anki cards right', goal: 1000, count: (x) => x.totals.cards },
  { id: 'cards-10000', name: 'Card legend', about: '10,000 Anki cards right', goal: 10000, count: (x) => x.totals.cards },
  { id: 'stories-10', name: 'Page turner', about: '10 stories read', goal: 10, count: (x) => x.totals.stories },
  { id: 'stories-100', name: 'Bookworm', about: '100 stories read', goal: 100, count: (x) => x.totals.stories },
  { id: 'grammar-10', name: 'Builder', about: '10 grammar points known', goal: 10, count: (x) => x.totals.grammar },
  { id: 'grammar-61', name: 'Architect', about: '61 grammar points known', goal: 61, count: (x) => x.totals.grammar },
  { id: 'grammar-all', name: 'Master builder', about: `All ${GRAMMAR.length} grammar points known`, goal: GRAMMAR.length, count: (x) => x.totals.grammar },
  { id: 'listen-200', name: 'Good ears', about: '200 recordings understood', goal: 200, count: (x) => x.totals.listened },
  { id: 'duels-25', name: 'Duellist', about: '25 duels fought', goal: 25, count: (x) => x.totals.duels },
  { id: 'quests-50', name: 'Adventurer', about: '50 quests done', goal: 50, count: (x) => x.quests },
]

export function progress(store: Store, ai: boolean, now = Date.now()): ProgressState {
  const today = studyDay(now)
  const totals = tallies(store)

  // Quests are written down when they're done, so their XP stays whatever becomes of the list above.
  // Yesterday's too: a phone may only now have sent what was done offline.
  for (const day of [studyDay(now - DAY), today]) {
    const tasks = tasksFor(day, ai)
    const t = totals.days.get(day)
    const done = t ? tasks.filter((k) => k.count(t) >= k.goal) : []
    for (const k of done) store.addAward(`quest:${k.id}`, day)
    if (done.length === tasks.length) store.addAward('quests', day)
  }
  let quests = 0
  const bonus = new Map<string, number>()
  for (const { id, day } of store.awards()) {
    if (id !== 'quests' && !id.startsWith('quest:')) continue
    if (id !== 'quests') quests++
    if (totals.days.has(day)) bonus.set(day, (bonus.get(day) ?? 0) + (id === 'quests' ? ALL_QUESTS : QUEST))
  }

  const xpOn = (day: string) => (totals.days.get(day)?.xp ?? 0) + (bonus.get(day) ?? 0)
  const xp = [...totals.days.keys()].reduce((n, day) => n + xpOn(day), 0)
  const level = levelOf(xp)
  const first = [...totals.days.keys()].reduce((a, b) => (a < b ? a : b), today)
  const { best, ...streak } = streakOf((day) => xpOn(day) >= DAY_COUNTS, first, today)
  const plants = garden(store, now)

  const known = { totals, best, level, blooming: plants.filter((p) => p.stage === 4).length, quests }
  for (const b of BADGES) if (b.count(known) >= b.goal) store.addAward(`badge:${b.id}`, today, true)
  const earned = new Map(store.awards().map((a) => [a.id, a.day]))
  const [, ja, en] = RANKS.findLast(([from]) => level >= from)!
  return {
    xp, level, into: xp - xpFor(level), size: xpFor(level + 1) - xpFor(level), rank: { ja, en },
    today: { day: today, xp: xpOn(today), goal: store.setting<number>('goal') ?? GOALS[1] },
    streak: { ...streak, safe: xpOn(today) >= DAY_COUNTS },
    quests: tasksFor(today, ai).map(({ count, ...k }) => ({ ...k, done: Math.min(k.goal, count(totals.days.get(today) ?? EMPTY)), xp: QUEST })),
    badges: BADGES.map(({ count, ...b }): Badge => ({ ...b, earned: earned.get(`badge:${b.id}`) ?? null, done: Math.min(b.goal, count(known)) })),
    days: Array.from({ length: 14 }, (_, i) => studyDay(now - (13 - i) * DAY)).map((day) => ({ day, xp: xpOn(day) })),
    garden: plants,
  }
}

/** Phones sync late, so look a few days back each time. */
const OVERLAP = 7 * DAY
const PAUSE = 60_000
/** Set until the whole log was read. Stored, as a restart in between would lose what is older for good. */
const READ_ALL = 'anki-log-all'

/** Copies Anki's review log, so reviews count wherever they were done. */
export class AnkiLog {
  #store: Store
  #anki: AnkiCall
  #at = 0
  #running: Promise<void> | null = null

  constructor(store: Store, anki: AnkiCall) {
    this.#store = store
    this.#anki = anki
  }

  /** Never fails: without Anki the reviews known so far have to do. */
  update(now = Date.now()): Promise<void> {
    if (now - this.#at < PAUSE) return this.#running ?? Promise.resolve()
    this.#at = now
    return (this.#running = this.#fetch().finally(() => (this.#running = null)))
  }

  /** Looks again next time, however soon that is. `all`: other cards came in, whose reviews may be of any age. */
  stale(all = false): void {
    if (all) this.#store.setSetting(READ_ALL, randomUUID())
    this.#at = 0
  }

  async #fetch(): Promise<void> {
    try {
      const last = (this.#store.all('SELECT MAX(id) AS id FROM anki_log')[0].id as number | null) ?? 0
      const all = this.#store.setting<string>(READ_ALL)
      const startID = all ? 0 : Math.max(0, last - OVERLAP)
      for (const deck of await this.#anki<string[]>('deckNames')) {
        const rows = await this.#anki<number[][]>('cardReviews', { deck, startID })
        // Grade 0 is a manual reschedule.
        this.#store.addAnkiLog(rows.map(([id, card, , ease]) => ({ id, card, ease })).filter((r) => r.ease > 0))
      }
      // More may have come in meanwhile.
      if (all && this.#store.setting<string>(READ_ALL) === all) this.#store.setSetting(READ_ALL, null)
    } catch (e) {
      if (!(e instanceof AnkiCallError)) console.error(e)
    }
  }
}
