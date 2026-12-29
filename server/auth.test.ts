import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { Oidc } from './auth.ts'
import type { Account, Member } from './accounts.ts'
import { Learner } from './learners.ts'
import { Store } from './store.ts'
import type { Tutor } from './tutor.ts'
import type { ServerConfig } from './types.ts'

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

let servers: Server[] = []
let base = ''
let issuer = ''
/** The same server by its other name. */
const elsewhere = () => base.replace('localhost', '127.0.0.1')
/** What the login server puts in the token, and signs it with. */
let claims: Record<string, unknown>
let signer = privateKey
let challenge = ''
/** The address the last code was exchanged for. */
let exchanged: string | null = null
let accounts: Accounts

const listen = async (s: Server) => {
  servers.push(s)
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return `http://localhost:${(s.address() as AddressInfo).port}`
}

beforeEach(async () => {
  signer = privateKey
  claims = {}
  issuer = await listen(
    createServer(async (req, res) => {
      const reply = (o: unknown) => res.end(JSON.stringify(o))
      if (req.url === '/.well-known/openid-configuration')
        return reply({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` })
      if (req.url === '/jwks') return reply({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] })
      let body = ''
      for await (const c of req) body += c
      const verifier = new URLSearchParams(body).get('code_verifier') ?? ''
      exchanged = new URLSearchParams(body).get('redirect_uri')
      const ok = createHash('sha256').update(verifier).digest('base64url') === challenge && req.headers.authorization === `Basic ${btoa('trainer:s3cret')}`
      if (!ok) return res.writeHead(400).end()
      const data = `${b64({ alg: 'ES256', kid: 'k' })}.${b64(claims)}`
      reply({ id_token: `${data}.${sign('sha256', Buffer.from(data), { key: signer, dsaEncoding: 'ieee-p1363' }).toString('base64url')}` })
    }),
  )
  accounts = new Accounts(':memory:', 'thunder@idm')
  const open = new Map<string, Learner>()
  const learners = {
    of: ({ id }: Account) => open.get(id) ?? open.set(id, new Learner(new Store(':memory:'), { call: async () => [] as never, file: async () => null })).get(id)!,
  }
  const server = createServer()
  base = await listen(server)
  const auth = new Oidc({ issuer, clientId: 'trainer', clientSecret: 's3cret', publicUrls: [base, elsewhere()] }, accounts)
  server.on('request', createApp({ accounts, learners, staticDir: '/nonexistent', ai: { baseUrl: 'http://127.0.0.1:9', model: 'm' }, tutor: {} as Tutor, auth, apiToken: 'tok', publicUrls: [base, elsewhere()] }).listeners('request')[0] as never)
})
afterEach(() => {
  vi.useRealTimers()
  for (const s of servers) s.close()
  servers = []
})

const get = (path: string, headers = {}) => fetch(base + path, { redirect: 'manual', headers })
const cookieOf = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`trainer-${name}=`))!.split(';')[0]

/** Starts a login that the login server will confirm. */
async function begin(change: Record<string, unknown> = {}) {
  const first = await get('/auth/login')
  const to = new URL(first.headers.get('location')!)
  challenge = to.searchParams.get('code_challenge')!
  expect(to.searchParams.get('redirect_uri')).toBe(`${base}/auth/callback`)
  claims = { iss: issuer, aud: 'trainer', sub: 'u1', name: 'Thunder', preferred_username: 'thunder@idm', nonce: to.searchParams.get('nonce'), exp: Date.now() / 1000 + 300, ...change }
  return { cookie: cookieOf(first, 'login'), state: to.searchParams.get('state')! }
}

/** Goes through a login; returns the callback's response. */
async function logIn(change: Record<string, unknown> = {}, forged?: string) {
  const { cookie, state } = await begin(change)
  return get(`/auth/callback?code=c&state=${forged ?? state}`, { cookie })
}

it('keeps everything but the config behind the login', async () => {
  expect(await (await get('/api/config')).json()).toEqual({ app: 'japanese-trainer', ai: null, tutor: false, voice: false, reviewDeck: null, login: { user: null, account: null, tier: null } })
  for (const path of ['/api/profile', '/api/ai/failed-sentences', '/api/review', '/api/cards', '/api/review/media?name=a.mp3', '/api/anki/audio?note=1&name=a.mp3']) expect((await get(path)).status, path).toBe(401)
  expect((await fetch(`${base}/api/anki`, { method: 'POST', body: '{}' })).status).toBe(401)
})

it('logs in, and out again', async () => {
  const cookie = cookieOf(await logIn(), 'session')
  expect(await (await get('/api/config', { cookie })).json()).toMatchObject({ login: { user: 'Thunder' } })
  expect((await get('/api/profile', { cookie })).status).toBe(200)
  await fetch(`${base}/auth/logout`, { method: 'POST', headers: { cookie } })
  expect((await get('/api/profile', { cookie })).status).toBe(401)
})

it('logs out everywhere, but nobody else', async () => {
  const [phone, desktop] = [cookieOf(await logIn(), 'session'), cookieOf(await logIn(), 'session')]
  const theirs = cookieOf(await logIn(FRIEND), 'session')
  await fetch(`${base}/auth/logout?everywhere`, { method: 'POST', headers: { cookie: phone } })
  for (const [cookie, status] of [[phone, 401], [desktop, 401], [theirs, 200]] as const) expect((await get('/api/profile', { cookie })).status).toBe(status)
})

it('finishes a login however many others were started since', async () => {
  const { cookie, state } = await begin()
  for (let i = 0; i < 300; i++) await get('/auth/login')
  expect((await get(`/auth/callback?code=c&state=${state}`, { cookie })).headers.get('location')).toBe('/')
})

it('can be used at each of its addresses', async () => {
  for (const at of [base, elsewhere()]) {
    const first = await fetch(`${at}/auth/login`, { redirect: 'manual' })
    const to = new URL(first.headers.get('location')!)
    expect(to.searchParams.get('redirect_uri')).toBe(`${at}/auth/callback`)
    challenge = to.searchParams.get('code_challenge')!
    claims = { iss: issuer, aud: 'trainer', sub: 'u1', name: 'Thunder', preferred_username: 'thunder@idm', nonce: to.searchParams.get('nonce'), exp: Date.now() / 1000 + 300 }
    const back = await fetch(`${at}/auth/callback?code=c&state=${to.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: cookieOf(first, 'login') } })
    expect(exchanged).toBe(`${at}/auth/callback`)
    const cookie = cookieOf(back, 'session')
    const note = (origin: string) => fetch(`${at}/api/notes`, { method: 'POST', headers: { cookie, origin }, body: JSON.stringify({ text: 'a' }) })
    expect((await note(at)).status).toBe(200)
    expect((await note('http://evil.example')).status).toBe(403)
  }
  expect(accounts.all()).toHaveLength(1)
})

it('never sends anybody to an address that is not its own', async () => {
  const location = await new Promise<string>((done) => request(`${base}/auth/login`, { headers: { host: 'evil.example' } }, (res) => done(res.headers.location!)).end())
  expect(new URL(location).searchParams.get('redirect_uri')).toBe(`${base}/auth/callback`)
})

it('takes only login cookies it made, and not for long', async () => {
  const { cookie, state } = await begin()
  const at = cookie.indexOf('=') + 1
  const changed = cookie.slice(0, at) + (cookie[at] === 'A' ? 'B' : 'A') + cookie.slice(at + 1)
  for (const c of [changed, cookie.slice(0, at + 20), 'trainer-login=', ''])
    expect((await get(`/auth/callback?code=c&state=${state}`, { cookie: c })).headers.get('location'), c).toContain('login-error')
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 })
  expect((await get(`/auth/callback?code=c&state=${state}`, { cookie })).headers.get('location')).toContain('login-error')
})

it.each([
  ['for another app', { aud: 'other' }],
  ['from another server', { iss: 'https://evil.example' }],
  ['that expired', { exp: 1 }],
  ['from an earlier login', { nonce: 'old' }],
])('refuses a token %s', async (_, change) => {
  const res = await logIn(change)
  expect(res.headers.get('location')).toContain('login-error')
  expect(res.headers.getSetCookie()).toEqual([])
})

it('refuses a token signed by someone else, and a login started elsewhere', async () => {
  expect((await logIn({}, 'forged')).headers.get('location')).toContain('login-error')
  signer = other
  expect((await logIn()).headers.get('location')).toContain('login-error')
})

it('lets the API token read the profile and nothing more', async () => {
  const headers = { authorization: 'Bearer tok' }
  expect((await get('/api/profile', headers)).status).toBe(200)
  for (const path of ['/api/review', '/api/ai/failed-sentences', '/api/anki/audio?note=1&name=a.mp3']) expect((await get(path, headers)).status, path).toBe(401)
  expect((await get('/api/profile', { authorization: 'Bearer nope' })).status).toBe(401)
})

it('insists on https for the public address', () => {
  expect(() => new Oidc({ issuer, clientId: 'a', clientSecret: 'b', publicUrls: ['https://trainer.example', 'http://trainer.home'] }, new Accounts(':memory:'))).toThrow('https')
  expect(() => new Oidc({ issuer: 'http://idm.home/x', clientId: 'a', clientSecret: 'b', publicUrls: ['https://trainer.home'] }, new Accounts(':memory:'))).toThrow('https')
})

const FRIEND = { sub: 'u2', name: 'Friend', preferred_username: 'friend@idm' }
const post = (path: string, cookie: string, body: unknown = {}) => fetch(base + path, { method: 'POST', headers: { cookie }, body: JSON.stringify(body) })
const config = async (cookie: string) => (await (await get('/api/config', { cookie })).json()) as ServerConfig

it('gives everyone an account of their own', async () => {
  const mine = cookieOf(await logIn(), 'session')
  const theirs = cookieOf(await logIn(FRIEND), 'session')
  await post('/api/notes', mine, { author: 'me', text: 'private' })
  await post('/api/notes', theirs, { author: 'friend', text: 'theirs' })
  expect(await (await get('/api/profile', { cookie: theirs })).text()).not.toContain('private')
  expect(await (await get('/api/profile', { cookie: mine })).text()).not.toContain('theirs')
  // The token is for the owner's agents.
  expect(await (await get('/api/profile', { authorization: 'Bearer tok' })).text()).toContain('private')
  // The same person again, by another name.
  const again = cookieOf(await logIn({ ...FRIEND, name: 'New name', preferred_username: 'new@idm' }), 'session')
  expect(await config(again)).toMatchObject({ login: { user: 'New name', account: (await config(theirs)).login!.account } })
  expect(accounts.all()).toHaveLength(2)
})

it('keeps the AI and the tutor for the owner', async () => {
  const mine = cookieOf(await logIn(), 'session')
  const theirs = cookieOf(await logIn(FRIEND), 'session')
  expect(await config(mine)).toMatchObject({ ai: 'm', tutor: true })
  expect(await config(theirs)).toMatchObject({ ai: null, tutor: false, login: { tier: 'member' } })
  const sentence = { ja: 'a', en: 'b', wordIds: [] }
  const words = [{ id: 'a', text: 'a', reading: 'a', meaning: 'a' }]
  const bodies: Record<string, object> = {
    '/api/ai/models': { story: 'x' }, '/api/ai/instructions': { story: 'x' }, '/api/ai/conversation/fresh': {}, '/api/ai/sentences': { words },
    '/api/ai/duel': { words: [...words, ...words] }, '/api/ai/check': { sentence, words, direction: 'ja-en', answer: 'c' }, '/api/story': { words },
  }
  for (const [path, body] of Object.entries(bodies)) expect((await post(path, theirs, body)).status, path).toBe(403)
  for (const path of ['/api/ai/models', '/api/ai/conversation', '/api/story/chat?day=2026-01-01']) expect((await get(path, { cookie: theirs })).status, path).toBe(403)
  expect((await get('/api/story', { cookie: theirs })).status).toBe(200)
  // Marking your own answers takes no AI.
  const marked = { sentence, words, direction: 'ja-en', answer: 'c' }
  expect((await post('/api/sentences/answer', theirs, { ...marked, verdict: 'wrong' })).status).toBe(200)
  expect((await post('/api/sentences/answer', theirs, marked)).status).toBe(400)
  const redo = async (cookie: string) => ((await (await get('/api/ai/failed-sentences', { cookie })).json()) as { sentences: unknown[] }).sentences
  expect([(await redo(theirs)).length, (await redo(mine)).length]).toEqual([1, 0])
})

it("takes the owner's name once, and never from somebody else afterwards", () => {
  const as = (subject: string, username: string) => accounts.login({ issuer: 'i', subject, username, name: username })
  // Logged in before OWNER was right.
  accounts = new Accounts(':memory:', 'thunder@idm')
  const early = as('u1', 'other@idm')
  expect(early.tier).toBe('member')
  expect(as('u1', 'thunder@idm')).toMatchObject({ id: 'owner', tier: 'owner' })
  // Renamed at the login server, and somebody else took the name.
  expect(as('u1', 'renamed@idm').tier).toBe('owner')
  expect(as('u2', 'thunder@idm').tier).toBe('member')
  // The same subject at another login server is somebody else.
  expect(accounts.login({ issuer: 'j', subject: 'u1', name: 'x' }).tier).toBe('member')
})

it('ends a login after a while', async () => {
  const cookie = cookieOf(await logIn(), 'session')
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 400 * 24 * 3600_000 })
  expect((await get('/api/profile', { cookie })).status).toBe(401)
})

it('takes no answers that somebody else left in this browser', async () => {
  const cookie = cookieOf(await logIn(), 'session')
  const account = ((await (await get('/api/config', { cookie })).json()) as ServerConfig).login!.account
  const send = async (account: string | null) => (await fetch(`${base}/api/sync`, { method: 'POST', headers: { cookie }, body: JSON.stringify({ rows: {}, events: [], account }) })).status
  expect([await send(account), await send('somebody')]).toEqual([200, 409])
})

it('speaks for nobody without a login', async () => {
  expect((await fetch(`${base}/api/voice/speak`, { method: 'POST', body: '{}' })).status).toBe(401)
})

it("doesn't let another site log you out", async () => {
  const cookie = cookieOf(await logIn(), 'session')
  expect((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { cookie, origin: 'http://evil.example' } })).status).toBe(403)
  expect((await get('/api/profile', { cookie })).status).toBe(200)
})

it('keeps agents out when there is a login but no token for them', async () => {
  const at = await listen(createApp({ accounts, learners: { of: () => { throw new Error('nobody') } }, staticDir: '/nonexistent', ai: null, auth: { account: () => null } as never }))
  expect((await fetch(`${at}/mcp`, { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' })).status).toBe(401)
})

it('sets cookies that scripts and other hosts have nothing of', async () => {
  const cookies = async (publicUrls: string[]) => {
    const auth = new Oidc({ issuer, clientId: 'trainer', clientSecret: 's3cret', publicUrls }, accounts)
    const at = await listen(createServer((req, res) => void auth.login(req, res)))
    return (await fetch(at, { redirect: 'manual' })).headers.getSetCookie()
  }
  expect(await cookies(['https://trainer.example'])).toEqual([expect.stringMatching(/^__Host-trainer-login=.+; Path=\/; HttpOnly; SameSite=Lax; .*; Secure$/)])
  expect((await logIn()).headers.getSetCookie()[0]).toMatch(/^trainer-session=.+; HttpOnly; SameSite=Lax/)
})

describe('logging members out', () => {
  const FAMILY = { sub: 'u3', name: 'Family', preferred_username: 'family@idm' }
  const members = async (cookie: string) => ((await (await get('/api/members', { cookie })).json()) as { members: Member[] }).members
  const status = async (cookie: string) => (await get('/api/profile', { cookie })).status
  const everybody = async () => {
    const cookies = []
    for (const who of [{}, FRIEND, FRIEND, FAMILY]) cookies.push(cookieOf(await logIn(who), 'session'))
    const [mine, phone, desktop, family] = cookies
    return { mine, phone, desktop, family, friend: (await config(phone)).login!.account! }
  }

  it("ends all logins of one, and nobody else's", async () => {
    const { mine, phone, desktop, family, friend } = await everybody()
    await post('/api/notes', phone, { author: 'friend', text: 'theirs' })
    expect(await members(mine)).toMatchObject([{ id: friend, name: 'Friend', logins: 2 }, { name: 'Family', logins: 1 }])
    const res = await post('/api/members/logout', mine, { id: friend })
    expect([res.status, await res.json()]).toMatchObject([200, { members: [{ name: 'Friend', logins: 0 }, { name: 'Family', logins: 1 }] }])
    expect(await Promise.all([phone, desktop, family, mine].map(status))).toEqual([401, 401, 200, 200])
    // Still allowed at the login server, so they can come back, to what they had.
    const again = cookieOf(await logIn(FRIEND), 'session')
    expect(await (await get('/api/profile', { cookie: again })).text()).toContain('theirs')
  })

  it('is only for the owner, logged in and on this site', async () => {
    const { mine, phone, family, friend } = await everybody()
    const body = JSON.stringify({ id: friend })
    const out = async (headers: Record<string, string>) => (await fetch(`${base}/api/members/logout`, { method: 'POST', headers, body })).status
    expect((await get('/api/members', { cookie: family })).status).toBe(403)
    expect((await get('/api/members', { authorization: 'Bearer tok' })).status).toBe(401)
    expect((await get('/api/members')).status).toBe(401)
    expect((await get('/api/members', { cookie: mine, origin: 'http://evil.example' })).status).toBe(403)
    // Not even their own.
    expect(await Promise.all([out({ cookie: family }), out({ cookie: phone }), out({ authorization: 'Bearer tok' }), out({}), out({ cookie: mine, origin: 'http://evil.example' })])).toEqual([403, 403, 401, 401, 403])
    expect((await get('/api/members/logout', { cookie: mine })).status).toBe(404)
    expect(await status(phone)).toBe(200)
  })

  it('takes only members', async () => {
    const { mine } = await everybody()
    for (const id of ['owner', 'nobody', null, ['owner'], undefined]) expect((await post('/api/members/logout', mine, { id })).status).toBe(404)
    expect(await status(mine)).toBe(200)
  })

  it('cuts off what they have open', async () => {
    const { mine, phone, family, friend } = await everybody()
    /** A request that never gets to its end. */
    const start = (cookie: string) => {
      const req = request(`${base}/api/notes`, { method: 'POST', headers: { cookie } })
      const seen = { cut: false }
      req.on('error', () => (seen.cut = true)).write('{')
      return { req, seen }
    }
    const [theirs, others, own] = [phone, family, mine].map(start)
    // Until the server has them.
    await new Promise((r) => setTimeout(r, 100))
    await post('/api/members/logout', mine, { id: friend })
    await vi.waitFor(() => expect(theirs.seen.cut).toBe(true))
    expect([others.seen.cut, own.seen.cut]).toEqual([false, false])
    for (const { req } of [others, own]) {
      const done = new Promise<number>((r) => req.on('response', (res) => r(res.resume().statusCode!)))
      req.end('"text":"a"}')
      expect(await done).toBe(200)
    }
  })

  it('has nothing to do without a login', async () => {
    const at = await listen(createApp({ accounts, learners: { of: () => ({}) as never }, staticDir: '/nonexistent', ai: null }))
    expect((await fetch(`${at}/api/members`)).status).toBe(404)
    expect((await fetch(`${at}/api/members/logout`, { method: 'POST', body: '{}' })).status).toBe(404)
  })
})
