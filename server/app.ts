import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { AiError, check, generate, type AiOptions } from './ai.ts'
import type { Store } from './store.ts'
import type { CheckRequest, GenerateRequest, ServerConfig, SyncRequest } from './types.ts'

export interface AppOptions {
  store: Store
  /** Built web app (dist/). */
  staticDir: string
  /** AnkiConnect, or the headless bridge in anki/. */
  ankiUrl: string
  ai: AiOptions | null
}

/** Only these reach Anki: nothing that changes cards. */
const ANKI_ACTIONS = new Set(['version', 'requestPermission', 'deckNames', 'findNotes', 'findCards', 'notesInfo', 'sync', 'syncStatus'])
const MAX_BODY = 8 * 1024 * 1024
const MAX_WORDS = 60
const MAX_SENTENCES = 10

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
}
const compress = promisify(gzip)

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length
    if (size > MAX_BODY) throw new HttpError(413, 'Request too large')
    chunks.push(c)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (body && typeof body === 'object') return body
  } catch {
    /* below */
  }
  throw new HttpError(400, 'Expected a JSON object')
}

/** Browsers name the page a request comes from; other websites may not use this server. */
function checkOrigin(req: IncomingMessage): void {
  const origin = req.headers.origin
  if (!origin) return
  const host = URL.canParse(origin) ? new URL(origin).host : ''
  if (host !== req.headers.host) throw new HttpError(403, 'Requests from other sites are not allowed')
}

export function createApp(opts: AppOptions): Server {
  const { store, ai } = opts
  const zipped = new Map<string, Buffer>()

  async function anki(req: IncomingMessage) {
    const body = await readJson<{ action: string; params?: unknown }>(req)
    if (!ANKI_ACTIONS.has(body.action)) return { result: null, error: 'unsupported action' }
    try {
      const res = await fetch(opts.ankiUrl, {
        method: 'POST',
        body: JSON.stringify({ action: body.action, version: 6, params: body.params ?? {} }),
        signal: AbortSignal.timeout(120_000),
      })
      return await res.json()
    } catch {
      return { result: null, error: "The trainer's server can't reach Anki. Is it running?" }
    }
  }

  function requireAi(): AiOptions {
    if (!ai) throw new HttpError(503, 'No AI is set up on the server')
    return ai
  }

  async function api(req: IncomingMessage, url: URL): Promise<unknown> {
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/config':
        return { app: 'japanese-trainer', ai: ai?.model ?? null } satisfies ServerConfig
      case 'POST /api/sync': {
        const body = await readJson<SyncRequest>(req)
        if (!body.rows || !Array.isArray(body.events)) throw new HttpError(400, 'Expected rows and events')
        return store.sync(body)
      }
      case 'GET /api/profile': {
        const days = Number(url.searchParams.get('days') ?? 30)
        if (!(days > 0)) throw new HttpError(400, 'days must be a positive number')
        return store.profile(days)
      }
      case 'POST /api/notes': {
        const { author, text } = await readJson<{ author?: unknown; text?: unknown }>(req)
        if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Expected text')
        store.addNote(typeof author === 'string' && author ? author : 'unknown', text.trim().slice(0, 2000))
        return { ok: true }
      }
      case 'POST /api/anki':
        return anki(req)
      case 'POST /api/ai/sentences': {
        const body = await readJson<GenerateRequest>(req)
        if (!Array.isArray(body.words) || !body.words.length) throw new HttpError(400, 'Expected words')
        const count = Math.min(Math.max(1, Math.floor(Number(body.count) || 5)), MAX_SENTENCES)
        return { sentences: await generate(requireAi(), { ...body, words: body.words.slice(0, MAX_WORDS), count }, store.profile()) }
      }
      case 'POST /api/ai/check': {
        const body = await readJson<CheckRequest>(req)
        if (!body.sentence || !Array.isArray(body.words) || typeof body.answer !== 'string') throw new HttpError(400, 'Expected sentence, words and answer')
        const result = await check(requireAi(), body)
        store.addPractice(body, result)
        return result
      }
    }
    throw new HttpError(404, 'Not found')
  }

  async function serveFile(req: IncomingMessage, res: ServerResponse, pathname: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed')
    let name: string
    try {
      name = normalize(decodeURIComponent(pathname))
    } catch {
      throw new HttpError(400, 'Bad path')
    }
    if (name.includes('\0') || name.split(sep).includes('..')) throw new HttpError(404, 'Not found')
    if (name === '/') name = '/index.html'
    const path = join(opts.staticDir, name)
    let data: Buffer
    try {
      data = await readFile(path)
    } catch {
      throw new HttpError(404, 'Not found')
    }
    const type = TYPES[extname(path)] ?? 'application/octet-stream'
    // Vite puts a content hash in the names under assets/, so those never change.
    const immutable = name.startsWith('/assets/')
    res.setHeader('content-type', type)
    res.setHeader('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
    res.setHeader('vary', 'accept-encoding')
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'])) && type !== 'application/octet-stream') {
      let z = immutable ? zipped.get(name) : undefined
      if (!z) {
        z = await compress(data)
        if (immutable) zipped.set(name, z)
      }
      data = z
      res.setHeader('content-encoding', 'gzip')
    }
    res.setHeader('content-length', data.length)
    res.end(req.method === 'HEAD' ? undefined : data)
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (!url.pathname.startsWith('/api/')) return await serveFile(req, res, url.pathname)
      checkOrigin(req)
      const body = JSON.stringify(await api(req, url))
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body)
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof AiError ? 502 : 500
      if (status === 500) console.error(e)
      const message = status === 500 ? 'Something went wrong on the server' : (e as Error).message
      if (res.headersSent) res.destroy()
      else res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: message }))
    }
  })
}
