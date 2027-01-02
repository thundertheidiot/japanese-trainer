import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from './app.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import type { StoryEpisode, VoiceRequest, VoiceState } from './types.ts'
import { cleanVoices, DEFAULT_VOICES, episodeRequests, randomVoice, voiceOf, voiceRequest } from './voice-cast.ts'
import { partVowels, prune, sound, Voice } from './voice.ts'

let servers: Server[] = []
let engine: Server
let base = ''
let dir = ''
let store: Store
let asked: string[] = []
let spoken: Record<string, unknown>[] = []
/** How the engine reads a text; anything else comes back as it is. */
const READS: Record<string, string> = { あの方は肩が痛い: "アノ'/ホ'オワ/カ'タガ/イタ'イ", あのかたは肩が痛い: "アノ'/カタ'ワ/カ'タガ/イタ'イ", 家を家に: "イエ'オ/イエ'ニ", 家をうちに: "イエ'オ/ウチ'ニ",  この方は: "コノ'/ホ'オワ", このかたは: "コノ'/カタ'ワ", 母は: "ハ'ハワ", 学校: "ガッコオ'" }

const mora = (consonant: string | null, vowel: string, vowel_length: number) => ({ consonant, vowel, vowel_length })
/** どれがあなた as No.7 says it. */
const dore = () => [
  { moras: [mora('d', 'o', 0.07), mora('r', 'e', 0.08), mora('g', 'a', 0.045)], pause_mora: null },
  { moras: [mora(null, 'a', 0.034), mora('n', 'a', 0.06), mora('t', 'a', 0.16)], pause_mora: null },
]

const listen = async (s: Server, port = 0) => {
  servers.push(s)
  await new Promise<void>((r) => s.listen(port, '127.0.0.1', r))
  return (s.address() as AddressInfo).port
}
const fakeEngine = () =>
  createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x')
    let body = ''
    for await (const c of req) body += c
    if (url.pathname === '/speakers')
      return void res.end(JSON.stringify([{ name: 'No.7', styles: [{ id: 30, name: 'アナウンス', type: 'talk' }, { id: 31, name: '歌', type: 'sing' }] }, { name: '歌手', styles: [{ id: 99, name: 'x', type: 'sing' }] }]))
    if (url.pathname === '/audio_query') {
      const text = url.searchParams.get('text')!
      asked.push(text)
      if (text === 'だめ') return void res.writeHead(500).end('no')
      return void res.end(JSON.stringify({ kana: READS[text] ?? text, ...(text === 'どれがあなた' && { accent_phrases: dore() }) }))
    }
    spoken.push(JSON.parse(body))
    setTimeout(() => res.end('RIFF'), 150)
  })

beforeEach(async () => {
  asked = []
  spoken = []
  dir = mkdtempSync(join(tmpdir(), 'voice-'))
  engine = fakeEngine()
  const voice = new Voice(`http://127.0.0.1:${await listen(engine)}/`, dir, { retry: [50], quiet: 60 })
  store = new Store(':memory:')
  base = `http://127.0.0.1:${await listen(createApp({ ...ownerWith(store), staticDir: '', ai: null, voice }))}`
})
afterEach(() => {
  for (const s of servers) s.close()
  servers = []
})

const say = (req: Partial<VoiceRequest>) => fetch(`${base}/api/voice/speak`, { method: 'POST', body: JSON.stringify({ style: 30, ...req }) })

it('says something once, however often and at the same time it is asked for', async () => {
  const parts = [{ text: '学校', ruby: 'がっこう' }]
  const all = await Promise.all([say({ parts, speed: 0.8 }), say({ parts, speed: 0.8 })])
  expect(all.map((r) => [r.status, r.headers.get('content-type')])).toEqual([[200, 'audio/wav'], [200, 'audio/wav']])
  expect(await (await say({ parts, speed: 0.8001 })).text()).toBe('RIFF')
  expect(spoken).toHaveLength(1)
  expect(spoken[0]).toMatchObject({ speedScale: 0.8, pitchScale: 0, intonationScale: 1, pauseLengthScale: 1 })
  await say({ parts, speed: 99 })
  expect(spoken[1]).toMatchObject({ speedScale: 1.6 })
})

it('corrects a reading the engine gets wrong, and only that', async () => {
  await say({ parts: [{ text: 'この' }, { text: '方', ruby: 'かた' }, { text: 'は' }] })
  expect(asked).toEqual(['この方は', 'このかたは'])
  expect(spoken[0].kana).toBe(READS['このかたは'])
  asked = []
  await say({ parts: [{ text: '母', ruby: 'はは' }, { text: 'は' }] })
  expect(asked).toEqual(['母は'])
})

it('looks for a reading in its own place, not anywhere in the sentence', async () => {
  await say({ parts: [{ text: 'あの' }, { text: '方', ruby: 'かた' }, { text: 'は' }, { text: '肩', ruby: 'かた' }, { text: 'が' }, { text: '痛', ruby: 'いた' }, { text: 'い' }] })
  expect(spoken[0].kana).toBe(READS['あのかたは肩が痛い'])
  await say({ parts: [{ text: '家', ruby: 'いえ' }, { text: 'を' }, { text: '家', ruby: 'うち' }, { text: 'に' }] })
  expect(spoken[1].kana).toBe(READS['家をうちに'])
})

it("doesn't make what nobody waits for any more", async () => {
  const parts = (text: string) => ({ parts: [{ text }] })
  const first = say(parts('いち'))
  // Sent together, either could arrive first.
  await vi.waitFor(() => expect(asked).toEqual(['いち']), { timeout: 20_000, interval: 1 })
  const gone = new AbortController()
  const second = fetch(`${base}/api/voice/speak`, { method: 'POST', signal: gone.signal, body: JSON.stringify({ style: 30, ...parts('に') }) }).catch(() => null)
  await new Promise((r) => setTimeout(r, 50))
  gone.abort()
  await second
  expect((await first).status).toBe(200)
  expect((await say(parts('さん'))).status).toBe(200)
  expect(spoken.map((q) => q.kana)).toEqual(['いち', 'さん'])
})

it('keeps a word from losing its first vowel to the one before', async () => {
  const lengths = (phrases: ReturnType<typeof dore>) => phrases.map((p) => p.moras.map((m) => Math.round(m.vowel_length * 1000)))
  await say({ parts: [{ text: 'どれがあなた' }] })
  expect(lengths(spoken[0].accent_phrases as never)).toEqual([[70, 80, 70], [84, 60, 160]])
  const same = (change: (p: ReturnType<typeof dore>) => void) => {
    const phrases = dore()
    change(phrases)
    const before = lengths(phrases)
    partVowels({ accent_phrases: phrases as never })
    expect(lengths(phrases)).toEqual(before)
  }
  same((p) => (p[1].moras[0].vowel_length = 0.1))
  same((p) => (p[1].moras[0].vowel = 'i'))
  same((p) => (p[1].moras[0].consonant = 'k'))
  same((p) => (p[0].pause_mora = mora(null, 'pau', 0.3) as never))
})

it('compares kana by how they sound', () => {
  for (const [a, b] of [['がっこう', "ガッコオ'"], ['せんせい', "センセ'エ"], ['コーヒー', "コオヒ'イ"], ['きょう', "キョ'オ"], ['つづく', "ツズ_ク"]]) expect(sound(a)).toBe(sound(b))
  expect(sound('かた')).not.toBe(sound('ほう'))
})

it('refuses what makes no sense', async () => {
  for (const bad of [{}, { parts: 'x' }, { parts: [] }, { parts: [{ text: '。' }] }, { parts: [{ text: 'あ'.repeat(301) }] }, { parts: [{ text: 'あ' }], style: 99 }, { parts: [{ text: 'あ' }], style: 5 }, { parts: [{ text: 'あ' }], style: '30' }])
    expect((await say(bad as never)).status, JSON.stringify(bad).slice(0, 60)).toBe(400)
  expect(spoken).toHaveLength(0)
})

it('waits for the engine to come back, and says so when it does not', async () => {
  await say({ parts: [{ text: 'あ' }] })
  const { port } = engine.address() as AddressInfo
  engine.closeAllConnections()
  await new Promise((r) => engine.close(r))
  const res = await say({ parts: [{ text: 'い' }] })
  expect(res.status).toBe(502)
  expect(await res.text()).toContain('VOICEVOX')
  // What was said before still works.
  expect((await say({ parts: [{ text: 'あ' }] })).status).toBe(200)
  const calls = vi.spyOn(globalThis, 'fetch')
  const later = say({ parts: [{ text: 'う' }] })
  await vi.waitFor(() => expect(calls.mock.settledResults.filter((r) => r.type === 'rejected')).toHaveLength(1), { timeout: 20_000, interval: 1 })
  calls.mockRestore()
  await listen(fakeEngine(), port)
  expect((await later).status).toBe(200)
})

it('keeps the settings for all devices, without the ones it cannot use', async () => {
  const state = async (change?: object) => (await (await fetch(`${base}/api/voice${change ? '/settings' : ''}`, change && { method: 'POST', body: JSON.stringify(change) })).json()) as VoiceState
  const first = await state()
  expect(first.settings).toMatchObject({ ...DEFAULT_VOICES, pool: [30], cast: {} })
  expect(first.voices).toEqual([{ name: 'No.7', styles: [{ id: 30, name: 'アナウンス' }] }])
  expect(first.cast).toContain('アン')
  await state({ ...DEFAULT_VOICES, speed: 0.7, pitch: 'x', main: 99, cast: { アン: 30, ケン: 99 } })
  const { settings } = await state({ pause: 2 })
  // The fake engine has one voice, so that is everybody's.
  expect(settings).toMatchObject({ main: 30, speed: 0.7, pause: 2, cast: { アン: 30, ケン: 30 } })
  expect((await state()).settings).toEqual(settings)
  expect((await state({ cast: null })).settings.speed).toBe(0.7)
})

it('gives everybody a voice that stays theirs', () => {
  const s = cleanVoices({ cast: { アン: 1 } }, () => true)
  expect([voiceOf('', s), voiceOf('アン', s), voiceOf('ケン', s)]).toEqual([30, 1, 11])
  expect(voiceOf('ユウタ', s)).toBe(voiceOf('ユウタ', DEFAULT_VOICES))
})

it('has a random voice of the chosen ones read, and the same one again that day', () => {
  const words = Array.from({ length: 300 }, (_, i) => [{ text: `言葉${i}` }])
  const s = cleanVoices({ random: true, pool: [1, 2, 2, 3] }, () => true)
  const styles = words.map((w) => voiceRequest(w, {}, s).style)
  for (const v of [1, 2, 3]) expect(styles.filter((x) => x === v).length).toBeGreaterThan(60)
  expect(words.map((w) => voiceRequest(w, { slow: true }, s).style)).toEqual(styles)
  expect(words.map((w) => randomVoice(w, s.pool, 'monday'))).not.toEqual(words.map((w) => randomVoice(w, s.pool, 'tuesday')))
  // The story and trying out a voice stay as they are, and so does everything when it's off.
  expect([voiceRequest(words[0], { speaker: '' }, s).style, voiceRequest(words[0], { style: 7 }, s).style]).toEqual([30, 7])
  expect(new Set(words.map((w) => voiceRequest(w, {}, { ...s, random: false }).style))).toEqual(new Set([30]))
})

it('never leaves the random voice without a voice', () => {
  expect(cleanVoices({ random: true, pool: [] }, () => true).pool).toEqual([30])
  expect(cleanVoices({ random: true, pool: [5] }, (v) => v === 9, 9)).toMatchObject({ main: 9, pool: [9] })
  expect(cleanVoices({ main: 4 }, () => true)).toMatchObject({ random: false, pool: DEFAULT_VOICES.pool })
})

it('deletes the recordings not used for longest', async () => {
  const at = mkdtempSync(join(tmpdir(), 'voice-'))
  for (const [i, name] of ['old', 'mid', 'new'].entries()) {
    writeFileSync(join(at, name), 'x'.repeat(10))
    utimesSync(join(at, name), i + 1, i + 1)
  }
  await prune(at, 20)
  expect(readdirSync(at).toSorted()).toEqual(['mid', 'new'])
})

const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', body: JSON.stringify(body) })

it("has an episode's lines ready before anybody listens", async () => {
  const line = (speaker: string, text: string, ruby?: string) => ({ speaker, pieces: [{ segments: [{ text, ruby }, { text: 'です。' }] }] })
  const episode = { day: '2026-01-01', number: 1, title: 'x', cast: [{ name: 'アン', about: '' }], lines: [line('', '学校', 'がっこう'), line('アン', 'はい')] } as unknown as StoryEpisode
  store.addEpisode(episode)
  expect((await fetch(`${base}/api/story/episode?day=2026-01-01`)).status).toBe(200)
  await vi.waitFor(() => expect(readdirSync(dir).filter((f) => f.endsWith('.wav'))).toHaveLength(2), { timeout: 20_000 })
  // Asked for the way the page does it.
  const { settings } = (await (await fetch(`${base}/api/voice`)).json()) as VoiceState
  for (const l of episode.lines) {
    const req = voiceRequest(l.pieces.flatMap((p) => p.segments), { speaker: l.speaker }, settings)
    expect(episodeRequests(episode, settings)).toContainEqual(req)
    expect((await say({ ...req, ahead: true })).status).toBe(200)
  }
  expect(spoken).toHaveLength(2)
})

it('lets a tap go before what is made ahead', async () => {
  const text = (t: string, ahead?: boolean) => ({ parts: [{ text: t }], style: 30, ahead })
  const first = say(text('いち'))
  await vi.waitFor(() => expect(asked).toEqual(['いち']), { timeout: 20_000, interval: 1 })
  const ahead = [say(text('に', true)), say(text('さん', true))]
  await post('/api/voice/ahead', { requests: [text('ご'), { parts: 'x' }] })
  await new Promise((r) => setTimeout(r, 30))
  const tapped = say(text('よん'))
  expect((await post('/api/voice/hurry', text('さん'))).status).toBe(200)
  await Promise.all([first, tapped, ...ahead])
  await vi.waitFor(() => expect(spoken).toHaveLength(5), { timeout: 20_000 })
  const order = spoken.map((q) => q.kana)
  expect(order.slice(1, 3).toSorted()).toEqual(['さん', 'よん'])
  expect([order[0], ...order.slice(3)]).toEqual(['いち', 'に', 'ご'])
  expect((await post('/api/voice/ahead', { requests: Array(101).fill(text('あ')) })).status).toBe(400)
})

it('makes the rest ahead when the engine refuses one text, but not when it is gone', async () => {
  const text = (t: string) => ({ parts: [{ text: t }], style: 30 })
  await post('/api/voice/ahead', { requests: [text('だめ'), text('に'), text('さん')] })
  await vi.waitFor(() => expect(spoken.map((q) => q.kana)).toEqual(['に', 'さん']), { timeout: 20_000 })
  expect(asked).toContain('だめ')
  expect((await say(text('だめ'))).status).toBe(502)

  await vi.waitFor(() => expect(readdirSync(dir).filter((f) => f.endsWith('.wav'))).toHaveLength(2), { timeout: 20_000 })
  const { port } = engine.address() as AddressInfo
  engine.closeAllConnections()
  await new Promise((r) => engine.close(r))
  const calls = vi.spyOn(globalThis, 'fetch')
  await post('/api/voice/ahead', { requests: [text('よん'), text('ご'), text('ろく')] })
  await new Promise((r) => setTimeout(r, 400))
  expect(calls.mock.calls.filter(([u]) => String(u).includes('audio_query')).map(([u]) => new URL(String(u)).searchParams.get('text'))).not.toContain('ろく')
  calls.mockRestore()
  await listen(fakeEngine(), port)
  await new Promise((r) => setTimeout(r, 400))
  expect(spoken).toHaveLength(2)
})

it('has a limit for one person, that nobody else notices', async () => {
  const voice = new Voice(`http://127.0.0.1:${(engine.address() as AddressInfo).port}`, dir)
  // Asked for once, so that the requests below only have to queue up.
  await voice.voices()
  const stop = new AbortController()
  const speak = (t: string, who: string) => voice.speak({ parts: [{ text: t }], style: 30 }, who, stop.signal)
  const all = Array.from({ length: 41 }, (_, i) => speak(`あ${'い'.repeat(i)}`, 'greedy').catch(() => {}))
  await new Promise((r) => setTimeout(r, 50))
  await expect(speak('もう', 'greedy')).rejects.toThrow('Too much')
  expect((await speak('わたし', 'other'))?.toString()).toBe('RIFF')
  stop.abort()
  await Promise.all(all)
})
