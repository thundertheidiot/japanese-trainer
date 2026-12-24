import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { appFiles, workerFor } from './plugin.ts'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'trainer-'))
  mkdirSync(join(dir, 'assets'))
  for (const [name, text] of [['index.html', 'page'], ['favicon.svg', 'icon'], ['assets/a-1.js', 'code'], ['assets/a-1.js.map', 'map'], ['sw.js', 'old']]) writeFileSync(join(dir, name), text)
})
afterEach(() => vi.useRealTimers())

/** Runs the worker with just enough of a browser around it. */
function run(source: string, network: (url: string) => Promise<Response>, stores = new Map<string, Map<string, Response>>()) {
  const on: Record<string, (e: object) => void> = {}
  class Asked {
    url: string
    method = 'GET'
    redirect: string
    constructor(path: string, { redirect = 'follow' } = {}) {
      this.url = new URL(path, 'https://trainer.example').href
      this.redirect = redirect
    }
  }
  const pathOf = (r: Asked | string) => (typeof r === 'string' ? r : new URL(r.url).pathname)
  const fetch = async (r: Asked) => {
    const res = await network(pathOf(r))
    if (res.redirected && r.redirect === 'error') throw new TypeError('redirected')
    return res
  }
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>()
      stores.set(name, store)
      return {
        // All of them or none.
        addAll: async (all: Asked[]) => {
          const got = await Promise.all(all.map(fetch))
          if (got.some((res) => !res.ok)) throw new TypeError('bad status')
          got.forEach((res, i) => store.set(pathOf(all[i]), res))
        },
        match: async (path: string) => store.get(path)?.clone(),
      }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  runInNewContext(source, { self: { addEventListener: (type: string, f: (e: object) => void) => (on[type] = f), location: { origin: 'https://trainer.example' } }, caches, fetch, Request: Asked, URL, Promise, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) })
  const fire = async (type: string) => {
    let done: unknown
    on[type]({ waitUntil: (p: unknown) => (done = p) })
    await done
  }
  /** Null when the worker leaves the request alone. */
  const get = async (path: string, over = {}) => {
    let reply: Promise<Response> | null = null
    on.fetch({ request: Object.assign(new Asked(path), over), respondWith: (p: Promise<Response>) => (reply = p) })
    return reply && (await (await (reply as Promise<Response>)).text())
  }
  return { stores, fire, get }
}

it('lists the built app, and gets a new version with any change', () => {
  expect(appFiles(dir)).toEqual(['/', '/assets/a-1.js', '/favicon.svg'])
  const before = workerFor(dir)
  expect(before).toBe(workerFor(dir))
  expect(before).not.toContain('__')
  writeFileSync(join(dir, 'index.html'), 'page 2')
  expect(workerFor(dir)).not.toBe(before)
})

it('opens the app without a connection, and takes the newest page with one', async () => {
  let network = async (path: string) => new Response(`${path} v1`)
  const w = run(workerFor(dir), (path) => network(path))
  w.stores.set('trainer-app-old', new Map())
  w.stores.set('something else', new Map())
  await w.fire('install')
  await w.fire('activate')
  expect([...w.stores.keys()].sort()).toEqual(['something else', expect.stringMatching(/^trainer-app-[0-9a-f]{16}$/)])

  network = async (path) => new Response(`${path} v2`)
  expect(await w.get('/')).toBe('/ v2')
  expect(await w.get('/assets/a-1.js')).toBe('/assets/a-1.js v1')
  // The rest is none of its business.
  for (const path of ['/api/config', '/auth/login', 'https://fonts.example/x']) expect(await w.get(path), path).toBeNull()
  expect(await w.get('/', { method: 'POST' })).toBeNull()

  network = async () => { throw new TypeError('offline') }
  expect(await w.get('/')).toBe('/ v1')
  network = async () => new Response('bad gateway', { status: 502 })
  expect(await w.get('/')).toBe('/ v1')

  vi.useFakeTimers()
  network = () => new Promise(() => {})
  const slow = w.get('/')
  await vi.advanceTimersByTimeAsync(4000)
  expect(await slow).toBe('/ v1')
  // Here only the beginning arrives in time, or at all.
  network = async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('/ v2')) }))
  const stuck = w.get('/')
  await vi.advanceTimersByTimeAsync(4000)
  expect(await stuck).toBe('/ v1')
  network = async () => new Response(new ReadableStream({ start: (c) => c.error(new Error('cut off')) }))
  expect(await w.get('/')).toBe('/ v1')
})

it('has the files of a new version for a page that is ahead of the running worker', async () => {
  let network = async (path: string) => new Response(path)
  const one = run(workerFor(dir), (path) => network(path))
  await one.fire('install')
  writeFileSync(join(dir, 'assets', 'b-2.js'), 'more')
  // Installed, but waiting for the pages of the first one to close.
  await run(workerFor(dir), (path) => network(path), one.stores).fire('install')
  network = async () => { throw new TypeError('offline') }
  expect(await one.get('/assets/b-2.js')).toBe('/assets/b-2.js')
  await expect(one.get('/assets/c-3.js')).rejects.toThrow('offline')
})

it.each([
  ['a login page', () => Object.defineProperty(new Response('log in'), 'redirected', { value: true })],
  ['an error', () => new Response('', { status: 502 })],
])('does not take %s for the app', async (_, reply) => {
  const w = run(workerFor(dir), async (path) => (path === '/' ? reply() : new Response(path)))
  await expect(w.fire('install')).rejects.toThrow()
  expect([...w.stores.values()].map((s) => s.size)).toEqual([0])
})
