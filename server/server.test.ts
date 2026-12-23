import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseReply } from './ai.ts'
import { createApp } from './app.ts'
import { Store, type Profile } from './store.ts'
import type { ItemStat, PracticeSentence, StudyEvent } from './types.ts'

const stat = (last: number, box = 1): ItemStat => ({ box, due: last, seen: 1, misses: 0, last })
const event = (uid: string, over: Partial<StudyEvent> = {}): StudyEvent => ({
  uid, at: Date.now(), itemId: 'katakana:シ', prompt: 'シ', mode: 'single', correct: false, wrong: ['tsu'], ...over,
})

describe('Store', () => {
  it('keeps the latest answer per item, whichever device sends it last', () => {
    const s = new Store(':memory:')
    s.sync({ rows: { a: { last: 20, stat: stat(20, 3) } }, events: [] })
    const { rows } = s.sync({ rows: { a: { last: 10, stat: stat(10) } }, events: [] })
    expect(rows.a.stat?.box).toBe(3)
  })

  it('remembers resets, so an older copy does not bring progress back', () => {
    const s = new Store(':memory:')
    s.sync({ rows: { a: { last: 30, stat: null } }, events: [] })
    expect(s.sync({ rows: { a: { last: 20, stat: stat(20) } }, events: [] }).rows.a).toEqual({ last: 30, stat: null })
  })

  it('sums up weak items once per event, with the wrong answers given', () => {
    const s = new Store(':memory:')
    const events = [event('1'), event('2', { wrong: ['tsu', 'so'] }), event('3', { itemId: 'ok', correct: true, wrong: [] }), event('4', { at: 0 })]
    s.sync({ rows: {}, events })
    s.sync({ rows: {}, events })
    const p = s.profile()
    expect(p.drills).toEqual({ answered: 3, correctFirstTry: 1 })
    expect(p.weak).toHaveLength(1)
    expect(p.weak[0]).toMatchObject({ prompt: 'シ', missed: 2, wrong: ['tsu', 'so'] })
  })
})

it('finds the JSON in a chatty reply', () => {
  expect(parseReply('Sure!\n```json\n{"a": {"b": 1}}\n```')).toEqual({ a: { b: 1 } })
})

describe('HTTP', () => {
  let servers: Server[] = []
  let base = ''
  let store: Store
  let aiReply = ''
  let aiPrompt = ''
  const ankiCalls: string[] = []
  const listen = async (s: Server) => {
    servers.push(s)
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  }
  const body = async (req: AsyncIterable<Buffer>) => {
    let s = ''
    for await (const c of req) s += c
    return JSON.parse(s)
  }
  const post = (path: string, data: unknown, headers = {}) =>
    fetch(base + path, { method: 'POST', body: JSON.stringify(data), headers })

  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'trainer-'))
    writeFileSync(join(dir, 'index.html'), '<p>hi')
    const aiUrl = await listen(
      createServer(async (req, res) => {
        aiPrompt = (await body(req)).messages[1].content
        res.end(JSON.stringify({ choices: [{ message: { content: aiReply } }] }))
      }),
    )
    const ankiUrl = await listen(
      createServer(async (req, res) => {
        ankiCalls.push((await body(req)).action)
        res.end(JSON.stringify({ result: ['Deck'], error: null }))
      }),
    )
    store = new Store(':memory:')
    base = await listen(createApp({ store, staticDir: dir, ankiUrl, ai: { baseUrl: aiUrl, model: 'test' } }))
  })
  afterEach(() => {
    for (const s of servers) s.close()
    servers = []
    ankiCalls.length = 0
  })

  it('serves the app, but nothing outside it', async () => {
    expect(await (await fetch(base + '/')).text()).toBe('<p>hi')
    expect((await fetch(base + '/%2e%2e%2f%2e%2e%2fetc/passwd')).status).toBe(404)
  })

  it('refuses requests from other sites', async () => {
    expect((await post('/api/notes', { text: 'x' }, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await post('/api/notes', { text: 'x' }, { origin: base })).status).toBe(200)
  })

  it('passes only read actions on to Anki', async () => {
    expect(await (await post('/api/anki', { action: 'deckNames' })).json()).toEqual({ result: ['Deck'], error: null })
    expect(((await (await post('/api/anki', { action: 'deleteDecks' })).json()) as { error: string }).error).toBe('unsupported action')
    expect(ankiCalls).toEqual(['deckNames'])
  })

  it('writes sentences, checks an answer and remembers the mistake', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"sentences": [{"ja": "学校[がっこう]です。", "en": "It is a school.", "words": [1, 9]}, {"ja": 3}]}'
    const { sentences } = (await (await post('/api/ai/sentences', { words, count: 2, direction: 'ja-en' })).json()) as { sentences: PracticeSentence[] }
    expect(sentences).toEqual([{ ja: '学校[がっこう]です。', en: 'It is a school.', wordIds: ['anki:1'] }])

    aiReply = '{"verdict": "wrong", "feedback": "学校 is school.", "missed": [1]}'
    const res = await post('/api/ai/check', { sentence: sentences[0], words, direction: 'ja-en', answer: 'It is a student.' })
    expect(await res.json()).toEqual({ verdict: 'wrong', feedback: '学校 is school.', missedIds: ['anki:1'] })
    const profile = (await (await fetch(base + '/api/profile')).json()) as Profile
    expect(profile.sentenceMistakes[0]).toMatchObject({ answer: 'It is a student.', verdict: 'wrong' })

    aiReply = '{"sentences": []}'
    expect((await post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })).status).toBe(502)
    expect(aiPrompt).toContain('It is a student.')
  })
})
