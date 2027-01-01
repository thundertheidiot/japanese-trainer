import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { history, recordAnswer, resetHistory } from '../lib/history.svelte'
import { addLookups, joinLookups } from '../lib/lookups.svelte'
import { server } from '../lib/server.svelte'
import { outbox } from '../lib/outbox.svelte'
import { hasLength } from '../lib/quiz/slip'
import { knowWords } from '../mixups/studied.svelte'
import { dueIds, buildDrill, findDuel, lengthDrill, studyDay, stuckWords, troubleIds } from './today'

const stat = (misses: number, due: number) => ({ box: 0, due, seen: 5, misses, last: 0 })

it('starts a new study day at 4am', () => {
  expect(studyDay(new Date(2026, 4, 2, 3, 59).getTime())).toBe('2026-05-01')
  expect(studyDay(new Date(2026, 4, 2, 4, 0).getTime())).toBe('2026-05-02')
})

it('drills due misses, worst first', () => {
  expect(troubleIds({ a: stat(1, 0), b: stat(3, 0), never: stat(0, 0), later: stat(9, 100) }, 50)).toEqual(['b', 'a'])
})

it('keeps the skills apart, and leaves grammar and the meanings of one word to their own pages', () => {
  const stats = { a: stat(1, 0), 'b#meaning': stat(3, 0), 'c#listening': stat(1, 0), 'grammar:te-iru': stat(9, 0) }
  expect(troubleIds(stats, 50)).toEqual(['a'])
  expect(troubleIds(stats, 50, 'meaning')).toEqual(['b'])
  expect(troubleIds(stats, 50, 'listening')).toEqual(['c'])
  expect(troubleIds({ ...stats, 'sense:もう|もう:more#meaning': stat(9, 0) }, 50, 'meaning')).toEqual(['b'])
  // Particles from the Build tab are no words to recall.
  expect(dueIds({ 'a#production': stat(1, 0), 'grammar:o#production': stat(2, 0) }, 'production', 50)).toEqual(['a'])
})

/** Notes by id: word, reading, meaning, sentence. */
const NOTES: Record<number, string[]> = {
  1: ['聞く', 'きく', 'to ask', '母に<b>聞いて</b>。'],
  2: ['聞く', 'きく', 'to hear', '音楽を<b>聞きます</b>。'],
  3: ['犬', 'いぬ', 'dog', '<b>犬</b>です。'],
  4: ['猫', 'ねこ', 'cat', '<b>猫</b>です。'],
  5: ['ち', '', '', ''],
  6: ['大丈夫', 'だいじょうぶ', 'alright', ''],
}
let stuckCards: number[] = []
/** Answers searches from `found`, by a part of the query. */
const fakeAnki = (found: Record<string, number[]>) =>
  vi.stubGlobal('fetch', async (path: string, init?: { body: string }) => {
    if (path === '/api/anki/stuck') return { ok: true, status: 200, text: async () => JSON.stringify({ cards: stuckCards }) }
    const { action, params } = JSON.parse(init!.body)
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
afterEach(() => {
  vi.unstubAllGlobals()
  server.online = false
})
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

it('starts with words that keep failing, worst first, and counts them once', async () => {
  fakeAnki({ 'cid:60,30': [6, 3], 'rated:2:1': [1, 6] })
  stuckCards = [60, 30]
  expect((await buildDrill('x')).stuck).toBe(0)
  server.online = true
  const d = await buildDrill('x')
  expect(d.meaning.map((i) => i.id)).toEqual(['anki:6', 'anki:3', 'anki:1'])
  expect(d).toMatchObject({ stuck: 2, failed: 1, trouble: 0 })
  expect(await stuckWords('x', 1)).toMatchObject([{ id: 'anki:6' }])
})

it('asks again how a word is read that is failed in Anki too, and for the Japanese', async () => {
  fakeAnki({ 'rated:2:1': [6], 'nid:6': [6], 'nid:3': [3] })
  miss('anki:6')
  miss('anki:3#production')
  const d = await buildDrill('x')
  expect(d.meaning.map((i) => i.id)).toEqual(['anki:6'])
  expect(d.reading.map((i) => i.id)).toEqual(['anki:6'])
  expect(d.production.map((i) => i.id)).toEqual(['anki:3'])
})

const lookUp = (...ids: string[]) => addLookups(ids.map((id, i) => ({ day: '2026-12-01', id, at: 100 + i, text: '', reading: '', meaning: 'x' })))

it('asks for words looked up in the story once the episode is finished, until they are answered', async () => {
  fakeAnki({ 'rated:2:1': [1], 'nid:': [1, 3, 4, 6], '聞く': [1, 2] })
  lookUp('anki:1', 'anki:4', 'vocab:一致|いっち', 'word:ぬぬ|ぬぬ')
  miss('anki:3#meaning')
  expect(await buildDrill('x')).toMatchObject({ looked: 0, trouble: 1 })
  joinLookups('2026-12-01')
  const d = await buildDrill('x')
  // The one failed in Anki is asked anyway.
  expect(d.meaning.map((i) => i.id)).toEqual(['anki:1', 'anki:4', 'vocab:一致|いっち', 'anki:3'])
  expect(d).toMatchObject({ failed: 1, looked: 2, trouble: 1 })
  recordAnswer({ id: 'anki:4#meaning', prompt: '猫' }, true, { now: 200, mode: 'meaning' })
  recordAnswer({ id: 'vocab:一致|いっち#meaning', prompt: '一致' }, false, { now: 200, mode: 'meaning' })
  const next = await buildDrill('x')
  // Right is done with; wrong is a miss like any other.
  expect(next.meaning.map((i) => i.id).sort()).toEqual(['anki:1', 'anki:3', 'vocab:一致|いっち'])
  expect(next).toMatchObject({ looked: 0, trouble: 2 })
})

it('has room for looked-up words however much was failed', async () => {
  const many = Array.from({ length: 20 }, (_, i) => 100 + i)
  for (const id of many) NOTES[id] = [`語${id}`, 'ご', 'word', '']
  fakeAnki({ 'rated:2:1': many, 'nid:': [3, 4] })
  lookUp('anki:3', 'anki:4')
  joinLookups('2026-12-01')
  const d = await buildDrill('x')
  expect(d.meaning).toHaveLength(15)
  // The day's session takes the first ten.
  expect(d.meaning.slice(0, 10).map((i) => i.id)).toEqual(expect.arrayContaining(['anki:3', 'anki:4']))
  expect(d).toMatchObject({ failed: 13, looked: 2 })
})

const right = (id: string, at: number) => recordAnswer({ id, prompt: '' }, true, { now: at, mode: 'meaning' })

it('asks from English: due words first, then new ones whose meaning you know', async () => {
  fakeAnki({ 'rated:2:1': [6], 'nid:3,4': [3, 4], 'nid:4,3': [3, 4], 'nid:1': [1], 'nid:': [1, 3, 4, 6], 'prop:ivl>=7': [2, 3, 6] })
  right('anki:3#meaning', 5)
  right('anki:4#meaning', 5)
  right('anki:4#meaning', 5 + 3 * 24 * 60 * 60 * 1000)
  // Failed in Anki just now, so its meaning comes first.
  right('anki:6#meaning', 5)
  const d = await buildDrill('x')
  // 猫 is known better than 犬, and 聞く only from Anki.
  expect(d.production.map((i) => i.id)).toEqual(['anki:4', 'anki:3', 'anki:2'])
  expect(d.again).toBe(0)
  miss('anki:1#production')
  const next = await buildDrill('x')
  expect(next.production[0].id).toBe('anki:1')
  expect(next.again).toBe(1)
  // Asked once, it isn't new any more, and not due either.
  right('anki:4#production', Date.now())
  expect((await buildDrill('x')).production.map((i) => i.id)).not.toContain('anki:4')
})

it('finds the mix-up that most needs a duel, as long as it needs one', async () => {
  fakeAnki({ '-is:new': [3, 4, 6] })
  outbox.events = []
  await knowWords(Infinity)
  expect(await findDuel()).toBeNull()
  const answer = (id: string, prompt: string, wrong: string, now = Date.now()) => recordAnswer({ id: `${id}#meaning`, prompt }, false, { mode: 'meaning', wrong: [wrong], now })
  answer('anki:3', '犬', 'cat')
  expect(await findDuel()).toMatchObject({ a: { id: 'anki:3' }, b: { id: 'anki:4' }, kind: 'real' })
  for (let i = 0; i < 4; i++) recordAnswer({ id: 'anki:3#meaning', prompt: '犬' }, true, { mode: 'duel', against: 'anki:4' })
  expect(await findDuel()).toBeNull()
  outbox.events = []
  answer('anki:3', '犬', 'cat', Date.now() - 40 * 24 * 60 * 60 * 1000)
  expect(await findDuel()).toBeNull()
})

it('drills long vowels and っ, starting with where they went wrong', async () => {
  fakeAnki({ '-is:new': [1, 3, 6] })
  outbox.events = []
  recordAnswer({ id: 'anki:6', prompt: '大丈夫' }, false, { mode: 'single', wrong: ['daijobu'] })
  recordAnswer({ id: 'anki:3', prompt: '犬' }, false, { mode: 'single', wrong: ['ino'] })
  const items = await lengthDrill('x')
  expect(items).toHaveLength(10)
  expect(items[0].id).toBe('anki:6')
  expect(items.every((i) => hasLength(i) && i.reading && !i.segments)).toBe(true)
  // Just now, and perhaps not stored anywhere.
  const now = { ...items[5], segments: [{ text: 'x' }] }
  expect((await lengthDrill('x', [now])).slice(0, 2).map((i) => [i.id, i.segments])).toEqual([[now.id, undefined], ['anki:6', undefined]])
})

it('drills a dictionary word that is on no card, and is not put off by a sentence stored for a word', async () => {
  outbox.events = []
  recordAnswer({ id: 'vocab:一致|いっち', prompt: '一致' }, false, { mode: 'single', wrong: ['ichi'] })
  recordAnswer({ id: 'anki:6#listening', prompt: '今日は本当に大丈夫ですか。' }, false, { mode: 'dictation', wrong: ['kyowahontounidajoubudesuka'] })
  expect((await lengthDrill(null))[0].id).toBe('vocab:一致|いっち')
  fakeAnki({ '-is:new': [6] })
  expect((await lengthDrill('x')).map((i) => i.id)).toContain('vocab:一致|いっち')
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
  // Elsewhere they may not.
  vi.stubEnv('TZ', 'Europe/Helsinki')
  expect(new Date(2026, 0, 1).getTimezoneOffset()).not.toBe(new Date(2026, 6, 1).getTimezoneOffset())
  // Not 03:59: some countries skip that hour on these nights.
  for (const [m, day] of [[2, 29], [9, 25]]) {
    expect(studyDay(new Date(2026, m, day, 2, 59).getTime())).toBe(studyDay(new Date(2026, m, day - 1, 12).getTime()))
    expect(studyDay(new Date(2026, m, day, 4, 0).getTime())).toBe(studyDay(new Date(2026, m, day, 12).getTime()))
  }
})
