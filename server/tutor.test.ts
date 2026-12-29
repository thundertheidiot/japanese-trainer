import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Albedo, newId } from './albedo.ts'
import { createApp } from './app.ts'
import type { Oidc } from './auth.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import { cleanQuestion, compose, readQuestion, Tutor } from './tutor.ts'
import type { StoryEpisode, TutorChat, TutorEvent } from './types.ts'

const line = (speaker: string, ja: string, en: string) => ({ speaker, ja, en, pieces: [], tokens: [], grammar: [], newWords: 0 })
const episode: StoryEpisode = {
  day: '2026-12-24', number: 3, title: 'The cat', lines: [line('アン', '本[ほん]です。', 'It is a book.'), line('', '猫[ねこ]です。', 'It is a cat.')],
  summary: '', cast: [{ name: 'アン', about: 'a student' }], words: [], grammar: { introduced: null, missing: null, practised: [], planned: [] },
}

interface Session {
  id: string
  created: any
  config: { etag: number; patches: any[] }
  history: any[]
  outcomes: Record<string, { code: string; detail: string }>
  live: any[]
  phase: string
  inputs: Map<string, string>
}

/** As much of albedo's daemon as the trainer uses, with the shapes the real one sends. */
class Daemon {
  sessions = new Map<string, Session>()
  sockets = new Set<Socket>()
  follows: { socket: Socket; key: string; session: string }[] = []
  requests: string[] = []
  interrupts = 0
  /** Answers one input as if the connection broke, after storing it. */
  loseReply = false
  busy = false
  server: Server

  constructor() {
    this.server = createServer(async (req, res) => {
      let text = ''
      for await (const c of req) text += c
      const [path] = req.url!.split('?')
      this.requests.push(`${req.method} ${req.url}`)
      const send = (status: number, body: object, headers = {}) => void res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
      const problem = (status: number, code: string) => send(status, { status, code, title: code, detail: `because of ${code}` })
      if (req.headers.authorization !== 'Bearer secret') return problem(401, 'unauthorized')
      const [, , id, what, input] = path.split('/')
      if (req.method === 'PUT' && !what) {
        if (req.headers['if-none-match'] !== '*') return problem(428, 'precondition_required')
        this.sessions.set(id, { id, created: JSON.parse(text), config: { etag: 1, patches: [] }, history: [], outcomes: {}, live: [], phase: 'idle', inputs: new Map() })
        return send(201, { id, effective_selection: { extensions: { run: true, codex: true, mcp: true, rolling: false, skills: true, late: true }, mcp: { 'japanese-trainer': true, jisho: true, web: true } } })
      }
      const s = this.sessions.get(id)
      if (!s) return problem(404, 'session_not_found')
      if (what === 'catalog') {
        const of = (id: string, shelf: string) => ({ id, kind: 'extension', extension: { shelf } })
        const second = req.url!.includes('next=more%2B')
        return send(200, { discovery: second ? { candidates: [of('codex', 'providers')], next: null } : { candidates: [of('run', 'builtins'), { id: 'x', kind: 'skill' }], next: 'more+' } })
      }
      if (what === 'configuration' && req.method === 'GET') return send(200, { id }, { etag: `"${s.config.etag}"` })
      if (what === 'configuration') {
        if (req.headers['if-match'] !== `"${s.config.etag}"`) return problem(412, 'precondition_failed')
        if (this.busy) return problem(409, 'session_busy')
        s.config.etag++
        s.config.patches.push(JSON.parse(text))
        return send(200, { resource: {}, application: {} })
      }
      if (what === 'inputs') {
        if (!s.inputs.has(input)) {
          s.inputs.set(input, JSON.parse(text).text)
          s.history.push(this.entry(s, 'user', JSON.parse(text).text))
        }
        if (this.loseReply) {
          this.loseReply = false
          return void req.socket.destroy()
        }
        return send(202, { id: input })
      }
      if (what === 'interrupt') {
        this.interrupts++
        return send(200, { state: 'requested' })
      }
      if (what === 'history') return send(200, this.history(s))
      problem(404, 'not_found')
    })
    this.server.on('upgrade', (req, socket: Socket) => {
      if (req.headers.authorization !== 'Bearer secret') return void socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n')
      const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
      this.sockets.add(socket)
      socket.on('close', () => {
        this.sockets.delete(socket)
        this.follows = this.follows.filter((f) => f.socket !== socket)
      })
      socket.on('error', () => {})
      socket.on('data', (d) => {
        if ((d[0] & 15) !== 1) return void socket.end()
        // Commands fit in one short masked frame.
        const long = (d[1] & 127) === 126
        const size = long ? d.readUInt16BE(2) : d[1] & 127
        const at = long ? 4 : 2
        const command = JSON.parse(Buffer.from(d.subarray(at + 4, at + 4 + size).map((b, i) => b ^ d[at + (i % 4)])).toString())
        const s = this.sessions.get(command.session_id)
        if (!s) return this.frame(socket, { key: command.key, failure: { code: 'session_not_found', detail: 'gone' } })
        this.follows.push({ socket, key: command.key, session: s.id })
        this.reset(s)
      })
    })
  }

  entry = (s: Session, kind: string, text: string) => {
    const position = s.history.length + 1
    return { id: String(position), position, kind, turn_id: `turn-${s.history.filter((e) => e.kind === 'user').length + (kind === 'user' ? 1 : 0)}`, content: [{ kind: 'text', text }], content_complete: true }
  }
  history = (s: Session) => ({ items: s.history, older: null, newer: null, high_water: s.history.length, turn_outcomes: s.outcomes })

  frame(socket: Socket, value: object) {
    const data = Buffer.from(JSON.stringify(value))
    const head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255])
    socket.write(Buffer.concat([head, data]))
  }
  emit(s: Session, events: object[], more = {}) {
    for (const f of this.follows) if (f.session === s.id) this.frame(f.socket, { key: f.key, batch: { generation: 'g', cursor: 1, events, ...more } })
  }
  /** What a new connection or a new generation starts with. */
  reset(s: Session) {
    this.emit(s, [{ type: 'reset', data: { reason: 'initial' } }], { snapshot: { status: { phase: s.phase }, pending_inputs: [], active_output: s.live, history: this.history(s) } })
  }
  status(s: Session, phase: string) {
    s.phase = phase
    this.emit(s, [{ type: 'status', data: { phase } }])
  }
  text(s: Session, text: string) {
    this.emit(s, [{ type: 'text', data: { run_id: 'r', message_id: 'm', text } }])
  }
  commit(s: Session, text: string) {
    s.history.push(this.entry(s, 'assistant', text))
    s.live = []
    this.emit(s, [{ type: 'message', data: { entry_id: 'x', position: 1, kind: 'assistant', replaces_live_ids: ['m'] } }])
  }
}

let daemon: Daemon
let store: Store
let base = ''
let servers: Server[] = []
let streams: AbortController[] = []

const listen = async (s: Server) => {
  servers.push(s)
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
const ai = { baseUrl: 'http://127.0.0.1:1', model: 'codex/luna' }
const open = { staticDir: '/nonexistent', ai }

beforeEach(async () => {
  daemon = new Daemon()
  const url = await listen(daemon.server)
  store = new Store(':memory:')
  store.addEpisode(episode)
  base = await listen(createApp({ ...open, ...ownerWith(store), tutor: new Tutor(new Albedo({ url: `${url}/`, token: 'secret' }), store, '/var/empty') }))
})
afterEach(() => {
  for (const s of streams) s.abort()
  for (const s of daemon.sockets) s.destroy()
  for (const s of servers) {
    s.closeAllConnections()
    s.close()
  }
  servers = []
  streams = []
})

const post = (path: string, body: object, headers = {}) => fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers })
const put = (question: string, about: object | null = null) => post('/api/story/chat', { day: episode.day, question, about })
const only = () => [...daemon.sessions.values()].at(-1)!

/** What a browser shows: the last chat, with the text that came after it. */
async function watch() {
  const gone = new AbortController()
  streams.push(gone)
  const res = await fetch(`${base}/api/story/chat?day=${episode.day}`, { signal: gone.signal })
  const seen = { chat: null as TutorChat | null, headers: res.headers, events: 0 }
  void (async () => {
    let rest = ''
    for await (const c of res.body!.pipeThrough(new TextDecoderStream())) {
      const parts = (rest + c).split('\n\n')
      rest = parts.pop()!
      for (const p of parts) {
        if (!p.startsWith('data: ')) continue
        const e = JSON.parse(p.slice(6)) as TutorEvent
        seen.events++
        if ('chat' in e) seen.chat = e.chat
        else {
          const live = seen.chat!.live.find((l) => l.id === e.id)
          if (live) live.text += e.text
          else seen.chat!.live.push({ id: e.id, text: e.text })
        }
      }
    }
  })().catch(() => {})
  return seen
}
const until = (check: () => void) => vi.waitFor(check, { timeout: 20_000, interval: 20 })

it('starts a bare session for an episode, and goes on in it', async () => {
  expect((await put('Why です?', { from: 0, to: 0, text: '本 です' })).status).toBe(200)
  expect((await put('And here?')).status).toBe(200)
  expect(daemon.sessions.size).toBe(1)
  const s = only()
  expect(s.created).toMatchObject({ kind: 'new', workspace: '/var/empty', provider_profile: 'codex', model: 'luna', name: 'Story 3: The cat' })
  for (const part of ['1. アン: 本[ほん]です。', 'It is a cat.', 'アン (a student)']) expect(s.created.prompts.system).toContain(part)
  // Everything it finds there is off, apart from what reaches models and the two servers.
  expect(s.config.patches).toEqual([
    { selection: { extensions: { run: false, mcp: true, rolling: true, skills: false, late: false }, mcp: { 'japanese-trainer': true, jisho: true, web: false } } },
  ])
  expect([...s.inputs.values()]).toEqual(['[Line 1: 本 です]\n\nWhy です?', 'And here?'])
})

it('starts a chat with your own instructions', async () => {
  store.setSetting('ai-instructions', { tutor: 'Answer in Finnish.', story: 'x' })
  await put('Why?')
  expect(only().created.prompts.system).toMatch(/2\. 猫[^]*:\nAnswer in Finnish\.$/)
})

it('starts only one session for two questions at once', async () => {
  await Promise.all([put('a'), put('b')])
  expect(daemon.sessions.size).toBe(1)
  expect(only().inputs.size).toBe(2)
})

it('shows an answer as it is written, then what was stored', async () => {
  const seen = await watch()
  expect(seen.headers.get('x-accel-buffering')).toBe('no')
  await until(() => expect(seen.chat).toEqual({ messages: [], live: [], busy: false, error: '' }))
  // The stream was there before the session.
  await put('Why?', { from: 0, to: 1, text: 'です' })
  await until(() => expect(seen.chat?.messages).toEqual([{ id: '1', from: 'learner', text: 'Why?', about: { from: 0, to: 1, text: 'です' } }]))
  const s = only()
  daemon.status(s, 'generating')
  daemon.text(s, 'Bec')
  daemon.text(s, 'ause')
  await until(() => expect(seen.chat).toMatchObject({ busy: true, live: [{ id: 'm', text: 'Because' }] }))
  daemon.commit(s, 'Because.')
  daemon.status(s, 'idle')
  await until(() => expect(seen.chat).toMatchObject({ busy: false, live: [], error: '' }))
  expect(seen.chat!.messages[1]).toEqual({ id: '2', from: 'tutor', text: 'Because.', about: null })
})

it('picks up after a dropped connection, with what was missed', async () => {
  await put('Why?')
  const seen = await watch()
  const s = only()
  await until(() => expect(seen.chat?.messages).toHaveLength(1))
  daemon.text(s, 'Be')
  await until(() => expect(seen.chat?.live).toEqual([{ id: 'm', text: 'Be' }]))
  s.live = [{ message_id: 'm', kind: 'text', text: 'Because' }, { message_id: 't', kind: 'thinking', text: 'hm' }]
  s.phase = 'generating'
  for (const socket of daemon.sockets) socket.destroy()
  await until(() => expect(seen.chat).toMatchObject({ busy: true, live: [{ id: 'm', text: 'Because' }] }))
  daemon.text(s, '!')
  await until(() => expect(seen.chat?.live).toEqual([{ id: 'm', text: 'Because!' }]))
})

it('takes a reset in the middle, as after a new generation', async () => {
  await put('Why?')
  const seen = await watch()
  const s = only()
  await until(() => expect(seen.chat?.messages).toHaveLength(1))
  daemon.text(s, 'old')
  await until(() => expect(seen.chat?.live).toHaveLength(1))
  s.history.push(daemon.entry(s, 'assistant', 'New.'))
  daemon.reset(s)
  await until(() => expect(seen.chat).toMatchObject({ live: [], messages: [{ text: 'Why?' }, { text: 'New.' }] }))
})

it('says why there was no answer', async () => {
  await put('Why?')
  const seen = await watch()
  await until(() => expect(seen.chat?.messages).toHaveLength(1))
  const s = only()
  s.outcomes['turn-1'] = { code: 'provider', detail: 'Out of quota' }
  daemon.emit(s, [{ type: 'turn_completed', data: { run_id: 'turn-1', state: 'failed', input_ids: [] } }])
  await until(() => expect(seen.chat?.error).toBe('Out of quota'))
})

it('starts again when the session was deleted', async () => {
  await put('Why?')
  const seen = await watch()
  await until(() => expect(seen.chat?.messages).toHaveLength(1))
  daemon.sessions.clear()
  for (const socket of daemon.sockets) socket.destroy()
  await until(() => expect(seen.chat?.messages).toEqual([]))
  await put('Hello?')
  await until(() => expect(seen.chat?.messages.map((m) => m.text)).toEqual(['Hello?']))

  // Also when a question is the first to notice.
  daemon.sessions.clear()
  expect((await put('Again?')).status).toBe(200)
  expect([...only().inputs.values()]).toEqual(['Again?'])
})

it('asks once, even when the reply gets lost', async () => {
  await put('Why?')
  daemon.loseReply = true
  expect((await put('Really?')).status).toBe(200)
  expect([...only().inputs.values()]).toEqual(['Why?', 'Really?'])
})

it('changes the model of a chat, unless it is in the middle of an answer', async () => {
  await put('Why?')
  store.setSetting('ai-models', { tutor: 'claude/sonnet' })
  daemon.busy = true
  expect((await put('a')).status).toBe(200)
  expect(only().config.patches).toHaveLength(1)
  daemon.busy = false
  await put('b')
  await put('c')
  expect(only().config.patches.slice(1)).toEqual([{ provider_profile: 'claude', model: 'sonnet' }])
  store.setSetting('ai-models', { tutor: 'sonnet' })
  const res = await put('d')
  expect(res.status).toBe(502)
  expect(((await res.json()) as { error: string }).error).toContain('profile/model')
})

it('stops an answer', async () => {
  // Nothing to stop yet.
  expect((await post('/api/story/chat/stop', { day: episode.day })).status).toBe(200)
  await put('Why?')
  await post('/api/story/chat/stop', { day: episode.day })
  expect(daemon.interrupts).toBe(1)
})

it('refuses what is not a question about an episode', async () => {
  expect((await put('  ')).status).toBe(400)
  expect((await post('/api/story/chat', { day: '2020-01-01', question: 'x' })).status).toBe(404)
  expect((await fetch(`${base}/api/story/chat?day=../x`)).status).toBe(404)
  expect(daemon.sessions.size).toBe(0)
})

it('does nothing unless it is turned on', async () => {
  base = await listen(createApp({ ...open, ...ownerWith(store) }))
  expect((await put('Why?')).status).toBe(404)
  expect((await fetch(`${base}/api/story/chat?day=${episode.day}`)).status).toBe(404)
  expect(await (await fetch(`${base}/api/config`)).json()).toMatchObject({ tutor: false })
})

it('is closed without a login, also to the API token', async () => {
  const auth = { account: () => null } as unknown as Oidc
  base = await listen(createApp({ ...open, ...ownerWith(store), auth, apiToken: 'agent', tutor: new Tutor(new Albedo({ url: 'http://127.0.0.1:1', token: 'secret' }), store, '/var/empty') }))
  const headers = { authorization: 'Bearer agent' }
  expect((await fetch(`${base}/api/profile`, { headers })).status).toBe(200)
  for (const path of ['/api/story/chat', '/api/story/chat/stop']) expect((await post(path, { day: episode.day, question: 'x' }, headers)).status).toBe(401)
  expect((await fetch(`${base}/api/story/chat?day=${episode.day}`, { headers })).status).toBe(401)
})

it('never passes the daemon token on', async () => {
  const url = await listen(createServer((_, res) => void res.writeHead(500).end('broken')))
  base = await listen(createApp({ ...open, ...ownerWith(store), tutor: new Tutor(new Albedo({ url, token: 'secret' }), store, '/var/empty') }))
  const res = await put('Why?')
  expect(res.status).toBe(502)
  expect(await res.text()).not.toContain('secret')
})

it('keeps question and quote apart', () => {
  for (const q of [{ question: 'Why?\n\nReally?', about: null }, { question: 'a\n\nb', about: { from: 2, to: 2, text: 'x: ]' } }, { question: 'a', about: { from: 0, to: 3, text: '本' } }])
    expect(readQuestion(compose(q))).toEqual(q)
  const about = { from: 0, to: 1, text: ' 本\n\nです ' }
  expect(cleanQuestion({ question: ' x ', about }, 2)).toEqual({ question: 'x', about: { from: 0, to: 1, text: '本 です' } })
  for (const bad of [{ ...about, to: 2 }, { ...about, from: -1 }, { ...about, from: 1, to: 0 }, { ...about, text: 3 }, 'x', null]) expect(cleanQuestion({ question: 'x', about: bad }, 2)!.about).toBeNull()
  expect(cleanQuestion({ question: 'x', about: { ...about, text: 'あ'.repeat(999) } }, 2)!.about!.text).toHaveLength(401)
})

it('makes ids albedo accepts', () => {
  const at = Date.UTC(2026, 11, 24)
  const id = newId(at)
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(parseInt(id.replace('-', '').slice(0, 12), 16)).toBe(at)
})
