import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Accounts, type Account } from './accounts.ts'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { createApp } from './app.ts'
import { download, fileName, isPublic, readLink, type Options } from './download.ts'
import { Learners } from './learners.ts'
import type { CardDownload } from './types.ts'

let servers: Server[]
let path: string
beforeEach(() => {
  servers = []
  path = join(mkdtempSync(join(tmpdir(), 'trainer-')), 'deck')
})
afterEach(() => {
  for (const s of servers) {
    s.close()
    s.closeAllConnections()
  }
})
async function serve(answer: RequestListener | Server, host = '127.0.0.1'): Promise<string> {
  const s = typeof answer === 'function' ? createServer(answer) : answer
  servers.push(s)
  await new Promise<void>((r) => s.listen(0, host, r))
  return `http://${host}:${(s.address() as AddressInfo).port}`
}
const get = (link: string, over: Partial<Options> = {}) => download(readLink(link), path, { allowed: null, max: 1000, ms: 5000, progress: () => {}, ...over })

it('tells public addresses apart', () => {
  for (const ip of ['1.1.1.1', '203.0.114.1', '140.82.121.4']) expect(isPublic(ip), ip).toBe(true)
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::ffff:10.0.0.1', '2606:4700::1111', 'x'])
    expect(isPublic(ip), ip).toBe(false)
})

it.each([undefined, 3, '', 'deck.apkg', 'file:///etc/passwd', 'ftp://x.org/a.apkg'])("can't be got from %j", (link) => expect(() => readLink(link)).toThrow("isn't a link"))

it.each([
  ['https://x.org/a/Kaishi%201.5k.apkg?t=1', '', 'Kaishi 1.5k.apkg'],
  ['https://x.org/1f', 'attachment; filename="My deck.apkg"', 'My deck.apkg'],
  ['https://x.org/1f', "attachment; filename=x.apkg; filename*=UTF-8''%E7%8A%AC.apkg", '犬.apkg'],
  ['https://x.org/%zz', '', '%zz'],
  ['https://x.org/', '', 'x.org'],
])('knows what %s is called, with %j', (link, disposition, name) => expect(fileName(new URL(link), disposition)).toBe(name))

it('follows redirects, and tells how far it is', async () => {
  const base = await serve((req, res) => {
    if (req.url === '/latest') return void res.writeHead(302, { location: '/file' }).end()
    res.writeHead(200, { 'content-length': 5, 'content-disposition': 'attachment; filename=deck.apkg' }).end('hello')
  })
  const seen: unknown[] = []
  await get(`${base}/latest`, { progress: (p) => seen.push(p) })
  expect(readFileSync(path, 'utf8')).toBe('hello')
  expect(statSync(path).mode & 0o777).toBe(0o600)
  expect([seen[0], seen.at(-1)]).toEqual([{ name: 'deck.apkg', got: 0, total: 5 }, { name: 'deck.apkg', got: 5, total: 5 }])
})

it('never connects to an address that is not allowed, by number, by name or after a redirect', async () => {
  let asked = 0
  const inside = await serve((_, res) => void (asked++, res.end('secret')), '127.0.0.2')
  const { port } = new URL(inside)
  await expect(get(inside, { allowed: isPublic })).rejects.toThrow('public IPv4')
  await expect(get(`http://localhost:${port}/`, { allowed: isPublic })).rejects.toThrow('public IPv4')
  // Node reads this as 127.0.0.2 as well.
  await expect(get(`http://0x7f000002:${port}/`, { allowed: isPublic })).rejects.toThrow('public IPv4')
  const outside = await serve((_, res) => void res.writeHead(302, { location: inside }).end())
  await expect(get(outside, { allowed: (ip) => ip === '127.0.0.1' })).rejects.toThrow('public IPv4')
  expect(asked).toBe(0)
})

it('can use a name whose address is allowed', async () => {
  const base = await serve((_, res) => void res.end('hello'))
  await get(base.replace('127.0.0.1', 'localhost'), { allowed: (ip) => ip === '127.0.0.1' })
  expect(readFileSync(path, 'utf8')).toBe('hello')
})

it('says what is wrong with a link', async () => {
  const base = await serve((req, res) => {
    if (req.url === '/page') res.setHeader('content-type', 'text/html; charset=utf-8').end('<p>Download')
    else if (req.url === '/loop') res.writeHead(302, { location: '/loop' }).end()
    else if (req.url === '/file') res.writeHead(302, { location: 'file:///etc/passwd' }).end()
    else if (req.url === '/large') res.setHeader('content-length', 1001).end('x'.repeat(1001))
    else if (req.url === '/endless') res.write('x'.repeat(1001))
    else if (req.url === '/broken') res.writeHead(200, { 'content-length': 500 }).write('x', () => res.destroy())
    else if (req.url === '/silent') res.writeHead(200).write('x')
    else if (req.url === '/all.colpkg') res.end('x')
    else res.writeHead(404).end()
  })
  await expect(get(`${base}/page`)).rejects.toThrow('web page')
  await expect(get(`${base}/loop`)).rejects.toThrow('leads nowhere')
  await expect(get(`${base}/file`)).rejects.toThrow("isn't a link")
  await expect(get(`${base}/large`)).rejects.toThrow('too large')
  await expect(get(`${base}/endless`)).rejects.toThrow('too large')
  await expect(get(`${base}/broken`)).rejects.toThrow('broke off')
  await expect(get(`${base}/silent`, { ms: 200 })).rejects.toThrow('too long')
  await expect(get(`${base}/all.colpkg`)).rejects.toThrow('whole collection')
  await expect(get(`${base}/gone`)).rejects.toThrow('answered 404')
  await expect(get('http://127.0.0.1:1/x')).rejects.toThrow("can't be reached")
})

it('goes on by itself, for one account at a time, and leaves nothing behind', async () => {
  const asked: { action: string; params?: Record<string, unknown> }[] = []
  let broken = false
  const call = (async (action: string, params?: Record<string, unknown>) => {
    asked.push({ action, params })
    if (action === 'importPackage' && broken) throw new AnkiCallError('invalid Zip archive')
    return action === 'decks' ? [] : { found: 2, added: 2, updated: 0 }
  }) as AnkiCall
  const dir = mkdtempSync(join(tmpdir(), 'trainer-'))
  const cards = { folder: (id: string) => join(dir, id), of: () => ({ call, file: async () => null }) }
  const accounts = new Accounts(':memory:')
  const friend = accounts.login({ issuer: 'i', subject: 's', name: 'Friend' })
  let who: Account = accounts.owner()
  const base = await serve(createApp({ accounts, learners: new Learners(dir, cards as never), cards, staticDir: '', ai: null, auth: { account: () => who } as never }))
  let finish = () => {}
  const other = await serve((_, res) => {
    res.writeHead(200, { 'content-length': 10 }).write('hello')
    finish = () => void res.end('world')
  })
  const start = async (link: unknown) => {
    const res = await fetch(`${base}/api/cards/download`, { method: 'POST', body: JSON.stringify({ link, schedule: true }) })
    return { status: res.status, ...((await res.json()) as { download?: CardDownload; error?: string }) }
  }
  const state = async () => ((await (await fetch(`${base}/api/cards/download`)).json()) as { download: CardDownload | null }).download
  const over = () => vi.waitFor(async () => expect((await state())?.ended).toBeGreaterThan(0))

  expect(await state()).toBeNull()
  expect(await start('nonsense')).toMatchObject({ status: 400, error: expect.stringContaining("isn't a link") })
  expect(await start(`${other}/deck.apkg`)).toMatchObject({ status: 200, download: { ended: 0 } })
  await vi.waitFor(async () => expect(await state()).toMatchObject({ name: 'deck.apkg', got: 5, total: 10, ended: 0, adding: false }))
  expect((await start(`${other}/deck.apkg`)).status).toBe(409)
  expect((await fetch(`${base}/api/cards/import`, { method: 'POST', body: 'x' })).status).toBe(409)

  // Somebody else sees nothing of it, and can't have the server look around in its network.
  who = friend
  expect(await state()).toBeNull()
  await start(`${other}/deck.apkg`)
  await over()
  expect(await state()).toMatchObject({ error: expect.stringContaining('public IPv4'), done: null })
  who = accounts.owner()

  finish()
  await over()
  expect(await state()).toMatchObject({ got: 10, error: '', done: { added: 2 } })
  expect(asked.filter((a) => a.action.startsWith('import'))).toEqual([{ action: 'importPackage', params: { path: expect.stringContaining('upload-'), schedule: true } }])
  expect(readdirSync(join(dir, who.id))).toEqual([])

  broken = true
  expect((await start(`${other}/deck.apkg`)).status).toBe(200)
  await vi.waitFor(async () => expect((await state())?.got).toBe(5))
  finish()
  await over()
  expect(await state()).toMatchObject({ error: "That isn't a file exported from Anki", done: null })
  expect(readdirSync(join(dir, who.id))).toEqual([])
})
