import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, get as httpGet, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseReply } from './ai.ts'
import type { AnkiCall } from './anki.ts'
import { createApp } from './app.ts'
import { conversation } from './practice.ts'
import { Store, type Profile } from './store.ts'
import { ownerWith } from './testing.ts'
import type { CheckRequest, CheckResult, FailedSentence, ItemStat, PracticeConversation, PracticeSentence, StudyEvent } from './types.ts'

const stat = (last: number, box = 1): ItemStat => ({ box, due: last, seen: 1, misses: 0, last })
const event = (uid: string, over: Partial<StudyEvent> = {}): StudyEvent => ({
  uid, at: Date.now(), itemId: 'katakana:シ', prompt: 'シ', mode: 'single', correct: false, wrong: ['tsu'], ...over,
})

describe('Store', () => {
  const DAY = 24 * 60 * 60 * 1000
  const sync = (s: Store, req: Partial<Parameters<Store['sync']>[0]>) => s.sync({ resets: {}, rows: {}, events: [], ...req }).rows

  it('takes over all of a sync or nothing', () => {
    const s = new Store(':memory:')
    sync(s, { rows: { a: { last: 1, stat: stat(1) } } })
    const broken = event('u', { prompt: {} as string })
    expect(() => sync(s, { resets: { a: 2 }, events: [broken] })).toThrow()
    expect(sync(s, {}).a.stat).toEqual(stat(1))
  })

  it('believes a newer answer rather than an older "I know this"', () => {
    const s = new Store(':memory:')
    sync(s, { rows: { a: { last: 10, stat: stat(10) } } })
    expect(sync(s, { known: { a: 5 } }).a.stat).toEqual(stat(10))
    expect(sync(s, { known: { a: 15 } }).a.stat).not.toEqual(stat(10))
  })

  it('adds answers from a device that had not caught up to the progress it has', () => {
    const s = new Store(':memory:')
    const old = { box: 5, due: 20 * DAY, seen: 7, misses: 1, last: DAY }
    sync(s, { rows: { a: { last: DAY, stat: old } } })
    const e = event('1', { itemId: 'a', at: 2 * DAY, correct: true })
    const req = { rows: { a: { last: 2 * DAY, stat: stat(2 * DAY) } }, events: [e] }
    expect(sync(s, req).a.stat).toEqual({ ...old, seen: 8, last: 2 * DAY })
    // Sent again because the reply got lost.
    expect(sync(s, req).a.stat?.seen).toBe(8)
  })

  it('takes over what a device learned before there was a server, answers included', () => {
    const s = new Store(':memory:')
    const e = event('1', { itemId: 'a', at: 5 })
    expect(sync(s, { rows: { a: { last: 5, stat: { ...stat(5, 3), seen: 9 } } }, events: [e] }).a.stat).toMatchObject({ box: 3, seen: 9 })
  })

  it('combines answers given on two offline devices', () => {
    const s = new Store(':memory:')
    sync(s, { events: [event('late', { itemId: 'a', at: 20, correct: true })] })
    expect(sync(s, { events: [event('early', { itemId: 'a', at: 10, correct: false })] }).a.stat).toMatchObject({ seen: 2, misses: 1, box: 1, last: 20 })
  })

  it('remembers resets, and starts over with what came after', () => {
    const s = new Store(':memory:')
    sync(s, { rows: { a: { last: 20, stat: stat(20, 6) } } })
    expect(sync(s, { resets: { a: 30 }, events: [event('1', { itemId: 'a', at: 25 })] }).a).toEqual({ last: 30, stat: null })
    expect(sync(s, { rows: { a: { last: 20, stat: stat(20, 6) } } }).a.stat).toBeNull()
    expect(sync(s, { resets: { a: 40 }, events: [event('2', { itemId: 'a', at: 45, correct: true })] }).a.stat).toMatchObject({ seen: 1, box: 1 })
  })

  it('never counts answers from before a reset again, whatever order things arrive in', () => {
    const s = new Store(':memory:')
    const right = event('2', { itemId: 'a', at: 41, correct: true })
    sync(s, { rows: { a: { last: 20, stat: stat(20, 6) } } })
    sync(s, { events: [right] })
    expect(sync(s, { resets: { a: 30 } }).a.stat).toMatchObject({ seen: 1, misses: 0, box: 1 })
    expect(sync(s, { events: [event('late', { itemId: 'a', at: 25 })] }).a.stat).toMatchObject({ seen: 1, misses: 0 })
  })

  it('understands resets queued by the previous version of the app', () => {
    const s = new Store(':memory:')
    sync(s, { rows: { a: { last: 10, stat: stat(10, 6) } } })
    expect(sync(s, { rows: { a: { last: 30, stat: null } } }).a).toEqual({ last: 30, stat: null })
  })

  it('sends only what is new to a device that says how far it got', () => {
    const s = new Store(':memory:')
    const send = (req: Partial<Parameters<Store['sync']>[0]>) => s.sync({ resets: {}, rows: {}, events: [], ...req })
    const phone = send({ rows: { a: { last: 1, stat: stat(1) }, b: { last: 1, stat: stat(1) } } })
    expect(Object.keys(phone.rows)).toEqual(['a', 'b'])
    expect(send({ since: phone.cursor }).rows).toEqual({})
    // Another device answers one and resets the other.
    const pc = send({ events: [event('1', { itemId: 'a', at: 5 })], since: phone.cursor })
    expect(Object.keys(pc.rows)).toEqual(['a'])
    send({ resets: { b: 9 }, since: pc.cursor })
    const later = send({ since: phone.cursor })
    expect(later.rows).toMatchObject({ a: { last: 5 }, b: { last: 9, stat: null } })
    expect(send({ since: later.cursor }).rows).toEqual({})
    // Its own idea of an item gets an answer even when the server keeps what it has.
    expect(send({ rows: { b: { last: 2, stat: stat(2) } }, since: later.cursor }).rows).toEqual({ b: { last: 9, stat: null } })
    // Cursors from before a restart, or nonsense, get everything.
    for (const since of ['other:99', 'x', '']) expect(Object.keys(send({ since }).rows)).toEqual(['a', 'b'])
  })

  it('sums up weak items once per event, with the wrong answers given', () => {
    const s = new Store(':memory:')
    const events = [event('1'), event('2', { wrong: ['tsu', 'so'] }), event('3', { itemId: 'ok', correct: true, wrong: [] }), event('4', { at: 0 })]
    s.sync({ resets: {}, rows: {}, events })
    s.sync({ resets: {}, rows: {}, events })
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
  let aiRequests: { model: string; instructions: string; input: string; previous_response_id?: string }[] = []
  /** Ids the AI service has forgotten. */
  let forgotten: string[] = []
  let aiBusy: Promise<void> | null = null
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
        if (req.url === '/models') return void res.end(JSON.stringify({ data: [{ id: 'a/big' }, { id: 'a/small' }] }))
        const r = await body(req)
        aiRequests.push(r)
        aiPrompt = r.input
        if (forgotten.includes(r.previous_response_id)) return void res.writeHead(400).end('{"error": {"code": "previous_response_not_found"}}')
        await aiBusy
        res.end(JSON.stringify({ id: `r${aiRequests.length}`, usage: { input_tokens: 900, output_tokens: 100, input_tokens_details: { cached_tokens: 800 } }, output: [{ type: 'message', content: [{ type: 'output_text', text: aiReply }] }] }))
      }),
    )
    store = new Store(':memory:')
    base = await listen(createApp({ ...ownerWith(store, { call: (async (action: string) => (ankiCalls.push(action), ['Deck'])) as AnkiCall }), staticDir: dir, ai: { baseUrl: aiUrl, model: 'test' } }))
  })
  afterEach(() => {
    for (const s of servers) s.close()
    servers = []
    ankiCalls.length = 0
    aiRequests = []
    forgotten = []
    aiBusy = null
  })

  it('serves the app, but nothing outside it', async () => {
    expect(await (await fetch(base + '/')).text()).toBe('<p>hi')
    expect((await fetch(base + '/%2e%2e%2f%2e%2e%2fetc/passwd')).status).toBe(404)
  })

  it('refuses requests from other sites', async () => {
    expect((await post('/api/notes', { text: 'x' }, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await post('/api/notes', { text: 'x' }, { origin: base })).status).toBe(200)
  })

  it('answers only to its own names when there is no login', async () => {
    // fetch doesn't let you choose the Host.
    const as = (to: string, host: string) =>
      new Promise<number>((r) => httpGet(`${to}/api/profile`, { headers: { host, origin: `http://${host}` } }, (res) => r(res.resume().statusCode!)))
    for (const host of ['127.0.0.1:8787', '[::1]:8787', 'localhost:5173', 'homeserver', 'pi.local', 'pi.home.arpa:8787']) expect(await as(base, host), host).toBe(200)
    for (const host of ['evil.example', 'evil.example:8787', '127.0.0.1.evil.example', 'local.evil.example', 'evil.example.']) expect(await as(base, host), host).toBe(403)
    const named = await listen(createApp({ ...ownerWith(store), staticDir: '/nonexistent', ai: null, publicUrls: ['http://trainer.example'] }))
    expect(await as(named, 'trainer.example')).toBe(200)
    expect(await as(named, 'evil.example')).toBe(403)
    const dotted = await listen(createApp({ ...ownerWith(store), staticDir: '/nonexistent', ai: null, publicUrls: ['http://trainer.example.'] }))
    expect(await as(dotted, 'trainer.example.')).toBe(200)
  })

  it('compresses long replies', async () => {
    const encoding = async (accept: string) => {
      const res = await fetch(base + '/api/profile', { headers: { 'accept-encoding': accept } })
      expect(((await res.json()) as Profile).days).toBe(30)
      return res.headers.get('content-encoding')
    }
    expect(await encoding('gzip')).toBeNull()
    store.addNote('me', 'シ'.repeat(1000))
    expect(await encoding('gzip')).toBe('gzip')
    for (const accept of ['br, GZip', 'gzip;q=0.5', 'gzip; q=1.0, br']) expect(await encoding(accept), accept).toBe('gzip')
    for (const accept of ['identity', 'gzip;q=0, identity', 'gzip;q=0.0', 'x-gzip-not']) expect(await encoding(accept), accept).toBeNull()
  })

  it('lets the page load its own fonts', async () => {
    expect((await fetch(base + '/')).headers.get('content-security-policy')).toMatch(/font-src 'self' /)
  })

  it('passes only read actions on to Anki', async () => {
    expect(await (await post('/api/anki', { action: 'deckNames' })).json()).toEqual({ result: ['Deck'], error: null })
    // The last ones are the cards service's own, for the server alone.
    for (const action of ['deleteDecks', 'answer', 'undo', 'importCollection', 'importPackage', 'copyTo', 'newPerDay', 'moreNew', 'sync'])
      expect(((await (await post('/api/anki', { action })).json()) as { error: string }).error, action).toBe('unsupported action')
    expect(ankiCalls).toEqual(['deckNames'])
  })

  it('writes sentences, checks an answer and remembers the mistake', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"sentences": [{"ja": "学校[がっこう]です。", "en": "It is a school.", "words": [1, 9]}, {"ja": 3}]}'
    const { sentences } = (await (await post('/api/ai/sentences', { words, count: 2, direction: 'ja-en' })).json()) as { sentences: PracticeSentence[] }
    expect(sentences).toEqual([{ ja: '学校[がっこう]です。', en: 'It is a school.', wordIds: ['anki:1'] }])

    aiReply = '{"verdict": "wrong", "feedback": "学校 is school.", "missed": [1]}'
    const res = await post('/api/ai/check', { sentence: sentences[0], words, direction: 'ja-en', answer: 'It is a student.' })
    expect(await res.json()).toEqual({ id: 1, verdict: 'wrong', feedback: '学校 is school.', missedIds: ['anki:1'] })
    const profile = (await (await fetch(base + '/api/profile')).json()) as Profile
    expect(profile.sentenceMistakes[0]).toMatchObject({ answer: 'It is a student.', verdict: 'wrong' })

    // Heard rather than read: the app records it as listening.
    aiReply = '{"verdict": "wrong", "feedback": "", "missed": []}'
    expect((await post('/api/ai/check', { sentence: sentences[0], words, direction: 'ja-en', answer: 'What?', heard: true })).status).toBe(200)
    expect(aiPrompt).toContain('only heard')
    expect(store.profile().sentenceMistakes).toHaveLength(1)

    aiReply = '{"sentences": []}'
    expect((await post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })).status).toBe(502)
    // All in one conversation, which has the earlier answers.
    expect(aiRequests.map((r) => r.previous_response_id)).toEqual([undefined, 'r1', 'r2', 'r3'])
    expect(new Set(aiRequests.map((r) => r.instructions)).size).toBe(1)
    expect(aiPrompt).not.toContain('It is a student.')

    // Started over when it's gone, with what matters from before.
    forgotten = ['r4']
    aiReply = '{"sentences": [{"ja": "学校です。", "en": "It is a school.", "words": [1]}]}'
    expect((await post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })).status).toBe(200)
    expect(aiRequests.at(-1)!.previous_response_id).toBeUndefined()
    expect(aiPrompt).toContain('It is a student.')
  })

  it('keeps wrong and almost translations to redo until a correct answer', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    const req: CheckRequest = { sentence: { ja: '学校[がっこう]です。', en: 'It is a school.', wordIds: ['anki:1'] }, words, direction: 'en-ja', grammar: 'です', answer: '学生です。' }
    const grade = async (verdict: CheckResult['verdict'], over: Partial<CheckRequest> = {}) => {
      aiReply = JSON.stringify({ verdict, feedback: 'Feedback', missed: [] })
      expect((await post('/api/ai/check', { ...req, ...over })).status).toBe(200)
    }
    const queue = async (count: number) => {
      const res = await fetch(`${base}/api/ai/failed-sentences?count=${count}`)
      expect(res.status).toBe(200)
      return ((await res.json()) as { sentences: FailedSentence[] }).sentences
    }
    expect(await queue(5)).toEqual([])
    await grade('close')
    const wrong = { direction: 'ja-en', answer: 'It is a student.' } as const
    await grade('wrong', wrong)
    await grade('wrong', { ...wrong, heard: true, answer: 'I heard nothing.' })
    const previous = { answer: req.answer, verdict: 'close', feedback: 'Feedback' }
    expect(await queue(1)).toEqual([{ sentence: req.sentence, words, direction: 'en-ja', grammar: req.grammar, previous }])
    expect(await queue(5)).toHaveLength(2)

    aiReply = '{"verdict":"unclear"}'
    expect((await post('/api/ai/check', req)).status).toBe(502)
    expect((await queue(1))[0].previous).toEqual(previous)
    await grade('close', { answer: '学生でした。' })
    expect((await queue(5)).map((r) => r.previous.answer)).toEqual([wrong.answer, '学生でした。'])
    await grade('correct', { answer: '学校です。' })
    expect((await queue(5)).map((r) => r.direction)).toEqual(['ja-en'])
    await grade('correct', { ...wrong, answer: req.sentence.en })
    expect(await queue(5)).toEqual([])
    expect(store.all('SELECT answer, verdict FROM practice ORDER BY id')).toEqual([
      { answer: '学生です。', verdict: 'close' }, { answer: wrong.answer, verdict: 'wrong' },
      { answer: '学生でした。', verdict: 'close' }, { answer: '学校です。', verdict: 'correct' },
      { answer: req.sentence.en, verdict: 'correct' },
    ])
  })

  it('gives a hint for an almost right translation into Japanese, and names the grammar', async () => {
    const req: CheckRequest = { sentence: { ja: '友達[ともだち]を待[ま]ちます。', en: 'I wait for my friend.', wordIds: [] }, words: [], direction: 'en-ja', answer: '友達に待ちます' }
    const check = async (reply: object, over: Partial<CheckRequest> = {}) => {
      aiReply = JSON.stringify({ feedback: 'F', missed: [], ...reply })
      return (await (await post('/api/ai/check', { ...req, ...over })).json()) as CheckResult
    }
    const close = { verdict: 'close', grammar: ['o', 'nonsense', 'yo', 3], hint: ' Check the particle after 友達. ' }
    const plain = { verdict: 'close', feedback: 'F', missedIds: [] }
    expect(await check(close)).toEqual({ ...plain, missedGrammar: ['o'], hint: 'Check the particle after 友達.', id: 1 })
    expect((aiRequests[0] as unknown as { instructions: string }).instructions).toContain('o: を, what the action is done to')
    // A second try gets no other hint, and isn't stored.
    expect(await check(close, { answer: '友達が待ちます', first: req.answer })).toEqual({ ...plain, missedGrammar: ['o'] })
    expect(aiPrompt).toContain('second try, after the hint. The first was "友達に待ちます"')
    expect(await check({ ...close, verdict: 'correct' }, { first: req.answer })).toEqual({ ...plain, verdict: 'correct' })
    expect(store.failedSentences(5).map((s) => s.previous.answer)).toEqual([req.answer])
    // Neither makes sense for English.
    expect(await check(close, { direction: 'ja-en' })).toEqual({ ...plain, id: 2 })
    // There is a second try without a hint, too.
    expect(await check({ verdict: 'close', grammar: 'o', hint: 3 })).toEqual({ ...plain, hint: expect.stringContaining('once more'), id: 3 })
    expect((await post('/api/ai/check', { ...req, first: 3 })).status).toBe(400)
  })

  it('never counts a word as missed in a right answer', async () => {
    const words = [{ id: 'anki:1', text: '私', reading: 'わたし', meaning: 'I' }]
    aiReply = '{"verdict": "correct", "feedback": "", "missed": [1]}'
    const res = await post('/api/ai/check', { sentence: { ja: '私は学生です。', en: 'I am a student.', wordIds: ['anki:1'] }, words, direction: 'en-ja', answer: '学生です' })
    expect(((await res.json()) as CheckResult).missedIds).toEqual([])
  })

  it('takes a grade back when you were right after all', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"verdict": "close", "feedback": "No.", "missed": [1]}'
    const { id } = (await (await post('/api/ai/check', { sentence: { ja: '学校です。', en: 'It is a school.', wordIds: [] }, words, direction: 'en-ja', answer: '学校だ' })).json()) as CheckResult
    const xp = async () => ((await (await fetch(base + '/api/progress')).json()) as { xp: number }).xp
    const before = await xp()
    expect(store.failedSentences(5)).toHaveLength(1)
    expect((await post('/api/sentences/right', { id })).status).toBe(200)
    expect([store.failedSentences(5), store.profile().sentenceMistakes]).toEqual([[], []])
    expect(store.all('SELECT answer, verdict, feedback, missed FROM practice')).toEqual([{ answer: '学校だ', verdict: 'correct', feedback: '', missed: '[]' }])
    // It was counted already, as almost right.
    expect(await xp()).toBeGreaterThan(before)
    expect((await post('/api/sentences/right', { id: 99 })).status).toBe(404)
    expect((await post('/api/sentences/right', { id: '1' })).status).toBe(400)
  })

  it('tells the AI which grammar it may use', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"sentences": [{"ja": "学校です。", "en": "It is a school.", "words": [1]}]}'
    await post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })
    expect(aiPrompt).not.toContain('Grammar the learner knows')
    await post('/api/sync', { resets: {}, rows: {}, events: [], known: { 'grammar:te-miru': Date.now(), 'grammar:o#production': Date.now() } })
    await post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })
    expect(aiPrompt).toContain('Grammar the learner knows: 〜てみる.')
  })

  it('writes sentences for a duel', async () => {
    const words = [{ id: 'anki:1', text: 'あげる', reading: 'あげる', meaning: 'to give' }, { id: 'anki:2', text: 'もらう', reading: 'もらう', meaning: 'to receive' }]
    aiReply = JSON.stringify({ sentences: [
      { word: 2, ja: '本[ほん]を<b>もらいました</b>。', en: 'I got a book.' },
      { word: 1, ja: '本をあげました。', en: 'Unmarked.' },
      { word: 3, ja: '<b>x</b>', en: 'No such word.' },
    ] })
    const res = await post('/api/ai/duel', { words, count: 99 })
    expect(await res.json()).toEqual({ sentences: [{ wordId: 'anki:2', ja: '本[ほん]を<b>もらいました</b>。', en: 'I got a book.' }] })
    expect(aiPrompt).toContain('write 4 sentences')
    expect((await post('/api/ai/duel', { words: [words[0]], count: 1 })).status).toBe(400)
  })

  it('says how long the conversation is cached, and starts a fresh one', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"sentences": [{"ja": "学校です。", "en": "It is a school.", "words": [1]}]}'
    const write = () => post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })
    const get = async () => ((await (await fetch(base + '/api/ai/conversation')).json()) as { conversation: PracticeConversation | null }).conversation
    const fresh = () => post('/api/ai/conversation/fresh', {})
    expect(await get()).toBeNull()
    await write()
    expect(await get()).toMatchObject({ turns: 1, tokens: 1000, cached: 800, cacheLeft: null })
    await post('/api/ai/models', { sentences: 'claude/x' })
    expect(await get()).toBeNull()
    await write()
    await write()
    expect((await get())!.cacheLeft).toBeGreaterThan(59 * 60_000)
    expect(conversation(store, 'claude/x', Date.now() + 30 * 60_000)?.cacheLeft ?? 0).toBeLessThanOrEqual(30 * 60_000)

    await fresh()
    expect(await get()).toBeNull()
    await write()
    expect(aiRequests.map((r) => r.previous_response_id)).toEqual([undefined, undefined, 'r2', undefined])

    // A reply that was still on its way doesn't bring the old one back.
    let done = () => {}
    aiBusy = new Promise((r) => (done = r))
    const late = write()
    await vi.waitFor(() => expect(aiRequests).toHaveLength(5))
    await fresh()
    done()
    expect((await late).status).toBe(200)
    expect(await get()).toBeNull()
  })

  it('starts conversations with your own instructions', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"sentences": [{"ja": "学校です。", "en": "It is a school.", "words": [1]}]}'
    const write = () => post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })
    const set = async (body: object) => (await post('/api/ai/instructions', body)).json()
    expect(await set({ sentences: '  No food. ', story: 'More cats.' })).toEqual({ instructions: { sentences: 'No food.', story: 'More cats.' } })
    await write()
    // A conversation keeps what it started with, so it stays cached.
    await set({ sentences: 'Only food.' })
    await write()
    await post('/api/ai/conversation/fresh', {})
    await write()
    expect(await set({ sentences: ' ' })).toEqual({ instructions: { story: 'More cats.' } })
    await write()
    await post('/api/ai/conversation/fresh', {})
    await write()
    const told = aiRequests.map((r) => /own instructions[^]*:\n(.*)$/.exec(r.instructions)?.[1])
    expect(told).toEqual(['No food.', 'No food.', 'Only food.', 'Only food.', undefined])
    for (const bad of [{}, { sentences: 3 }, { other: 'x' }]) expect((await post('/api/ai/instructions', bad)).status).toBe(400)
  })

  it('lets each task have its own model', async () => {
    const words = [{ id: 'anki:1', text: '学校', reading: 'がっこう', meaning: 'school' }]
    aiReply = '{"sentences": [{"ja": "学校です。", "en": "It is a school.", "words": [1]}]}'
    const write = () => post('/api/ai/sentences', { words, count: 1, direction: 'ja-en' })
    const models = async () => (await fetch(base + '/api/ai/models')).json()
    expect(await models()).toEqual({ models: ['a/big', 'a/small'], error: '', standard: 'test', chosen: {}, instructions: {} })
    await write()
    await post('/api/ai/models', { story: 'a/big' })
    await write()
    await post('/api/ai/models', { sentences: 'a/small' })
    await write()
    await write()
    expect(await models()).toMatchObject({ chosen: { story: 'a/big', sentences: 'a/small' } })
    expect(aiRequests.map((r) => r.model)).toEqual(['test', 'test', 'a/small', 'a/small'])
    // Another model has nothing of the conversation cached, and starts its own.
    expect(aiRequests.map((r) => r.previous_response_id)).toEqual([undefined, 'r1', undefined, 'r3'])
  })
})
