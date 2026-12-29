import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { afterAnswer } from '../../server/schedule'
import type { HistoryRow, SyncRequest, SyncResponse } from '../../server/types'

const stat = (last: number, box = 1) => ({ box, due: last, seen: 1, misses: 0, last })

/** The server's own store. By a name TypeScript doesn't follow, as the app is checked without Node's types. */
const STORE = '../../server/store.ts'
let store: { sync(req: SyncRequest): SyncResponse }
let asked: SyncRequest[]
/** Answers a request instead of the server, or holds it up. */
let instead: ((path: string) => Promise<Response> | Response | null) | null
/** How often something was written to localStorage. */
let writes: number

const nothing: SyncRequest = { resets: {}, rows: {}, events: [] }
const put = (id: string, row: HistoryRow) => store.sync({ ...nothing, rows: { [id]: row } })
const onServer = () => store.sync(nothing).rows
function sync(req: SyncRequest): SyncResponse {
  asked.push(req)
  return store.sync(req)
}

/** The app's modules once more, as another tab has them. They share what is stored. */
async function openTab() {
  vi.resetModules()
  const [server, history, outbox] = await Promise.all([import('./server.svelte'), import('./history.svelte'), import('./outbox.svelte')])
  const lookups = await import('./lookups.svelte')
  await server.serverReady
  return { ...server, ...history, ...outbox, ...lookups }
}

beforeEach(async () => {
  store = new (await import(/* @vite-ignore */ STORE)).Store(':memory:')
  writes = 0
  asked = []
  instead = null
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void (stored.set(k, v), writes++), removeItem: (k: string) => void stored.delete(k), key: (i: number) => [...stored.keys()][i] ?? null, get length() { return stored.size } })
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const reply = path === '/api/sync' ? sync(JSON.parse(init.body as string)) : { app: 'japanese-trainer' }
    return (await instead?.(path)) ?? Response.json(reply)
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("opens nothing and sends nothing when another account's things can't be put aside", async () => {
  const mine = JSON.stringify({ x: stat(1) })
  const stored = new Map([['trainer:account', 'a'], ['japanese:history:v1', mine]])
  vi.stubGlobal('localStorage', {
    get length() { return stored.size },
    key: (i: number) => [...stored.keys()][i] ?? null,
    getItem: (k: string) => stored.get(k) ?? null,
    removeItem: (k: string) => void stored.delete(k),
    setItem(k: string, v: string) {
      if (k.startsWith('trainer:of:')) throw new DOMException('full', 'QuotaExceededError')
      stored.set(k, v)
    },
  })
  instead = (path) => (path === '/api/config' ? Response.json({ app: 'japanese-trainer', login: { account: 'b', user: 'B', tier: 'member' } }) : null)
  vi.resetModules()
  const tab = await import('./server.svelte')
  let ready = false
  void tab.serverReady.then(() => (ready = true))
  void tab.syncHistory()
  await vi.waitFor(() => expect(tab.server.noRoom).toBe(true))
  await new Promise((r) => setTimeout(r, 20))
  expect([ready, tab.server.online, asked]).toEqual([false, false, []])
  expect([...stored]).toEqual(expect.arrayContaining([['trainer:account', 'a'], ['japanese:history:v1', mine]]))
})

it('gets everything once, then only what is new', async () => {
  put('a', { last: 1, stat: stat(1) })
  const tab = await openTab()
  await tab.syncHistory()
  put('b', { last: 2, stat: stat(2) })
  await tab.syncHistory()
  expect(asked.map((r) => r.since)).toEqual([undefined, expect.stringMatching(/:1$/)])
  expect(Object.keys(tab.history)).toEqual(['a', 'b'])
})

it('does not let a slow reply in one tab bring back what another has reset since', async () => {
  put('x', { last: 1, stat: stat(1) })
  const a = await openTab()
  await a.syncHistory()
  const b = await openTab()
  let arrive = () => {}
  instead = () => {
    instead = null
    return new Promise((r) => (arrive = () => r(null as never)))
  }
  const slow = b.syncHistory()
  await vi.waitFor(() => expect(asked).toHaveLength(2))
  // Answered in the slow tab after its request went out, so it isn't lost either.
  b.recordAnswer({ id: 'y', prompt: 'y' }, true, { now: 5, mode: 'single' })
  a.resetHistory(['x'])
  await a.syncHistory()
  arrive()
  await slow
  // Not even until the next sync.
  a.updateHistory(() => {})
  expect(Object.keys(a.history)).toEqual(['y'])
  await a.syncHistory()
  await b.syncHistory()
  for (const tab of [a, b]) {
    tab.updateHistory(() => {})
    tab.updateOutbox(() => {})
    expect(Object.keys(tab.history)).toEqual(['y'])
    expect(tab.outbox).toMatchObject({ events: [], dirty: {}, resets: {} })
  }
  expect(onServer()).toMatchObject({ x: { stat: null }, y: { stat: { seen: 1 } } })
})

it('sends an answer another tab just gave with its progress, not as a reset', async () => {
  const a = await openTab()
  await a.syncHistory()
  const b = await openTab()
  b.recordAnswer({ id: 'y', prompt: 'y' }, true, { now: 5, mode: 'single' })
  // Nothing has told this tab yet.
  await a.syncHistory()
  expect(asked.at(-1)!.rows.y.stat).not.toBeNull()
  expect(onServer().y.stat).toMatchObject({ seen: 1, box: 1 })
  await b.syncHistory()
  expect(b.history.y.seen).toBe(1)
})

it('counts an answer once when another tab has stored its progress, but not queued it yet', async () => {
  const a = await openTab()
  await a.syncHistory()
  const b = await openTab()
  a.recordAnswer({ id: 'y', prompt: 'y' }, true, { now: 5, mode: 'single' })
  // What recordAnswer does, with a sync of the other tab in the middle.
  b.updateHistory(() => (b.history.y = afterAnswer(b.history.y, false, 6)))
  await a.syncHistory()
  b.queueEvent({ at: 6, itemId: 'y', prompt: 'y', mode: 'single', correct: false, wrong: [] })
  await b.syncHistory()
  await a.syncHistory()
  expect(onServer().y.stat).toMatchObject({ seen: 2, misses: 1, last: 6 })
  for (const tab of [a, b]) {
    tab.refreshHistory()
    expect(tab.history.y).toMatchObject({ seen: 2, misses: 1, last: 6 })
  }
})

it('writes nothing to storage before it has a reply, as that could cross an answer in another tab', async () => {
  const tab = await openTab()
  await tab.syncHistory()
  instead = () => Promise.reject(new TypeError('offline'))
  const before = writes
  await tab.syncHistory()
  expect(writes).toBe(before)
})

it.each([
  ['the connection breaks', () => Promise.reject(new TypeError('offline'))],
  ['the server is down behind its proxy', () => new Response('bad gateway', { status: 502 })],
])('sends answers later by itself when %s', async (_, fail) => {
  const tab = await openTab()
  vi.useFakeTimers()
  tab.recordAnswer({ id: 'a', prompt: 'a' }, true, { now: 5, mode: 'single' })
  instead = fail
  await tab.syncHistory()
  expect(tab.server.syncError).not.toBe('')
  expect(tab.outbox.events).toHaveLength(1)
  instead = null
  await vi.advanceTimersByTimeAsync(30_000)
  expect(tab.outbox.events).toHaveLength(0)
  expect(tab.server.syncError).toBe('')
  const n = asked.length
  await vi.advanceTimersByTimeAsync(300_000)
  expect(asked).toHaveLength(n)
})

it('does not keep asking when the server refuses', async () => {
  const tab = await openTab()
  vi.useFakeTimers()
  instead = () => Response.json({ error: 'Log in first' }, { status: 401 })
  await tab.syncHistory()
  await vi.advanceTimersByTimeAsync(300_000)
  expect(asked).toHaveLength(1)
})

it.each([
  ['cut off', () => new Response(new ReadableStream({ start: (c) => c.error(new Error('cut off')) })), true],
  ['a page from a static host', () => new Response('<p>hi'), false],
])('tries again when the first reply was %s: %#', async (_, reply, retries) => {
  vi.useFakeTimers()
  instead = reply
  const tab = await openTab()
  expect(tab.server.online).toBe(false)
  instead = null
  await vi.advanceTimersByTimeAsync(30_000)
  expect(tab.server.online).toBe(retries)
})

describe('words looked up in the story', () => {
  const word = (id: string, at: number) => ({ day: '2026-12-01', id, at, text: '犬', reading: 'いぬ', meaning: 'dog' })
  const at = Date.now() - 1000

  it('survive a reload, reach other devices, and are cleared there by an answer here', async () => {
    const a = await openTab()
    a.addLookups([word('anki:1', at), word('anki:2', at + 1)])
    a.addLookups([word('anki:1', at + 5)])
    const reloaded = await openTab()
    expect(reloaded.lookups.list).toHaveLength(2)
    expect(reloaded.waitingIds(reloaded.history)).toEqual([])
    reloaded.joinLookups('2026-12-01', at + 10)
    await reloaded.syncHistory()
    expect(reloaded.outbox.lookups).toEqual({})

    // Another device, with a storage of its own.
    const first = localStorage
    const stored = new Map<string, string>()
    const second = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) }
    const sync = async (tab: typeof a) => {
      vi.stubGlobal('localStorage', tab === reloaded ? first : second)
      await tab.syncHistory()
    }
    vi.stubGlobal('localStorage', second)
    const b = await openTab()
    await b.syncHistory()
    expect(b.waitingIds(b.history)).toEqual(['anki:1', 'anki:2'])
    b.recordAnswer({ id: 'anki:1#meaning', prompt: '犬' }, true, { now: at + 20, mode: 'meaning' })
    expect(b.waitingIds(b.history)).toEqual(['anki:2'])
    await sync(b)
    await sync(reloaded)
    expect(reloaded.waitingIds(reloaded.history)).toEqual(['anki:2'])

    // A reset takes them along, without bringing back what was answered.
    vi.stubGlobal('localStorage', second)
    b.resetHistory()
    await sync(b)
    await sync(reloaded)
    expect([b.lookups.list, reloaded.lookups.list]).toEqual([[], []])
  })

  it('keep what happened during a sync', async () => {
    const tab = await openTab()
    tab.addLookups([word('anki:1', at)])
    let arrive = () => {}
    instead = () => {
      instead = null
      return new Promise((r) => (arrive = () => r(null as never)))
    }
    const slow = tab.syncHistory()
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    tab.addLookups([word('anki:2', at + 1)])
    tab.joinLookups('2026-12-01', at + 10)
    arrive()
    await slow
    expect(tab.waitingIds(tab.history)).toEqual(['anki:1', 'anki:2'])
    await tab.syncHistory()
    expect(tab.outbox.lookups).toEqual({})
    expect(tab.waitingIds(tab.history)).toEqual(['anki:1', 'anki:2'])
  })

  it('wait for a server that knows about them', async () => {
    const tab = await openTab()
    tab.addLookups([word('anki:1', at)])
    instead = async (path) => (path === '/api/sync' ? Response.json({ rows: {}, cursor: 'x:1' }) : null as never)
    await tab.syncHistory()
    expect(Object.keys(tab.outbox.lookups)).toHaveLength(1)
    expect(tab.lookups.list).toHaveLength(1)
  })
})

it('sends answers and rounds given during a sync with the next one', async () => {
  const tab = await openTab()
  const answer = (now: number) => tab.recordAnswer({ id: 'a', prompt: 'a' }, false, { now, mode: 'single' })
  answer(5)
  instead = () => {
    instead = null
    answer(6)
    tab.queueRound({ at: 6, mode: 'single', source: 'x', items: 1, correct: 0, seconds: 1 })
    return null
  }
  await tab.syncHistory()
  await tab.syncHistory()
  expect(asked.map((r) => [r.events.length, r.rounds!.length])).toEqual([[1, 0], [1, 1]])
  expect(onServer().a.stat).toMatchObject({ seen: 2, misses: 2 })
  await tab.syncHistory()
  expect([asked[2].events, asked[2].rounds]).toEqual([[], []])
})

it('sends what was learned before there was a server', async () => {
  localStorage.setItem('japanese:history:v1', JSON.stringify({ old: { ...stat(8, 3), seen: 4 } }))
  await (await openTab()).syncHistory()
  expect(onServer().old.stat).toMatchObject({ box: 3, seen: 4 })
})

describe('with a login', () => {
  const as = (account: string) => (path: string) => (path === '/api/config' ? Response.json({ app: 'japanese-trainer', login: { account, user: account, tier: 'member' } }) : null)

  it('says whose answers it sends', async () => {
    instead = as('a')
    await (await openTab()).syncHistory()
    expect(asked[0].account).toBe('a')
  })

  it('opens again when somebody else is logged in now, before anything is sent', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    localStorage.setItem('trainer:account', 'b')
    instead = as('a')
    vi.resetModules()
    const tab = await import('./server.svelte')
    void tab.syncHistory()
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    await new Promise((r) => setTimeout(r, 20))
    expect([tab.server.online, asked]).toEqual([false, []])
  })

  it('asks for it when the server wants one', async () => {
    const tab = await openTab()
    expect(tab.server.loginNeeded).toBe(false)
    instead = () => Response.json({ error: 'Log in first' }, { status: 401 })
    await tab.syncHistory()
    expect(tab.server.loginNeeded).toBe(true)
  })
})
