import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from './app.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import type { VoiceRequest, VoiceState } from './types.ts'
import { cleanVoices, DEFAULT_VOICES, voiceOf } from './voice-cast.ts'
import { prune, sound, Voice } from './voice.ts'

let servers: Server[] = []
let engine: Server
let base = ''
let dir = ''
let asked: string[] = []
let spoken: Record<string, unknown>[] = []
/** How the engine reads a text; anything else comes back as it is. */
const READS: Record<string, string> = { あの方は肩が痛い: "アノ'/ホ'オワ/カ'タガ/イタ'イ", あのかたは肩が痛い: "アノ'/カタ'ワ/カ'タガ/イタ'イ", 家を家に: "イエ'オ/イエ'ニ", 家をうちに: "イエ'オ/ウチ'ニ",  この方は: "コノ'/ホ'オワ", このかたは: "コノ'/カタ'ワ", 母は: "ハ'ハワ", 学校: "ガッコオ'" }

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
      return void res.end(JSON.stringify({ kana: READS[text] ?? text }))
    }
    spoken.push(JSON.parse(body))
    setTimeout(() => res.end('RIFF'), 150)
  })

beforeEach(async () => {
  asked = []
  spoken = []
  dir = mkdtempSync(join(tmpdir(), 'voice-'))
  engine = fakeEngine()
  const voice = new Voice(`http://127.0.0.1:${await listen(engine)}/`, dir, [50])
  base = `http://127.0.0.1:${await listen(createApp({ ...ownerWith(new Store(':memory:')), staticDir: '', ai: null, voice }))}`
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
  await vi.waitFor(() => expect(asked).toEqual(['いち']), { interval: 1 })
  const gone = new AbortController()
  const second = fetch(`${base}/api/voice/speak`, { method: 'POST', signal: gone.signal, body: JSON.stringify({ style: 30, ...parts('に') }) }).catch(() => null)
  await new Promise((r) => setTimeout(r, 50))
  gone.abort()
  await second
  expect((await first).status).toBe(200)
  expect((await say(parts('さん'))).status).toBe(200)
  expect(spoken.map((q) => q.kana)).toEqual(['いち', 'さん'])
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
  const later = say({ parts: [{ text: 'う' }] })
  await listen(fakeEngine(), port)
  expect((await later).status).toBe(200)
})

it('keeps the settings for all devices, without the ones it cannot use', async () => {
  const state = async (change?: object) => (await (await fetch(`${base}/api/voice${change ? '/settings' : ''}`, change && { method: 'POST', body: JSON.stringify(change) })).json()) as VoiceState
  const first = await state()
  expect(first.settings).toMatchObject({ ...DEFAULT_VOICES, cast: {} })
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

it('deletes the recordings not used for longest', async () => {
  const at = mkdtempSync(join(tmpdir(), 'voice-'))
  for (const [i, name] of ['old', 'mid', 'new'].entries()) {
    writeFileSync(join(at, name), 'x'.repeat(10))
    utimesSync(join(at, name), i + 1, i + 1)
  }
  await prune(at, 20)
  expect(readdirSync(at).toSorted()).toEqual(['mid', 'new'])
})
