import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { AnkiLog, levelOf, progress, streakOf, xpFor } from './progress.ts'
import { studyDay } from './schedule.ts'
import { Store } from './store.ts'
import type { StudyEvent } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
/** Noon, so that a few minutes either way stay on the same study day. */
const NOW = new Date(2026, 5, 15, 12).getTime()
let n = 0
const answer = (itemId: string, at = NOW, over: Partial<StudyEvent> = {}): StudyEvent => ({ uid: String(n++), at, itemId, prompt: '犬', reading: 'いぬ', meaning: 'dog', mode: 'meaning', correct: true, wrong: [], ...over })
const make = (events: StudyEvent[], more = {}) => {
  const s = new Store(':memory:')
  s.sync({ resets: {}, rows: {}, events, ...more })
  return s
}
const xp = (events: StudyEvent[]) => progress(make(events), true, NOW).xp

it('pays for a word once a day, however often it is drilled', () => {
  const once = xp([answer('anki:1#meaning')])
  expect(once).toBe(3 + 2)
  expect(xp(Array.from({ length: 50 }, (_, i) => answer('anki:1#meaning', NOW + i * 1000)))).toBe(once)
  expect(xp([answer('anki:1', NOW, { mode: 'type' })])).toBeLessThan(once)
  // Trying counts a little, but not on top of being right.
  expect(xp([answer('a:1', NOW, { correct: false }), answer('a:1', NOW + 1, { correct: false })])).toBe(1)
})

it('pays most for remembering after longer and longer waits', () => {
  const days = [0, 1, 3, 7]
  const all = days.map((d) => answer('anki:1#meaning', NOW - (7 - d) * DAY))
  const gained = days.map((_, i) => xp(all.slice(0, i + 1)) - xp(all.slice(0, i)))
  expect(gained).toEqual([5, 7, 9, 3 + 8 + 20])
})

it('does not pay again after progress was reset', () => {
  const s = make([answer('anki:1#meaning', NOW - 1000)])
  const before = progress(s, true, NOW).xp
  s.sync({ resets: { 'anki:1#meaning': NOW - 500 }, rows: {}, events: [answer('anki:1#meaning', NOW)] })
  expect(progress(s, true, NOW).xp).toBe(before)
})

it('levels up quickly at first, then more slowly', () => {
  expect([0, 59, 60, 9000, 110000].map(levelOf)).toEqual([1, 1, 2, 17, 66])
  for (let l = 2; l < 100; l++) expect(xpFor(l + 1) - xpFor(l)).toBeGreaterThanOrEqual(xpFor(l) - xpFor(l - 1))
})

it('saves the streak with a charm, once', () => {
  const run = (pattern: string) => {
    const { days, charms } = streakOf((day) => pattern[(Date.parse(day) - Date.parse('2026-03-01')) / DAY] === 'x', '2026-03-01', new Date(Date.parse('2026-03-01') + (pattern.length - 1) * DAY).toISOString().slice(0, 10))
    return [days, charms]
  }
  expect(run('xxx')).toEqual([3, 0])
  expect(run('xxx.')).toEqual([3, 0]) // today isn't over
  expect(run('xxx.x')).toEqual([1, 0])
  expect(run('xxxxxxx.x')).toEqual([8, 0])
  expect(run('xxxxxxx..x')).toEqual([1, 0])
  // Over the days the clocks change, too.
  expect(run('x'.repeat(40))).toEqual([40, 2])
})

it('has three quests a day, pays for each once and for all of them extra', () => {
  const s = make([])
  const { quests } = progress(s, true, NOW)
  expect(quests).toHaveLength(3)
  expect(progress(s, false, NOW).quests.some((q) => ['story', 'sentences'].includes(q.go))).toBe(false)
  // Enough of everything to finish whichever three it is.
  const events = Array.from({ length: 60 }, (_, i) => answer(`anki:${i}#meaning`, NOW - 1000 + i)).concat(
    Array.from({ length: 60 }, (_, i) => answer(`anki:${i}#listening`, NOW - 1000 + i, { mode: 'listen' })), Array.from({ length: 60 }, (_, i) => answer(`anki:${i}`, NOW - 1000 + i, { mode: 'type' })),
  )
  const round = { at: NOW, source: 'x', items: 8, correct: 8, seconds: 1 }
  s.sync({ resets: {}, rows: {}, events, rounds: [{ uid: 'd', mode: 'duel', ...round }, { uid: 's', mode: 'story', ...round }] })
  s.addAnkiLog(Array.from({ length: 30 }, (_, i) => ({ id: NOW + i, card: i, ease: 3 })))
  for (let i = 0; i < 3; i++) s.addPractice({ sentence: { ja: '', en: '', wordIds: [] }, words: [], direction: 'ja-en', answer: '' }, { verdict: 'wrong', feedback: '', missedIds: [] }, NOW)
  const a = progress(s, true, NOW)
  expect(a.quests.every((q) => q.done === q.goal)).toBe(true)
  const plain = 60 * (3 + 2) + 60 * (4 + 2) + 60 * (1 + 2) + 20 + 30 * 3 + 3 * 2
  expect(a.xp).toBe(plain + 3 * 25 + 50)
  expect(progress(s, true, NOW).xp).toBe(a.xp)
})

it('counts Anki reviews from its log: a card once a day, when it is finally right', async () => {
  const s = new Store(':memory:')
  const starts: number[] = []
  const rows = [[NOW, 1, 0, 1], [NOW + 1, 1, 0, 1], [NOW + 2, 1, 0, 3], [NOW + 3, 1, 0, 3], [NOW + 4, 2, 0, 0], [NOW - DAY, 1, 0, 2]]
  const anki: AnkiCall = async (action, params) => {
    if (action === 'cardReviews') starts.push(params!.startID as number)
    return (action === 'deckNames' ? ['A', 'A::B'] : rows) as never
  }
  const log = new AnkiLog(s, anki)
  await log.update(NOW)
  await log.update(NOW + 1000)
  expect(starts).toEqual([0, 0])
  expect(progress(s, true, NOW)).toMatchObject({ xp: 1 + 3 + 3, today: { xp: 4 } })
  log.stale()
  await log.update(NOW + 2000)
  expect(starts.at(-1)).toBeGreaterThan(0)
  // Anki being away changes nothing.
  await new AnkiLog(s, async () => { throw new AnkiCallError('gone') }).update(NOW)
  expect(progress(s, true, NOW).xp).toBe(7)
})

it('reads the whole log again when other cards came in, until that worked', async () => {
  const s = new Store(':memory:')
  let rows = [[NOW, 1, 0, 3]]
  let away = false
  const anki: AnkiCall = async (action, params) => {
    if (away) throw new AnkiCallError('gone')
    return (action === 'deckNames' ? ['A'] : rows.filter(([id]) => id > (params!.startID as number))) as never
  }
  const count = () => s.all('SELECT COUNT(*) AS n FROM anki_log')[0].n
  await new AnkiLog(s, anki).update(NOW)
  rows = [[NOW - 400 * DAY, 2, 0, 3], [NOW - 30 * DAY, 2, 0, 3], ...rows]
  const log = new AnkiLog(s, anki)
  log.stale(true)
  away = true
  await log.update(NOW)
  expect(count()).toBe(1)
  // Also after a restart.
  away = false
  await new AnkiLog(s, anki).update(NOW)
  expect(count()).toBe(3)
  // Then it's back to what is new.
  rows.push([NOW - 300 * DAY, 3, 0, 3])
  await new AnkiLog(s, anki).update(NOW)
  expect(count()).toBe(3)
})

it('comes to the same whether it counts bit by bit or all at once, also when things arrive late', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'trainer-')), 'trainer.db')
  const s = new Store(path)
  const seen: number[] = []
  const check = () => {
    const now = progress(s, true, NOW)
    // Another store on the same file has counted nothing yet.
    expect(progress(new Store(path), true, NOW)).toEqual(now)
    seen.push(now.xp)
  }
  const send = (events: StudyEvent[], rounds: object[] = []) => s.sync({ resets: {}, rows: {}, events, rounds: rounds as never })
  const round = (uid: string, mode: string, at: number) => ({ uid, mode, at, source: 'x', items: 8, correct: 8, seconds: 1 })
  send([answer('anki:1', NOW - 5 * DAY), answer('anki:2', NOW - 5 * DAY, { correct: false })], [round('a', 'story', NOW - 5 * DAY)])
  check()
  check()
  send([answer('anki:1', NOW - 2 * DAY), answer('anki:3', NOW - 2 * DAY)], [round('b', 'single', NOW), round('c', 'duel', NOW)])
  s.addPractice({ sentence: { ja: '', en: '', wordIds: [] }, words: [], direction: 'ja-en', answer: '' }, { verdict: 'correct', feedback: '', missedIds: [] }, NOW)
  s.addAnkiLog([{ id: NOW - DAY, card: 1, ease: 1 }, { id: NOW, card: 1, ease: 3 }])
  check()
  // From a phone that was offline: before what's counted already.
  send([answer('anki:1', NOW - 4 * DAY), answer('anki:2', NOW - 3 * DAY)])
  check()
  s.addAnkiLog([{ id: NOW - DAY + 1, card: 1, ease: 3 }])
  check()
  s.addAnkiLog([{ id: NOW - 3 * DAY, card: 2, ease: 3 }, { id: NOW + 1, card: 2, ease: 3 }])
  check()
  expect(seen[1]).toBe(seen[0])
  expect(new Set(seen).size).toBe(seen.length - 1)
})

it('counts a grammar point once, however it is practiced', () => {
  const known = (id: string, mode: string) => [15, 14, 12, 8].map((d) => answer(id, NOW - d * DAY, { mode }))
  const { badges } = progress(make([...known('grammar:o', 'story'), ...known('grammar:o#production', 'build')]), true, NOW)
  expect(badges.find((b) => b.id === 'grammar-10')).toMatchObject({ done: 1 })
})

it('grows a plant by all three skills, and shows which are due', () => {
  const well = (id: string, mode: string) => [15, 14, 12, 8].map((d) => answer(id, NOW - d * DAY, { mode, prompt: mode === 'listen' ? 'これは犬です。' : '犬' }))
  const [one] = progress(make(well('anki:1', 'single')), true, NOW).garden
  expect(one).toMatchObject({ id: 'anki:1', stage: 2, thirsty: ['reading'] })
  const all = make([...well('anki:1#listening', 'listen'), ...well('anki:1', 'single'), ...well('anki:1#meaning', 'meaning'), ...well('hiragana:あ', 'grid'), answer('grammar:wa'), answer('sentence:x')])
  const { garden, badges } = progress(all, true, NOW)
  expect(garden.map((p) => [p.id, p.prompt, p.stage]).sort()).toEqual([['anki:1', '犬', 4], ['hiragana:あ', '犬', 4]])
  expect(badges.find((b) => b.id === 'bloom-1')!.earned).toBe(studyDay(NOW))
  // A badge stays, even when the flower wilts.
  all.sync({ resets: { 'anki:1': NOW, 'anki:1#meaning': NOW, 'hiragana:あ': NOW }, rows: {}, events: [] })
  expect(progress(all, true, NOW + 5 * DAY).badges.find((b) => b.id === 'bloom-1')!.earned).toBe(studyDay(NOW))
})
