import { BlockList, isIP } from 'node:net'
import { AnkiCallError } from './anki.ts'
import type { Cards } from './cards.ts'
import type { Store } from './store.ts'
import type { SyncState } from './types.ts'

const SETTING = 'anki-sync'
/** Looking at the Garden often shouldn't ask the sync server every time. Also how long a server that didn't answer is left alone. */
const FRESH_MS = 60_000
/** In case the phone is put away without finishing the reviews. */
const IDLE_MS = 5 * 60_000

interface Kept {
  url: string
  username: string
  /** Good for syncing only, unlike the password, which isn't kept. */
  key: string
  /** When it last worked. */
  last: number
}

const PRIVATE = new BlockList()
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]] as const) PRIVATE.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) PRIVATE.addSubnet(net, bits, 'ipv6')

/** Whether a host can only be inside a network, where there may be no https. */
function isLocal(host: string): boolean {
  const ip = host.replace(/^\[|\]$/g, '')
  if (isIP(ip)) return PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')
  return /^([^.]+|.*\.(localhost|local|lan|internal|home\.arpa))$/i.test(host)
}

/** What somebody may have meant by an address, to be tried in this order. Without https:// in front, a password only goes over plain http inside a network. */
export function syncServers(typed: string): string[] {
  const address = typed.trim().replace(/\/*$/, '/')
  const whole = /^[a-z][a-z0-9+.-]*:\/\/./i.test(address)
  const wrong = new AnkiCallError("That isn't the address of a sync server. It looks like https://sync.example.com")
  if (!whole && (/^[a-z]+:\/*$/i.test(address) || !URL.canParse(`https://${address}`))) throw wrong
  if (whole && !URL.canParse(address)) throw wrong
  const urls = whole ? [new URL(address)] : [new URL(`https://${address}`), ...(isLocal(new URL(`https://${address}`).hostname) ? [new URL(`http://${address}`)] : [])]
  if (urls.some((u) => !/^https?:$/.test(u.protocol) || !u.hostname || u.username || u.search || u.hash)) throw wrong
  if (/(^|\.)ankiweb\.net$/i.test(urls[0].hostname)) throw new AnkiCallError("AnkiWeb allows only Anki's own apps. This needs a sync server of your own, such as anki-sync-server.")
  return urls.map((u) => u.href)
}

/** Keeps one account's cards the same as on a sync server for Anki, so they can be reviewed in Anki's apps as well. */
export class CardSync {
  /** Suggested by the server's settings, and fine for everybody even inside its network. */
  #standard: string | null
  /** Whether they may name any other server inside the network. */
  #trusted: boolean
  #cards: Cards
  #store: Store
  #synced: (replaced: boolean) => Promise<void>
  #running: Promise<void> | null = null
  #media: Promise<void> | null = null
  /** Whose recordings those are, and whose are next, after connecting to another server meanwhile. */
  #mediaOf: Kept | null = null
  #mediaNext: Kept | null = null
  #tried = 0
  #error = ''
  #mediaError = ''
  #choose = false
  #held = false
  #timer: NodeJS.Timeout | undefined

  /** `synced`: called when something may have come from elsewhere, and answers can't be undone any more. `replaced`: these are other cards now. */
  constructor({ standard, trusted }: { standard: string | null; trusted: boolean }, cards: Cards, store: Store, synced: (replaced: boolean) => Promise<void>) {
    this.#standard = standard
    this.#trusted = trusted
    this.#cards = cards
    this.#store = store
    this.#synced = synced
  }

  get #kept(): Kept | null {
    return this.#store.setting<Kept>(SETTING)
  }

  state(): SyncState {
    const kept = this.#kept
    return { server: kept?.url ?? this.#standard ?? '', username: kept?.username ?? null, last: kept?.last ?? 0, error: this.#error || this.#mediaError, choose: this.#choose, media: !!this.#media }
  }

  /** What to tell somebody who only wants to review, or null when all is well. */
  problem(): string | null {
    if (!this.#kept) return null
    if (this.#choose) return "Your cards here and on the sync server don't match, so one has to replace the other. Choose under Settings, Cards."
    return this.#error ? `Your cards couldn't be synced: ${this.#error}` : null
  }

  /** Whether recordings are on their way, which is no time to change what there is. */
  get busy(): boolean {
    return !!this.#running || !!this.#media
  }

  /** Leaves everything alone until the returned function is called, for an import. Only when not `busy`. */
  hold(): () => void {
    this.#held = true
    return () => {
      this.#held = false
      this.later()
    }
  }

  async connect(address: string, username: string, password: string): Promise<void> {
    // The same one can be used by another name of it, but then it's looked at like any other.
    const servers = syncServers(address)
    for (const [i, url] of servers.entries()) {
      try {
        const { key } = await this.#cards.call<{ key: string }>('syncLogin', { url, username, password, private: this.#mayBePrivate(url) })
        this.#store.setSetting(SETTING, { url, username, key, last: 0 } satisfies Kept)
        break
      } catch (e) {
        if (!(e instanceof AnkiCallError)) throw e
        if (i < servers.length - 1 && UNREACHABLE.test(e.message)) continue
        throw new AnkiCallError(WRONG_LOGIN.test(e.message) ? "The sync server doesn't know that username and password." : readable(e))
      }
    }
    this.#error = this.#mediaError = ''
    this.#choose = false
    await this.run()
  }

  #mayBePrivate(url: string): boolean {
    return this.#trusted || url === this.#standard
  }

  /** Both copies stay as they are. */
  disconnect(): void {
    clearTimeout(this.#timer)
    this.#store.setSetting(SETTING, null)
    this.#error = this.#mediaError = ''
    this.#choose = false
  }

  /** Never fails: the cards here can be used without. `replace` is the copy that has to give way when they don't match. */
  run({ replace, fresh = 0 }: { replace?: 'here' | 'there'; fresh?: number } = {}): Promise<void> {
    if (!this.#kept || this.#held) return Promise.resolve()
    if (this.#running) return replace ? this.#running.then(() => this.run({ replace })) : this.#running
    if (Date.now() - this.#tried < fresh) return Promise.resolve()
    clearTimeout(this.#timer)
    return (this.#running = this.#sync(replace).finally(() => {
      this.#running = null
      this.#tried = Date.now()
    }))
  }

  /** For when somebody comes by: not each time, and not when they're in the middle of something. */
  look(): Promise<void> {
    return this.run({ fresh: FRESH_MS })
  }

  /** Something changed here; syncs once nothing did for a while. */
  later(): void {
    if (!this.#kept) return
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.run(), IDLE_MS)
    this.#timer.unref()
  }

  async #sync(replace?: 'here' | 'there'): Promise<void> {
    const kept = this.#kept!
    const server = { url: kept.url, key: kept.key, private: this.#mayBePrivate(kept.url) }
    try {
      const { choose, replaced } = await this.#cards.call<{ choose: boolean; replaced: boolean }>('sync', { ...server, replace })
      this.#choose = choose
      this.#error = ''
      await this.#synced(replaced)
      if (choose) return
    } catch (e) {
      if (!(e instanceof AnkiCallError)) throw e
      this.#error = readable(e)
      return
    }
    // They may have disconnected meanwhile, or connected to another server, where the same login can have the same key.
    if (samePlace(this.#kept, kept) && this.#kept?.key === kept.key) this.#store.setSetting(SETTING, { ...kept, last: Date.now() } satisfies Kept)
    this.#syncMedia(kept)
  }

  /** Recordings can take long the first time, and nobody has to wait for them. */
  #syncMedia(kept: Kept): void {
    if (!samePlace(this.#kept, kept)) return
    if (this.#media) {
      if (!samePlace(this.#mediaOf, kept)) this.#mediaNext = kept
      return
    }
    this.#mediaError = ''
    this.#mediaOf = kept
    this.#media = this.#cards
      .call('syncMedia', { url: kept.url, username: kept.username, key: kept.key, private: this.#mayBePrivate(kept.url) })
      .then(
        () => {},
        (e) => {
          // Nobody needs to hear of a server they left.
          if (samePlace(this.#kept, kept)) this.#mediaError = `The recordings and pictures couldn't be synced: ${e instanceof AnkiCallError ? readable(e) : 'something went wrong'}`
        },
      )
      .finally(() => {
        this.#media = this.#mediaOf = null
        const next = this.#mediaNext
        this.#mediaNext = null
        if (next) this.#syncMedia(next)
      })
  }
}

const samePlace = (a: Kept | null, b: Kept | null) => a?.url === b?.url && a?.username === b?.username

const UNREACHABLE = /network error|timed out|offline/i
const WRONG_LOGIN = /password was incorrect/i

/** Anki's own messages, without the parts for people in front of Anki. */
function readable(e: AnkiCallError): string {
  if (WRONG_LOGIN.test(e.message)) return "The sync server didn't accept the login. Connect again with your password."
  if (UNREACHABLE.test(e.message)) return "The sync server can't be reached."
  return e.message.split('\n')[0]
}
