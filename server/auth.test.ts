import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { Oidc } from './auth.ts'
import { Store } from './store.ts'

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

let servers: Server[] = []
let base = ''
let issuer = ''
/** What the login server puts in the token, and signs it with. */
let claims: Record<string, unknown>
let signer = privateKey
let challenge = ''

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
      const ok = createHash('sha256').update(verifier).digest('base64url') === challenge && req.headers.authorization === `Basic ${btoa('trainer:s3cret')}`
      if (!ok) return res.writeHead(400).end()
      const data = `${b64({ alg: 'ES256', kid: 'k' })}.${b64(claims)}`
      reply({ id_token: `${data}.${sign('sha256', Buffer.from(data), { key: signer, dsaEncoding: 'ieee-p1363' }).toString('base64url')}` })
    }),
  )
  const store = new Store(':memory:')
  const server = createServer()
  base = await listen(server)
  const auth = new Oidc({ issuer, clientId: 'trainer', clientSecret: 's3cret', publicUrl: base }, store)
  server.on('request', createApp({ store, staticDir: '/nonexistent', ankiUrl: 'http://127.0.0.1:9', ai: null, auth, apiToken: 'tok', publicUrl: base }).listeners('request')[0] as never)
})
afterEach(() => {
  for (const s of servers) s.close()
  servers = []
})

const get = (path: string, headers = {}) => fetch(base + path, { redirect: 'manual', headers })
const cookieOf = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`trainer-${name}=`))!.split(';')[0]

/** Goes through a login; returns the callback's response. */
async function logIn(change: Record<string, unknown> = {}, state?: string) {
  const first = await get('/auth/login')
  const to = new URL(first.headers.get('location')!)
  challenge = to.searchParams.get('code_challenge')!
  expect(to.searchParams.get('redirect_uri')).toBe(`${base}/auth/callback`)
  claims = { iss: issuer, aud: 'trainer', sub: 'u1', name: 'Thunder', nonce: to.searchParams.get('nonce'), exp: Date.now() / 1000 + 300, ...change }
  return get(`/auth/callback?code=c&state=${state ?? to.searchParams.get('state')}`, { cookie: cookieOf(first, 'login') })
}

it('keeps everything but the config behind the login', async () => {
  expect(await (await get('/api/config')).json()).toMatchObject({ login: { user: null } })
  for (const path of ['/api/profile', '/api/ai/failed-sentences', '/api/review', '/api/review/media?name=a.mp3', '/api/anki/audio?note=1&name=a.mp3']) expect((await get(path)).status, path).toBe(401)
  expect((await fetch(`${base}/api/anki`, { method: 'POST', body: '{}' })).status).toBe(401)
})

it('logs in, and out again', async () => {
  const cookie = cookieOf(await logIn(), 'session')
  expect(await (await get('/api/config', { cookie })).json()).toMatchObject({ login: { user: 'Thunder' } })
  expect((await get('/api/profile', { cookie })).status).toBe(200)
  await fetch(`${base}/auth/logout`, { method: 'POST', headers: { cookie } })
  expect((await get('/api/profile', { cookie })).status).toBe(401)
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
  expect(() => new Oidc({ issuer, clientId: 'a', clientSecret: 'b', publicUrl: 'http://trainer.home' }, new Store(':memory:'))).toThrow('https')
  expect(() => new Oidc({ issuer: 'http://idm.home/x', clientId: 'a', clientSecret: 'b', publicUrl: 'https://trainer.home' }, new Store(':memory:'))).toThrow('https')
})
