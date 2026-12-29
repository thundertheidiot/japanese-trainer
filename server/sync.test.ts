import { spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Accounts, type Account } from './accounts.ts'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { createApp } from './app.ts'
import { CardService } from './cards.ts'
import { Learners } from './learners.ts'
import { Store } from './store.ts'
import { CardSync, syncServers } from './sync.ts'
import type { CardsState, ReviewState, ReviewStatus } from './types.ts'

describe('the address of a sync server', () => {
  it.each([
    ['sync.example.com', ['https://sync.example.com/']],
    [' https://sync.example.com/anki ', ['https://sync.example.com/anki/']],
    ['http://sync.example.com:8080', ['http://sync.example.com:8080/']],
    // Only inside a network is it worth trying without https.
    ['homeserver:27701', ['https://homeserver:27701/', 'http://homeserver:27701/']],
    ['10.0.0.2:27701//', ['https://10.0.0.2:27701/', 'http://10.0.0.2:27701/']],
    ['pi.lan', ['https://pi.lan/', 'http://pi.lan/']],
    ['[fd00::2]:27701', ['https://[fd00::2]:27701/', 'http://[fd00::2]:27701/']],
    ['8.8.8.8:27701', ['https://8.8.8.8:27701/']],
    ['[2606:4700::1111]:27701', ['https://[2606:4700::1111]:27701/']],
  ])('can be %s', (typed, tried) => expect(syncServers(typed)).toEqual(tried))

  it.each(['', '   ', 'ftp://x.org', 'https://', 'https://me:pw@x.org', 'x.org/?a=b', 'not an address', 'file:///etc/passwd'])("can't be %j", (typed) =>
    expect(() => syncServers(typed)).toThrow('sync.example.com'),
  )
  it.each(['ankiweb.net', 'https://sync.ankiweb.net/'])("can't be %s", (typed) => expect(() => syncServers(typed)).toThrow("Anki's own apps"))
})

describe('keeping in sync', () => {
  let asked: { action: string; params: Record<string, unknown> }[]
  let fails: string | null
  let choose: boolean
  let settled: number
  let store: Store
  /** Holds up a sync. */
  let hold: Promise<void> | null
  const of = (trusted: boolean, standard: string | null = null) =>
    new CardSync({ trusted, standard }, {
      file: async () => null,
      call: (async (action: string, params: Record<string, unknown>) => {
        asked.push({ action, params })
        if (fails) throw new AnkiCallError(fails)
        if (action === 'sync') await hold
        return action === 'syncLogin' ? { key: 'k' } : { choose: choose && !params.replace }
      }) as AnkiCall,
    }, store, async () => void settled++)
  const actions = () => asked.splice(0).map((a) => a.action)

  beforeEach(() => {
    vi.useFakeTimers()
    asked = []
    fails = null
    choose = false
    settled = 0
    store = new Store(':memory:')
    hold = null
  })
  afterEach(() => vi.useRealTimers())

  it('does nothing before somebody connects, or after they disconnect', async () => {
    const s = of(true)
    await s.run()
    s.later()
    await s.connect('sync.example.com', 'me', 'secret')
    expect(actions()).toEqual(['syncLogin', 'sync', 'syncMedia'])
    s.later()
    s.disconnect()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    await s.run()
    expect(actions()).toEqual([])
    expect(s.state()).toMatchObject({ username: null, error: '' })
  })

  it('never keeps the password', async () => {
    const s = of(true)
    await s.connect('sync.example.com', 'me', 'secret')
    expect(asked[0].params.password).toBe('secret')
    expect(JSON.stringify(asked.slice(1))).not.toContain('secret')
    expect(JSON.stringify(s.state())).not.toContain('"k"')
    expect(JSON.stringify(store.all('SELECT * FROM settings'))).toContain('sync.example.com')
    expect(JSON.stringify(store.all('SELECT * FROM settings'))).not.toContain('secret')
  })

  it('stays disconnected when a sync was under way', async () => {
    let go = () => {}
    hold = new Promise((r) => (go = r))
    const s = of(true)
    const connecting = s.connect('sync.example.com', 'me', 'secret')
    await vi.waitFor(() => expect(asked.map((a) => a.action)).toContain('sync'))
    s.disconnect()
    go()
    await connecting
    expect(s.state().username).toBeNull()
  })

  it("doesn't send a password that was refused once more without https", async () => {
    fails = 'Your email or password was incorrect; please try again.'
    await expect(of(true).connect('homeserver', 'me', 'wrong')).rejects.toThrow("doesn't know")
    expect(asked.map((a) => a.params.server ?? a.params.url)).toEqual(['https://homeserver/'])
    asked = []
    fails = 'network error'
    await expect(of(true).connect('homeserver', 'me', 'x')).rejects.toThrow("can't be reached")
    expect(asked).toHaveLength(2)
  })

  it('says which servers may be inside the network', async () => {
    const may = async (s: CardSync, address: string) => {
      await s.connect(address, 'me', 'x')
      return [...new Set(asked.splice(0).map((a) => a.params.private))]
    }
    expect(await may(of(true), 'http://10.0.0.2/')).toEqual([true])
    expect(await may(of(false), 'http://10.0.0.2/')).toEqual([false])
    expect(await may(of(false, 'http://10.0.0.2/'), 'http://10.0.0.2')).toEqual([true])
    expect(await may(of(false, 'http://10.0.0.2/'), 'http://10.0.0.3')).toEqual([false])
  })

  it('looks now and then, and again a while after the last answer', async () => {
    const s = of(true)
    await s.connect('sync.example.com', 'me', 'x')
    actions()
    await s.look()
    expect(actions()).toEqual([])
    await vi.advanceTimersByTimeAsync(61_000)
    await s.look()
    expect(actions()).toEqual(['sync', 'syncMedia'])
    s.later()
    await vi.advanceTimersByTimeAsync(4 * 60_000)
    s.later()
    await vi.advanceTimersByTimeAsync(4 * 60_000)
    expect(actions()).toEqual([])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(actions()).toEqual(['sync', 'syncMedia'])
  })

  it('carries on without the server, says so, and recovers', async () => {
    const s = of(true)
    await s.connect('sync.example.com', 'me', 'x')
    fails = 'A network error occurred.\n\nError details: x'
    await s.run()
    expect(s.problem()).toContain("can't be reached")
    fails = null
    await s.run()
    expect(s.problem()).toBeNull()
  })

  it('finishes the recordings of one server before those of the next, and forgets how that went', async () => {
    const media: { params: Record<string, unknown>; resolve: () => void; reject: (e: Error) => void }[] = []
    const s = new CardSync({ trusted: true, standard: null }, {
      file: async () => null,
      call: (async (action: string, params: Record<string, unknown>) =>
        action === 'syncLogin' ? { key: 'k' } : action === 'sync' ? { choose: false } : new Promise<void>((resolve, reject) => media.push({ params, resolve, reject }))) as AnkiCall,
    }, new Store(':memory:'), async () => {})
    await s.connect('one.example.com', 'me', 'x')
    await s.connect('two.example.com', 'me', 'x')
    expect(media.map((m) => m.params.url)).toEqual(['https://one.example.com/'])
    media[0].reject(new AnkiCallError('A problem with the first'))
    await vi.waitFor(() => expect(media).toHaveLength(2))
    expect(media[1].params).toMatchObject({ url: 'https://two.example.com/', username: 'me' })
    expect(s.state()).toMatchObject({ error: '', media: true })
    // The same one again isn't another.
    await s.run()
    media[1].resolve()
    await vi.waitFor(() => expect(s.busy).toBe(false))
    expect(media).toHaveLength(2)
    expect(s.state().error).toBe('')
  })

  it('leaves the choice between two copies to you', async () => {
    const s = of(true)
    choose = true
    await s.connect('sync.example.com', 'me', 'x')
    expect(s.state()).toMatchObject({ choose: true, last: 0 })
    expect(s.problem()).toContain("don't match")
    expect(actions()).toEqual(['syncLogin', 'sync'])
    await s.run({ replace: 'here' })
    expect(asked[0].params.replace).toBe('here')
    expect(s.state()).toMatchObject({ choose: false })
    expect(s.problem()).toBeNull()
  })
})

it('does not sync while cards are being added, from the start of the upload', async () => {
  const asked: string[] = []
  const call = (async (action: string) => {
    asked.push(action)
    return action === 'syncLogin' ? { key: 'k' } : action === 'sync' ? { choose: false, replaced: false } : action === 'decks' ? [] : { found: 0, added: 0, updated: 0 }
  }) as AnkiCall
  const service = { folder: () => mkdtempSync(join(tmpdir(), 'trainer-')), of: () => ({ call, file: async () => null }) }
  const accounts = new Accounts(':memory:')
  const learners = new Learners(mkdtempSync(join(tmpdir(), 'trainer-')), service as never)
  const app = createApp({ accounts, learners, cards: service, staticDir: '', ai: null })
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`
  const { sync } = learners.of(accounts.owner())
  try {
    await sync.connect('sync.example.com', 'me', 'x')
    await vi.waitFor(() => expect(sync.busy).toBe(false))
    asked.length = 0
    let body!: ReadableStreamDefaultController<Uint8Array>
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (body = c) })
    const upload = fetch(`${base}/api/cards/import?whole`, { method: 'POST', body: stream, duplex: 'half' } as RequestInit)
    body.enqueue(new Uint8Array(10))
    const ask = () => fetch(`${base}/api/cards/sync`, { method: 'POST', body: '{}' })
    await vi.waitFor(async () => expect((await ask()).status).toBe(409))
    asked.length = 0
    // Reviews go on without.
    await sync.run()
    expect(asked).toEqual([])
    body.close()
    expect((await upload).status).toBe(200)
    expect(asked[0]).toBe('importCollection')
    expect((await ask()).status).toBe(200)
    expect(asked).toContain('sync')
  } finally {
    app.close()
    app.closeAllConnections()
  }
})

const PROGRAM = process.env.CARDS_BIN || join(import.meta.dirname, '../cards/target/release/trainer-cards')
/** The real thing, as from nixpkgs#anki-sync-server. nix/test.nix goes through this as well. */
const SERVER = process.env.ANKI_SYNC_SERVER

describe.skipIf(!SERVER)("with Anki's own sync server", () => {
  let PORT: number
  let anki: ChildProcess
  let app: Server
  let base: string
  let who: Account
  let service: CardService
  let accounts: Accounts

  /** One that nobody uses. */
  const freePort = async () => {
    const s = createServer()
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    const { port } = s.address() as AddressInfo
    await new Promise((r) => s.close(r))
    return port
  }
  const start = async () => {
    anki = spawn(SERVER!, { env: { SYNC_USER1: 'me:secret', SYNC_BASE: syncDir, SYNC_HOST: '127.0.0.1', SYNC_PORT: String(PORT) }, stdio: 'ignore' })
    await vi.waitFor(() => fetch(`http://127.0.0.1:${PORT}/health`), { timeout: 20_000 })
  }
  let syncDir: string
  beforeEach(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'trainer-'))
    syncDir = join(dir, 'sync')
    PORT = await freePort()
    await start()
    service = new CardService(PROGRAM, join(dir, 'cards'))
    accounts = new Accounts(':memory:')
    who = accounts.owner()
    app = createApp({ accounts, learners: new Learners(dir, service), cards: service, staticDir: '', ai: null, auth: { account: () => who } as never })
    await new Promise<void>((r) => app.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`
  })
  afterEach(() => {
    anki.kill()
    app.close()
    service.stop()
  })
  const post = async <T>(path: string, body: unknown = {}) => (await fetch(base + path, { method: 'POST', body: JSON.stringify(body) })).json() as Promise<T & { error?: string }>
  const add = (file: string, how: string) => fetch(`${base}/api/cards/import?${how}`, { method: 'POST', body: readFileSync(join(import.meta.dirname, '../cards/fixtures', file)) })
  const connect = (server = `127.0.0.1:${PORT}`, password = 'secret') => post<CardsState>('/api/cards/sync/connect', { server, username: 'me', password })

  it('brings reviews from one place to another', async () => {
    await add('plain.apkg', '')
    expect((await connect(undefined, 'wrong')).error).toContain("doesn't know")
    expect((await connect()).sync).toMatchObject({ server: `http://127.0.0.1:${PORT}/`, username: 'me', error: '', choose: false })
    let s = await post<ReviewState>('/api/review/start')
    s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 4 })
    expect(await post<ReviewStatus>('/api/review/finish', { session: s.session })).toMatchObject({ counts: { new: 19 }, syncError: null })
    // Somebody else's place at the same sync server, where nothing is yet.
    who = accounts.login({ issuer: 'i', subject: 's', name: 'Other' })
    // Members can't look around in the network the trainer is in.
    for (const server of [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]) expect((await connect(server)).error, server).toMatch(/public IPv4 address|can't be reached/)
    who = { ...who, id: 'second', tier: 'owner' }
    const there = await connect()
    expect(there).toMatchObject({ decks: [{ cards: 25 }], reviewDeck: 'Kaishi 1.5k', sync: { choose: false } })
    expect((await post<ReviewState>('/api/review/start')).counts.new).toBe(19)
  })

  it('reviews on while the sync server is away', async () => {
    await add('plain.apkg', '')
    await connect()
    anki.kill()
    await new Promise((r) => anki.on('exit', r))
    let s = await post<ReviewState>('/api/review/start')
    s = await post<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade: 4 })
    expect((await post<ReviewStatus>('/api/review/finish', { session: s.session })).syncError).toContain("can't be reached")
    await start()
    expect((await post<CardsState>('/api/cards/sync')).sync).toMatchObject({ error: '' })
  })

  it('sends the recordings to another sync server as well, without a complaint', async () => {
    await add('plain.apkg', '')
    const quiet = () => vi.waitFor(async () => expect(((await (await fetch(`${base}/api/cards`)).json()) as CardsState).sync).toMatchObject({ media: false, error: '' }), { timeout: 20_000 })
    await connect()
    await quiet()
    const dir = mkdtempSync(join(tmpdir(), 'trainer-'))
    const otherPort = await freePort()
    const other = spawn(SERVER!, { env: { SYNC_USER1: 'me:secret', SYNC_BASE: dir, SYNC_HOST: '127.0.0.1', SYNC_PORT: String(otherPort) }, stdio: 'ignore' })
    try {
      await vi.waitFor(() => fetch(`http://127.0.0.1:${otherPort}/health`), { timeout: 20_000 })
      const sent = (base: string) => readdirSync(join(base, 'me/media'), { recursive: true }).length
      expect((await connect(`127.0.0.1:${otherPort}`)).sync).toMatchObject({ choose: false })
      await quiet()
      expect(sent(dir)).toBeGreaterThan(0)
      expect(sent(dir)).toBe(sent(syncDir))
    } finally {
      other.kill()
    }
  })

  it('asks which copy to keep when they have nothing in common', async () => {
    await add('plain.apkg', '')
    await connect()
    await vi.waitFor(async () => expect((await add('whole.colpkg', 'whole')).status).toBe(200))
    expect((await post<CardsState>('/api/cards/sync')).sync.choose).toBe(true)
    expect(((await (await fetch(`${base}/api/review`)).json()) as ReviewStatus).syncError).toContain("don't match")
    expect((await post<CardsState>('/api/cards/sync', { replace: 'here' })).sync).toMatchObject({ choose: false, error: '' })
    // What was here had reviews; the sync server's copy had none.
    expect(await post('/api/anki', { action: 'findCards', params: { query: '-is:new' } })).toEqual({ result: [], error: null })
  })

  it('keeps the cards that make way for the ones there', async () => {
    await add('plain.apkg', '')
    await connect()
    await vi.waitFor(async () => expect((await add('whole.colpkg', 'whole')).status).toBe(200))
    expect((await post<CardsState>('/api/cards/sync', { replace: 'here' })).sync).toMatchObject({ choose: false, error: '' })
    const kept = service.folder('kept')
    mkdirSync(kept)
    copyFileSync(join(service.folder(who.id), 'before-sync.anki2'), join(kept, 'collection.anki2'))
    expect(await service.of('kept').call('findCards', { query: '-is:new' })).toHaveLength(12)
  })
})
