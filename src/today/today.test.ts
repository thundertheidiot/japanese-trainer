import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { history, recordAnswer, resetHistory } from '../lib/history.svelte'
import { buildDrill, studyDay, troubleIds } from './today'

const stat = (misses: number, due: number) => ({ box: 0, due, seen: 5, misses, last: 0 })

it('starts a new study day at 4am', () => {
  expect(studyDay(new Date(2026, 4, 2, 3, 59).getTime())).toBe('2026-05-01')
  expect(studyDay(new Date(2026, 4, 2, 4, 0).getTime())).toBe('2026-05-02')
})

it('drills due misses, worst first', () => {
  expect(troubleIds({ a: stat(1, 0), b: stat(3, 0), never: stat(0, 0), later: stat(9, 100) }, 50)).toEqual(['b', 'a'])
})

it('keeps the skills apart, and leaves grammar questions to the story', () => {
  const stats = { a: stat(1, 0), 'b#meaning': stat(3, 0), 'c#listening': stat(1, 0), 'grammar:te-iru': stat(9, 0) }
  expect(troubleIds(stats, 50)).toEqual(['a'])
  expect(troubleIds(stats, 50, 'meaning')).toEqual(['b'])
  expect(troubleIds(stats, 50, 'listening')).toEqual(['c'])
})

/** Notes by id: word, reading, meaning, sentence. */
const NOTES: Record<number, string[]> = {
  1: ['聞く', 'きく', 'to ask', '母に<b>聞いて</b>。'],
  2: ['聞く', 'きく', 'to hear', '音楽を<b>聞きます</b>。'],
  3: ['犬', 'いぬ', 'dog', '<b>犬</b>です。'],
  4: ['猫', 'ねこ', 'cat', '<b>猫</b>です。'],
  5: ['ち', '', '', ''],
}
/** Answers searches from `found`, by a part of the query. */
const fakeAnki = (found: Record<string, number[]>) =>
  vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
    const { action, params } = JSON.parse(init.body)
    const result =
      action === 'findNotes'
        ? (Object.entries(found).find(([q]) => params.query.includes(q))?.[1] ?? [])
        : params.notes.map((noteId: number) => ({
            noteId, modelName: 'M', tags: [],
            fields: Object.fromEntries(['Word', 'Reading', 'Meaning', 'Sentence'].map((k, order) => [k, { value: NOTES[noteId][order], order }])),
          }))
    return { json: async () => ({ result, error: null }) }
  })
beforeEach(() => resetHistory())
afterEach(() => vi.unstubAllGlobals())
const miss = (id: string) => recordAnswer({ id, prompt: '' }, false, { now: 5, mode: 'single' })

it('asks for the meaning of failed words, and the reading of misread ones', async () => {
  fakeAnki({ 'rated:2:1': [1], 'nid:': [3, 4], '聞く': [1, 2] })
  miss('anki:3#meaning')
  miss('anki:4')
  miss('katakana:シ')
  const d = await buildDrill('x')
  expect(d.meaning.map((i) => i.id)).toEqual(['anki:1', 'anki:3'])
  expect(d.reading.map((i) => i.id).sort()).toEqual(['anki:4', 'katakana:シ'])
  expect([d.failed, d.trouble]).toEqual([1, 1])
  // The other 聞く isn't in the drill, but the learner knows it.
  expect(d.meaning[0]).toMatchObject({ shared: true, context: { before: '母に', word: '聞いて', after: '。' } })
  expect(d.meaning[1].shared).toBeUndefined()
  expect(history['anki:1']).toBeUndefined()
})

it("falls back to this week's words", async () => {
  fakeAnki({ 'rated:7': [3] })
  expect(await buildDrill('x')).toMatchObject({ meaning: [{ id: 'anki:3' }], reading: [], failed: 0, trouble: 0 })
  expect(await buildDrill(null)).toMatchObject({ meaning: [], reading: [] })
})

it('asks how failed cards without English are read, such as kana', async () => {
  fakeAnki({ 'rated:2:1': [5, 1], '聞く': [1, 2] })
  const d = await buildDrill('x')
  expect(d.meaning.map((i) => i.id)).toEqual(['anki:1'])
  expect(d.reading.map((i) => i.id)).toEqual(['anki:5'])
})

it("doesn't let missed meanings crowd out misread words", async () => {
  for (let i = 100; i < 250; i++) miss(`anki:${i}#meaning`)
  miss('anki:3')
  const queries: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
    const { action, params } = JSON.parse(init.body)
    if (action === 'findNotes') queries.push(params.query)
    return { json: async () => ({ result: [], error: null }) }
  })
  await buildDrill('x')
  expect(queries.some((q) => /nid:3\)/.test(q))).toBe(true)
})

it('keeps the 4am day when the clocks change', () => {
  // Not 03:59: some countries skip that hour on these nights.
  for (const [m, day] of [[2, 29], [9, 25]]) {
    expect(studyDay(new Date(2026, m, day, 2, 59).getTime())).toBe(studyDay(new Date(2026, m, day - 1, 12).getTime()))
    expect(studyDay(new Date(2026, m, day, 4, 0).getTime())).toBe(studyDay(new Date(2026, m, day, 12).getTime()))
  }
})
