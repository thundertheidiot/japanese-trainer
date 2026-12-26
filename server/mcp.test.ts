import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { AnkiCall } from './anki.ts'
import { createApp } from './app.ts'
import { ankiReviews, overview } from './learner.ts'
import { createMcp } from './mcp.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import type { StudyEvent } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 5, 10, 12).getTime()
const event = (uid: string, at: number, over: Partial<StudyEvent> = {}): StudyEvent => ({
  uid, at, itemId: 'katakana:シ', prompt: 'シ', mode: 'single', correct: false, wrong: ['tsu'], ...over,
})
const anki = (async (action: string) => {
  if (action === 'deckNames') return ['K']
  if (action === 'getDeckStats') return { 1: { new_count: 2, learn_count: 1, review_count: 5 } }
  if (action === 'cardsInfo') return [{ cardId: 7, interval: 1, lapses: 3, fields: { Word: { value: '<b>声</b>[sound:a.mp3]', order: 0 } } }]
  // id, card, usn, ease, ivl, lastIvl, factor, time, type
  if (action === 'cardReviews') return [[NOW, 7, 0, 1, -60, 30, 0, 30_000, 1], [NOW - 1, 8, 0, 3, 5, 3, 0, 30_000, 1], [NOW - 2, 8, 0, 0, 5, 3, 0, 0, 4]]
  throw new Error(action)
}) as AnkiCall

let store: Store
beforeEach(() => {
  store = new Store(':memory:')
})
const call = async (name: string, args: object = {}) => {
  const r = (await createMcp(store, anki, () => 'K')({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { content: { text: string }[]; isError: boolean }
  }
  return { error: r.result.isError, text: r.result.content[0].text, data: r.result.isError ? null : JSON.parse(r.result.content[0].text) }
}

it('sums up days, streak and modes', () => {
  store.sync({
    resets: {}, rows: {},
    events: [event('1', NOW), event('2', NOW - DAY, { correct: true }), event('3', NOW - 2 * DAY), event('old', NOW - 5 * DAY)],
    rounds: [{ uid: 'r', at: NOW, mode: 'type', source: 'kana', items: 1, correct: 0, seconds: 90, wpm: 31, accuracy: 95 }],
  })
  const o = overview(store, 4, NOW)
  expect(o.streakDays).toBe(3)
  expect(o.drills).toEqual({ answered: 3, correctFirstTry: 1, percentCorrect: 33.3 })
  expect(o.byDay[0]).toEqual({ date: '2026-06-10', answers: 1, correct: 0, minutes: 1.5, sentences: 0, sentencesCorrect: 0 })
  expect(o.itemsByKind.katakana).toEqual({ due: 1, learning: 0, known: 0 })
})

it('finds items, single answers and rounds', async () => {
  const now = Date.now()
  store.sync({
    resets: {}, rows: { 'vocab:学校|がっこう': { last: 5, stat: { box: 6, due: now + DAY, seen: 9, misses: 1, last: 5 } } },
    events: [event('1', now), event('2', now, { itemId: 'vocab:水|みず', prompt: '水', meaning: 'Water', correct: true, wrong: [] })],
    rounds: [{ uid: 'r', at: now, mode: 'type', source: 'kana', items: 1, correct: 0, seconds: 60, wpm: 31, accuracy: 95 }],
  })
  // Progress from before single answers were stored still has a name.
  expect((await call('items', { status: 'known' })).data.items).toMatchObject([{ prompt: '学校', kind: 'vocab', box: 6 }])
  expect((await call('answers', { search: 'water' })).data).toMatchObject({ total: 1, answers: [{ prompt: '水', correct: true }] })
  expect((await call('answers', { result: 'wrong' })).data.answers[0].wrong).toEqual(['tsu'])
  expect((await call('answers', { search: '%' })).data.total).toBe(0)
  expect((await call('rounds', { mode: 'type' })).data.rounds[0]).toMatchObject({ wpm: 31, seconds: 60 })
})

it('tells the skills of an item apart', async () => {
  const now = Date.now()
  const word = { prompt: '学校', reading: 'がっこう', meaning: 'school' }
  store.sync({
    resets: {},
    rows: { 'vocab:本|ほん#meaning': { last: 5, stat: { box: 1, due: 5, seen: 1, misses: 0, last: 5 } } },
    events: [
      event('1', now, { ...word, itemId: 'anki:1', correct: true, wrong: [] }),
      event('2', now, { ...word, itemId: 'anki:1#meaning', mode: 'duel', wrong: ['student'], against: 'anki:2#meaning' }),
      event('3', now, { itemId: 'grammar:te-iru', prompt: '〜ている', mode: 'story' }),
      event('4', now, { itemId: 'grammar:o#production', prompt: 'を', mode: 'build', wrong: ['友達に待ちます'] }),
    ],
  })
  const skill = async (skill: string) => (await call('items', { skill })).data.items
  expect(await skill('reading')).toMatchObject([{ id: 'anki:1', kind: 'anki', misses: 0 }])
  expect(await skill('meaning')).toMatchObject([{ id: 'anki:1', prompt: '学校', misses: 1 }, { id: 'vocab:本|ほん', kind: 'vocab', prompt: '本' }])
  expect(await skill('grammar')).toMatchObject([{ id: 'grammar:te-iru', kind: 'grammar' }])
  expect(await skill('production')).toMatchObject([{ id: 'grammar:o', kind: 'grammar' }])
  expect((await call('answers', { mode: 'build' })).data.answers).toMatchObject([{ id: 'grammar:o', skill: 'production', wrong: ['友達に待ちます'] }])
  expect((await call('answers', { mode: 'duel' })).data.answers).toMatchObject([{ id: 'anki:1', skill: 'meaning', against: 'anki:2' }])
  const o = (await call('overview')).data
  expect(Object.keys(o.itemsByKind).sort()).toEqual(['anki', 'anki (meaning)', 'grammar', 'grammar (production)', 'vocab (meaning)'])
  expect(o.weakest).toContainEqual(expect.objectContaining({ id: 'anki:1', skill: 'meaning' }))
})

it('remembers which words of a sentence were missed', async () => {
  const words = [{ id: 'a', text: '水', reading: 'みず', meaning: 'water' }, { id: 'b', text: '飲む', reading: 'のむ', meaning: 'to drink' }]
  store.addPractice({ sentence: { ja: '水を飲む', en: 'I drink water', wordIds: ['a', 'b'] }, words, direction: 'ja-en', answer: 'I see water' }, { verdict: 'close', feedback: '', missedIds: ['b'] })
  expect((await call('sentences')).data.sentences[0]).toMatchObject({ words: ['水', '飲む'], missed: ['飲む'], verdict: 'close' })
})

it("reads Anki's log without counting reschedules, and refuses decks that don't exist", async () => {
  const r = await ankiReviews(anki, 'K', 30, NOW)
  expect(r.byDay).toEqual([{ date: '2026-06-10', reviews: 2, again: 1, minutes: 1 }])
  expect(r.retention).toEqual({ young: { reviews: 1, percentRemembered: 100 }, mature: { reviews: 1, percentRemembered: 0 } })
  expect(r.mostFailed[0]).toMatchObject({ timesFailed: 1, fields: { Word: '声' } })
  expect(await call('anki_reviews', { deck: 'Nope' })).toMatchObject({ error: true, text: 'Choose one of these decks: K' })
})

it('explains bad arguments and saves notes', async () => {
  expect((await call('overview', { days: 0 })).text).toContain('between 1 and')
  expect((await call('items', { status: 'x' })).text).toContain('one of: due')
  expect((await call('answers', { dayz: 1 })).text).toContain('Unknown argument')
  expect((await call('add_note', { author: 'a', text: ' ' })).error).toBe(true)
  await call('add_note', { author: 'claude', text: 'mixes up シ and ツ' })
  expect((await call('notes')).data.notes).toMatchObject([{ author: 'claude', text: 'mixes up シ and ツ' }])
})

it('opens a database from before these columns existed', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'trainer-')), 'old.db')
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE history (id TEXT PRIMARY KEY, last INTEGER NOT NULL, stat TEXT);
    INSERT INTO history VALUES ('gone', 30, NULL);
    CREATE TABLE practice (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, ja TEXT NOT NULL, en TEXT NOT NULL, direction TEXT NOT NULL,
      grammar TEXT, answer TEXT NOT NULL, verdict TEXT NOT NULL, feedback TEXT NOT NULL);
    INSERT INTO practice VALUES
      (1, 1, 'a', 'b', 'ja-en', NULL, 'c', 'wrong', ''),
      (2, 1, 'a', 'b', 'ja-en', NULL, 'd', 'close', 'A little closer'),
      (3, 1, 'a', 'b', 'en-ja', NULL, 'e', 'wrong', ''),
      (4, 1, 'a', 'b', 'en-ja', NULL, 'a', 'correct', '');`)
  old.close()
  for (let i = 0; i < 2; i++) {
    const s = new Store(path)
    expect(s.all('SELECT reset_at FROM history')).toEqual([{ reset_at: 30 }])
    expect(s.all('SELECT words, missed FROM practice')).toEqual(Array(4).fill({ words: '[]', missed: '[]' }))
    expect(s.failedSentences(10)).toEqual([{
      sentence: { ja: 'a', en: 'b', wordIds: [] }, words: [], direction: 'ja-en', grammar: undefined,
      previous: { answer: 'd', verdict: 'close', feedback: 'A little closer' },
    }])
  }
})

let server: Server | null = null
afterEach(() => server?.close())

it('needs the token, and speaks the protocol', async () => {
  server = createApp({ ...ownerWith(store), staticDir: '/nonexistent', ai: null, apiToken: 'tok' })
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`
  const headers = { authorization: 'Bearer tok' }
  const post = (body: unknown, h: Record<string, string> = headers) => fetch(url, { method: 'POST', body: JSON.stringify(body), headers: h })
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' }
  expect((await post(ping, {})).status).toBe(401)
  expect((await post(ping, { authorization: 'Bearer no' })).status).toBe(401)
  expect((await post(ping, { ...headers, origin: 'https://evil.example' })).status).toBe(403)
  expect(await (await post(ping)).json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
  expect((await fetch(url, { headers })).status).toBe(405)
  const init = (v: string) => post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: v } }).then((r) => r.json()) as Promise<{ result: { protocolVersion: string } }>
  expect((await init('2025-06-18')).result.protocolVersion).toBe('2025-06-18')
  expect((await init('2099-01-01')).result.protocolVersion).toBe('2025-11-25')
  expect(await (await post({ jsonrpc: '2.0', id: 2, method: 'server/discover' })).json()).toMatchObject({ error: { code: -32601 } })
})
