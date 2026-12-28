import { createCipheriv, createDecipheriv, createHash, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKey } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Account, Accounts } from './accounts.ts'

export interface OidcOptions {
  /** For Kanidm: https://idm.example.com/oauth2/openid/<client id> */
  issuer: string
  clientId: string
  clientSecret: string
  /** Addresses people open the trainer at. A login ends at the one it started at. */
  publicUrls: string[]
}

interface Discovery {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
}
interface Pending {
  state: string
  nonce: string
  verifier: string
  /** Where the login server sends them back to. */
  callback: string
  expires: number
}

/** Shown to the person logging in. */
export class LoginError extends Error {}

const SESSION_MS = 14 * 24 * 60 * 60_000
const LOGIN_MS = 10 * 60_000
/** Allowed difference between our clock and the login server's. */
const SKEW_S = 60

/** The client secret and the keys we trust travel over these. */
function requireHttps(address: string, what: string): void {
  const url = new URL(address)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error(`${what} must use https`)
}

const random = () => randomBytes(32).toString('base64url')
const sha256 = (s: string) => createHash('sha256').update(s).digest()
export const sameSecret = (a: string, b: string) => timingSafeEqual(sha256(a), sha256(b))

/** Login with an OpenID Connect server: authorization code flow with PKCE. Who may log in is up to that server. */
export class Oidc {
  #opts: OidcOptions
  #accounts: Accounts
  #secure: boolean
  /** Seals logins under way. Those are kept by the browsers, so nobody can push out somebody else's by starting many. */
  #key = randomBytes(32)
  #discovery: Promise<Discovery> | null = null

  constructor(opts: OidcOptions, accounts: Accounts) {
    if (!opts.publicUrls.length) throw new Error('Login needs PUBLIC_URL')
    this.#secure = opts.publicUrls.some((url) => new URL(url).protocol === 'https:')
    for (const url of opts.publicUrls) requireHttps(url, 'PUBLIC_URL')
    requireHttps(opts.issuer, 'OIDC_ISSUER')
    this.#opts = { ...opts, issuer: opts.issuer.replace(/\/+$/, '') }
    this.#accounts = accounts
  }

  /** Who is logged in, or null. */
  account(req: IncomingMessage): Account | null {
    const token = this.#cookie(req, 'session')
    return token ? this.#accounts.ofSession(sha256(token).toString('hex')) : null
  }

  async login(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const d = await this.#discover()
    const p: Pending = { state: random(), nonce: random(), verifier: random(), callback: this.#callback(req), expires: Date.now() + LOGIN_MS }
    const to = new URL(d.authorization_endpoint)
    for (const [k, v] of Object.entries({
      response_type: 'code', client_id: this.#opts.clientId, redirect_uri: p.callback, scope: 'openid profile',
      state: p.state, nonce: p.nonce, code_challenge: sha256(p.verifier).toString('base64url'), code_challenge_method: 'S256',
    }))
      to.searchParams.set(k, v)
    this.#redirect(res, to.href, [this.#setCookie('login', this.#seal(p), LOGIN_MS)])
  }

  async callback(req: IncomingMessage, res: ServerResponse, params: URLSearchParams): Promise<void> {
    const p = this.#unseal(this.#cookie(req, 'login') ?? '')
    if (!p || p.expires < Date.now() || !sameSecret(params.get('state') ?? '', p.state)) throw new LoginError('That login expired. Try again.')
    const code = params.get('code')
    if (!code) throw new LoginError(params.get('error') === 'access_denied' ? "Your account isn't allowed to use the trainer." : 'The login was not completed.')

    const d = await this.#discover()
    const basic = [this.#opts.clientId, this.#opts.clientSecret].map(encodeURIComponent).join(':')
    const reply = await getJson<{ id_token?: string }>(d.token_endpoint, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(basic).toString('base64')}` },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: p.callback, code_verifier: p.verifier }),
    })
    const claims = await this.#verify(reply.id_token ?? '', d, p.nonce)
    const token = random()
    const subject = claims.sub as string
    const username = typeof claims.preferred_username === 'string' ? claims.preferred_username : undefined
    const account = this.#accounts.login({ issuer: d.issuer, subject, username, name: String(claims.name ?? username ?? subject) })
    if (account.tier !== 'owner' && !this.#accounts.ownerKnown()) console.log(`login: ${username ?? subject} is not the OWNER that was set, so this is a member's account`)
    this.#accounts.addSession(sha256(token).toString('hex'), account.id, Date.now() + SESSION_MS)
    this.#redirect(res, '/', [this.#setCookie('session', token, SESSION_MS), this.#setCookie('login', '', 0)])
  }

  /** `everywhere`: also ends the account's logins on other devices. */
  logout(req: IncomingMessage, res: ServerResponse, everywhere = false): void {
    const token = this.#cookie(req, 'session')
    const account = everywhere && this.account(req)
    if (account) this.#accounts.dropSessions(account.id)
    else if (token) this.#accounts.dropSession(sha256(token).toString('hex'))
    res.setHeader('set-cookie', this.#setCookie('session', '', 0))
  }

  #seal(p: Pending): string {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv)
    const data = Buffer.concat([cipher.update(JSON.stringify(p)), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')
  }

  /** Null for anything this server didn't seal since it started. */
  #unseal(sealed: string): Pending | null {
    const all = Buffer.from(sealed, 'base64url')
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.#key, all.subarray(0, 12), { authTagLength: 16 }).setAuthTag(all.subarray(12, 28))
      return JSON.parse(Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString())
    } catch {
      return null
    }
  }

  /** At the address they are using, as their cookies are only sent there. Only ever one of ours, whatever the request says. */
  #callback(req: IncomingMessage): string {
    const { publicUrls } = this.#opts
    const at = `http://${req.headers.host}`
    // By name: a proxy may leave out the port.
    const name = URL.canParse(at) ? new URL(at).hostname : ''
    return new URL('/auth/callback', publicUrls.find((url) => new URL(url).hostname === name) ?? publicUrls[0]).href
  }

  #discover(): Promise<Discovery> {
    this.#discovery ??= getJson<Discovery>(`${this.#opts.issuer}/.well-known/openid-configuration`).then((d) => {
      if (d.issuer.replace(/\/+$/, '') !== this.#opts.issuer) throw new LoginError('The login server calls itself something else than configured.')
      for (const url of [d.authorization_endpoint, d.token_endpoint, d.jwks_uri]) requireHttps(url, `The login server's ${url}`)
      return d
    })
    // Try again next time rather than remembering a failure.
    this.#discovery.catch(() => (this.#discovery = null))
    return this.#discovery
  }

  async #verify(token: string, d: Discovery, nonce: string): Promise<Record<string, unknown>> {
    const bad = new LoginError("The login server's reply could not be verified.")
    const [head, body, sig, ...rest] = token.split('.')
    if (!head || !body || !sig || rest.length) throw bad
    let claims: Record<string, unknown>
    let header: { alg?: string; kid?: string }
    try {
      header = JSON.parse(Buffer.from(head, 'base64url').toString())
      claims = JSON.parse(Buffer.from(body, 'base64url').toString())
    } catch {
      throw bad
    }
    const kty = { ES256: 'EC', RS256: 'RSA' }[header.alg ?? '']
    // Fetched on every login, so key changes need no handling.
    const { keys } = await getJson<{ keys: (JsonWebKey & { kid?: string })[] }>(d.jwks_uri)
    const jwk = keys.find((k) => k.kty === kty && (!header.kid || k.kid === header.kid))
    if (!kty || !jwk) throw bad
    const key = createPublicKey({ key: jwk, format: 'jwk' })
    if (!verify('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))) throw bad
    const now = Date.now() / 1000
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (claims.iss !== d.issuer || !aud.includes(this.#opts.clientId) || claims.nonce !== nonce || !(Number(claims.exp) > now - SKEW_S)) throw bad
    if ((aud.length > 1 || claims.azp !== undefined) && claims.azp !== this.#opts.clientId) throw bad
    if (typeof claims.sub !== 'string' || !claims.sub) throw bad
    return claims
  }

  /** __Host- cookies can only be set by this very host, over https. */
  #name(name: string) {
    return `${this.#secure ? '__Host-' : ''}trainer-${name}`
  }

  #setCookie(name: string, value: string, ms: number) {
    // Lax rather than Strict: the login cookie has to come along when the login server sends you back.
    return `${this.#name(name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(ms / 1000)}${this.#secure ? '; Secure' : ''}`
  }

  #cookie(req: IncomingMessage, name: string): string | undefined {
    const start = `${this.#name(name)}=`
    return req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(start))?.slice(start.length)
  }

  #redirect(res: ServerResponse, to: string, cookies: string[]) {
    res.writeHead(303, { location: to, 'set-cookie': cookies, 'cache-control': 'no-store' }).end()
  }
}

async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) })
  } catch (e) {
    console.error(`login: ${url}:`, e)
    throw new LoginError("The trainer can't reach the login server.")
  }
  if (!res.ok) {
    console.error(`login: ${url} answered ${res.status}: ${(await res.text()).slice(0, 300)}`)
    throw new LoginError('The login server refused the request.')
  }
  return (await res.json()) as T
}
