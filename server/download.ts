import { lookup, type LookupAddress } from 'node:dns'
import { createWriteStream } from 'node:fs'
import { request as requestHttp, type IncomingMessage } from 'node:http'
import { request as requestHttps } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** Fetches a deck from a link, so that it doesn't have to go through the connection of whoever wants it. */

/** Something about the link, for whoever gave it. */
export class DownloadError extends Error {}

const HEADERS = { 'user-agent': 'japanese-trainer (+https://github.com/thundertheidiot/japanese-trainer)', 'accept-encoding': 'identity' }
/** Without anything arriving. */
const STALL_MS = 60_000
const MAX_REDIRECTS = 5

const NOT_PUBLIC = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) NOT_PUBLIC.addSubnet(net, bits, 'ipv4')

/** Whether an address certainly isn't in the network this runs in. As in cards/src/sync.rs, that can only be told for IPv4. */
export const isPublic = (ip: string): boolean => isIP(ip) === 4 && !NOT_PUBLIC.check(ip, 'ipv4')

const refused = () => new DownloadError('The link has to lead to a public IPv4 address.')

/** Checks the addresses that are then connected to: looked up twice, a name could mean something else the second time. */
const only = (allowed: (ip: string) => boolean): LookupFunction => (host, options, done) =>
  lookup(host, { ...options, all: true }, (error, found: LookupAddress[]) => {
    if (error) return done(error, '')
    const fine = found.filter((a) => allowed(a.address))
    if (!fine.length) return done(refused(), '')
    if (options.all) done(null, fine)
    else done(null, fine[0].address, fine[0].family)
  })

export function readLink(typed: unknown): URL {
  const link = typeof typed === 'string' && URL.canParse(typed.trim()) ? new URL(typed.trim()) : null
  if (!link || !/^https?:$/.test(link.protocol)) throw new DownloadError("That isn't a link. It starts with https://")
  return link
}

function decoded(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/** What the file is called, by the server that has it or else by its address. */
export function fileName(link: URL, disposition = ''): string {
  const coded = /filename\*\s*=\s*utf-8'[^']*'([^;]+)/i.exec(disposition)?.[1]
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition)
  const name = coded ? decoded(coded.trim()) : (plain?.[1] ?? plain?.[2]?.trim())
  return (name || decoded(link.pathname.split('/').pop()!) || link.hostname).slice(0, 200)
}

function ask(link: URL, allowed: Options['allowed'], signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    // Written as a number, it isn't looked up.
    const host = link.hostname.replace(/^\[|\]$/g, '')
    if (allowed && isIP(host) && !allowed(host)) return reject(refused())
    const request = link.protocol === 'https:' ? requestHttps : requestHttp
    let res: IncomingMessage | undefined
    const req = request(link, { agent: false, headers: HEADERS, signal, timeout: STALL_MS, ...(allowed && { lookup: only(allowed) }) }, (r) => resolve((res = r)))
    req.on('timeout', () => {
      const stalled = new DownloadError('Nothing came from the other server any more.')
      res?.destroy(stalled)
      req.destroy(stalled)
    })
    req.on('error', (e) => reject(e instanceof DownloadError || signal.aborted ? e : new DownloadError(`${link.hostname} can't be reached.`)))
    req.end()
  })
}

export interface Options {
  /** Which addresses may be connected to; null for any. This is inside the network, where not everybody should be let in. */
  allowed: ((ip: string) => boolean) | null
  /** Bytes. */
  max: number
  /** For all of it. */
  ms: number
  /** Called when the file is found, and as it arrives. `total` is null when the server doesn't say. */
  progress: (now: { name: string; got: number; total: number | null }) => void
}

export async function download(from: URL, path: string, { allowed, max, ms, progress }: Options): Promise<void> {
  const signal = AbortSignal.timeout(ms)
  try {
    let link = from
    let res = await ask(link, allowed, signal)
    for (let i = 0; [301, 302, 303, 307, 308].includes(res.statusCode!) && res.headers.location; i++) {
      res.destroy()
      if (i === MAX_REDIRECTS || !URL.canParse(res.headers.location, link.href)) throw new DownloadError('That link leads nowhere.')
      link = readLink(new URL(res.headers.location, link).href)
      res = await ask(link, allowed, signal)
    }
    const refuse = (why: string) => {
      res.destroy()
      throw new DownloadError(why)
    }
    if (res.statusCode !== 200) refuse(`${link.hostname} answered ${res.statusCode}.`)
    if (/^text\/html\b/i.test(res.headers['content-type'] ?? '')) refuse('That link leads to a web page, not to a file. Copy the address of the download itself.')
    const name = fileName(link, res.headers['content-disposition'])
    // It would replace everything, which nobody expects of a link.
    if (/\.colpkg$/i.test(name) || /\.colpkg$/i.test(from.pathname)) refuse('That is a whole collection (.colpkg). Only decks (.apkg) can be added from a link.')
    const total = Number(res.headers['content-length']) || null
    const tooLarge = 'That file is too large.'
    if (total && total > max) refuse(tooLarge)
    let got = 0
    progress({ name, got, total })
    const count = new Transform({
      transform(chunk: Buffer, _, done) {
        got += chunk.length
        if (got > max) return done(new DownloadError(tooLarge))
        progress({ name, got, total })
        done(null, chunk)
      },
    })
    await pipeline(res, count, createWriteStream(path, { mode: 0o600 }), { signal })
  } catch (e) {
    if (signal.aborted) throw new DownloadError('The download took too long.')
    if (['ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'].includes((e as NodeJS.ErrnoException).code ?? '')) throw new DownloadError('The other server broke off the download. Try again.')
    throw e
  }
}
