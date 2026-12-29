import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import { extname, join, normalize, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import type { Account, Accounts } from './accounts.ts'
import { AiError, listModels, type AiOptions } from './ai.ts'
import { AlbedoError } from './albedo.ts'
import { AnkiCallError } from './anki.ts'
import { noteFile } from './audio.ts'
import { LoginError, sameSecret, type Oidc } from './auth.ts'
import { customInstructions, setCustomInstructions } from './custom.ts'
import type { CardService } from './cards.ts'
import { download, DownloadError, isPublic, readLink } from './download.ts'
import { Jisho, JishoError } from './jisho.ts'
import { stuckCards } from './learner.ts'
import type { Learner, Learners } from './learners.ts'
import { createMcp, type McpHandler } from './mcp.ts'
import { changePairs, mixupAnswers } from './mixups.ts'
import { check, conversation, duelSentences, forget, generate } from './practice.ts'
import { GOALS, progress } from './progress.ts'
import { ReviewConflict } from './review.ts'
import type { Store } from './store.ts'
import { markRead, openPremade, premadeState } from './premade.ts'
import { MAX_REPLY, replyTo } from './story.ts'
import { addDone } from './today.ts'
import { cleanQuestion, type Tutor } from './tutor.ts'
import type { AiModels, AiTask, CardDownload, CardImport, CheckRequest, MarkedAnswer, DuelSentencesRequest, GenerateRequest, PremadeRequest, ServerConfig, ReviewEnd, ReviewStatus, StoryEpisode, StoryRequest, StorySteer, SyncRequest, TutorEvent, VoiceChange, VoiceRequest, VoiceSettings, VoiceState } from './types.ts'
import { cleanVoices, episodeRequests, voiceOf } from './voice-cast.ts'
import { Abandoned } from './voice-queue.ts'
import { VoiceBusy, VoiceError, type Voice } from './voice.ts'

export interface AppOptions {
  accounts: Accounts
  learners: Pick<Learners, 'of'>
  /** Where uploads go before they are imported; without it nothing can be. */
  cards?: Pick<CardService, 'folder'>
  /** Built web app (dist/). */
  staticDir: string
  ai: AiOptions | null
  /** Login; null leaves the server open to whoever can reach it, as the owner. */
  auth?: Oidc | null
  /** Lets AI agents and other programs read the owner's data (/mcp, /api/profile) and leave notes. */
  apiToken?: string
  /** Answers the owner's questions about the story, through albedo. */
  tutor?: Tutor | null
  /** Speaks with VOICEVOX; without it browsers use their own voices. */
  voice?: Voice | null
  /** The dictionary; tests have their own. */
  jisho?: Jisho
  /** Addresses people open the trainer at, when it's behind a proxy. */
  publicUrls?: string[]
}

/** What the web app may ask about cards directly: nothing that changes them. */
const ANKI_ACTIONS = new Set(['version', 'deckNames', 'findNotes', 'findCards', 'notesInfo'])
/** Of a deck with all its recordings and pictures. Kaishi 1.5k is well below this. */
const MAX_UPLOAD = 2 * 1024 * 1024 * 1024
/** For uploading one over a slow connection. */
const UPLOAD_MS = 60 * 60_000
/** How long the end of a download is told, for a page that lost its connection meanwhile. */
const DOWNLOAD_KEPT = 10 * 60_000
/** What the API token is good for. */
const TOKEN_ROUTES = new Set(['GET /api/profile', 'POST /api/notes'])
/** Card media, by file type. Nothing that a browser would run (svg, html). */
const MEDIA: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
}
const AI_TASKS: AiTask[] = ['story', 'sentences', 'tutor']
/** Proxies close a connection that stays silent. */
const HEARTBEAT = 20_000
/** Characters to search the dictionary for. */
const MAX_KEYWORD = 100
const MAX_BODY = 8 * 1024 * 1024
const MAX_WORDS = 60
const MAX_SENTENCES = 10
/** For each of a duel's two words. */
const MAX_DUEL_SENTENCES = 4
/** Things to be said later, in one request. */
const MAX_AHEAD = 100
/** Far more than a day has. */
const MAX_STEPS = 20

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
}
const compress = promisify(gzip)
/** "gzip;q=0" means not to. */
const takesGzip = (req: IncomingMessage) => /(^|,)\s*gzip\s*(;\s*q=(1|0?\.0*[1-9])[^,]*)?(,|$)/i.test(String(req.headers['accept-encoding'] ?? ''))
/** Smaller replies hardly get any smaller. */
const MIN_GZIP = 1024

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
function checkOrigin(req: IncomingMessage, publicUrls: string[]): void {
  const origin = req.headers.origin
  if (!origin) return
  const host = URL.canParse(origin) ? new URL(origin).host : ''
  if (publicUrls.length ? !publicUrls.some((url) => new URL(url).origin === origin) : host !== req.headers.host) throw new HttpError(403, 'Requests from other sites are not allowed')
}

/**
 * Without a login, a website could point its own domain at this server and pass for the trainer (DNS rebinding).
 * Only names nobody else can hand out are answered: addresses, names without a dot, and ones kept for home networks.
 */
function checkHost(req: IncomingMessage, publicUrls: string[]): void {
  const { host } = req.headers
  if (!host) return
  const nameIn = (url: string) => (URL.canParse(url) ? new URL(url).hostname.replace(/\.$/, '') : '')
  const name = nameIn(`http://${host}`)
  if (name && (isIP(name.replace(/^\[|\]$/g, '')) || !name.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(name))) return
  if (name && publicUrls.some((url) => name === nameIn(url))) return
  throw new HttpError(403, 'The trainer is not known by this name. Set PUBLIC_URL to the address you open it at.')
}

/** Only the app's own code may run, including the small inline script in index.html. */
function pagePolicy(html: string): string {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`)
  return [
    "default-src 'self'",
    `script-src 'self' ${inline.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    'media-src blob:',
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

function requireAnswer(body: CheckRequest): void {
  if (!body?.sentence || typeof body.sentence.ja !== 'string' || !body.sentence.ja.trim() ||
      typeof body.sentence.en !== 'string' || !body.sentence.en.trim() ||
      (body.direction !== 'ja-en' && body.direction !== 'en-ja') || (body.grammar != null && typeof body.grammar !== 'string') ||
      !Array.isArray(body.words) || !body.words.every((w) => w && [w.id, w.text, w.reading, w.meaning].every((v) => typeof v === 'string')) ||
      typeof body.answer !== 'string' || !body.answer.trim()) throw new HttpError(400, 'Expected a sentence, direction, words and answer')
}

export function createApp(opts: AppOptions): Server {
  const { accounts, learners, ai, auth = null, voice = null, tutor = null, jisho = new Jisho(), publicUrls = [] } = opts
  const owner = () => learners.of(accounts.owner())
  let mcp: McpHandler | null = null
  const zipped = new Map<string, Buffer>()
  /** Accounts with an import under way. */
  const importing = new Set<string>()
  /** The last deck each account got from a link. */
  const downloads = new Map<string, CardDownload>()
  /** Requests still being answered, and the account that is logged in there, once that is known. */
  const open = new Map<IncomingMessage, string | null>()

  /** Slow cards shouldn't hold up the rest; what they have comes with the next look. */
  const freshLog = ({ log }: Learner) => Promise.race([log.update(), new Promise((r) => setTimeout(r, 2000).unref())])

  async function anki({ cards }: Learner, req: IncomingMessage) {
    const body = await readJson<{ action: string; params?: unknown }>(req)
    if (!ANKI_ACTIONS.has(body.action)) return { result: null, error: 'unsupported action' }
    try {
      return { result: await cards.call(body.action, body.params as Record<string, unknown>), error: null }
    } catch (e) {
      if (e instanceof AnkiCallError) return { result: null, error: e.message }
      throw e
    }
  }

  function requireDeck({ reviewDeck }: Learner): string {
    if (!reviewDeck) throw new HttpError(404, 'There are no cards to review yet')
    return reviewDeck
  }

  /** Has a look at the sync server first, unless that would get in the way of an undo. */
  async function reviewStatus(learner: Learner): Promise<ReviewStatus> {
    if (!learner.reviews.active) await learner.sync.look()
    const { counts } = await learner.reviews.status(requireDeck(learner))
    return { deck: learner.reviewDeck, counts, syncError: learner.sync.problem() }
  }

  /** Syncing waits for an import, so somebody who asks for it should know. */
  function requireNoImport(account: Account): void {
    if (importing.has(account.id)) throw new HttpError(409, 'Cards are being added. Try again when that is done.')
  }

  /** What the owner pays for, and in the tutor's case what could run commands on the owner's machine. */
  function requireOwner(account: Account, refusal = "The AI isn't part of your account"): void {
    if (account.tier !== 'owner') throw new HttpError(403, refusal)
  }

  /** Other people's accounts. Without a login anybody passes for the owner, and there are no logins to end. */
  function requireMembers(account: Account): void {
    if (!auth) throw new HttpError(404, 'Not found')
    requireOwner(account, 'Only the owner can do this')
  }

  /** Ends a member's logins, and whatever they still have open: a stream or an upload was only checked when it began. */
  function logOutMember(id: unknown): void {
    if (!accounts.members().some((m) => m.id === id)) throw new HttpError(404, 'There is no such member')
    accounts.dropSessions(id as string)
    for (const [req, account] of open) if (account === id) req.socket.destroy()
  }

  function requireTutor(account: Account): Tutor {
    requireOwner(account)
    if (!tutor) throw new HttpError(404, 'The tutor is not turned on')
    return tutor
  }

  function requireEpisode({ store }: Learner, day: unknown): StoryEpisode {
    const episode = store.episode(typeof day === 'string' ? day : '')
    if (!episode) throw new HttpError(404, 'There is no episode for that day')
    return episode
  }

  function requireVoice(): Voice {
    if (!voice) throw new HttpError(404, 'No voice is set up on the server')
    return voice
  }

  async function voiceState({ store, stories }: Learner, change?: VoiceChange): Promise<VoiceState> {
    const voices = await requireVoice().voices()
    const styles = new Set(voices.flatMap((v) => v.styles.map((s) => s.id)))
    const stored = store.setting<VoiceSettings>('voices')
    // Only what was changed, so two devices don't undo each other's choices.
    const merged = { ...stored, ...change, cast: change?.cast === null ? {} : { ...stored?.cast, ...change?.cast } }
    const settings = cleanVoices(merged, (id) => styles.has(id), voices[0]?.styles[0].id)
    if (change) store.setSetting('voices', settings)
    const cast = stories.cast()
    // An engine with fewer voices may lack somebody's.
    const missing = cast.filter((name) => !styles.has(voiceOf(name, settings))).map((name) => [name, settings.main])
    return { voices, settings: { ...settings, cast: { ...settings.cast, ...Object.fromEntries(missing) } }, cast }
  }

  /** Has the lines of an episode ready for when they're listened to. Nothing waits for it, and nothing is lost if it fails. */
  function readAhead(account: Account, episode: StoryEpisode): void {
    if (!voice) return
    void voiceState(learners.of(account))
      .then(({ settings }) => voice.prepare(episodeRequests(episode, settings), account.id))
      .catch((e) => e instanceof VoiceError || console.error(e))
  }

  /** Who is asking, or an error. */
  function requireLogin(req: IncomingMessage, route: string): Account {
    if (!auth) return accounts.owner()
    const account = auth.account(req)
    if (account) {
      if (open.has(req)) open.set(req, account.id)
      return account
    }
    if (TOKEN_ROUTES.has(route) && hasToken(req)) return accounts.owner()
    throw new HttpError(401, 'Log in first')
  }

  function hasToken(req: IncomingMessage): boolean {
    const token = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1]
    return !!token && !!opts.apiToken && sameSecret(token, opts.apiToken)
  }

  async function serveMcp(req: IncomingMessage, res: ServerResponse) {
    checkOrigin(req, publicUrls)
    // A browser login doesn't count here: agents have the token.
    if ((auth || opts.apiToken) && !hasToken(req)) {
      res.setHeader('www-authenticate', 'Bearer')
      throw new HttpError(401, 'Send the API token as "Authorization: Bearer ..."')
    }
    // GET would open a stream and DELETE end a session; there are neither.
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      throw new HttpError(405, 'Method not allowed')
    }
    mcp ??= createMcp(owner().store, owner().cards.call, () => owner().reviewDeck)
    const reply = await mcp(await readJson(req))
    if (!reply) return void res.writeHead(202).end()
    await sendJson(req, res, reply)
  }

  async function sendJson(req: IncomingMessage, res: ServerResponse, reply: unknown) {
    let data = Buffer.from(JSON.stringify(reply))
    if (data.length >= MIN_GZIP && takesGzip(req)) {
      data = await compress(data)
      res.setHeader('content-encoding', 'gzip')
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'accept-encoding', 'content-length': data.length }).end(data)
  }

  const chosenModels = (store: Store) => store.setting<AiModels['chosen']>('ai-models') ?? {}

  function requireAi(account: Account, task?: AiTask): AiOptions {
    requireOwner(account)
    if (!ai) throw new HttpError(503, 'No AI is set up on the server')
    return { ...ai, model: (task && chosenModels(learners.of(account).store)[task]) || ai.model }
  }

  async function aiModels(account: Account): Promise<AiModels> {
    const standard = requireAi(account)
    const { store } = learners.of(account)
    let models: string[] = []
    let error = ''
    try {
      models = await listModels(standard)
    } catch (e) {
      if (!(e instanceof AiError)) throw e
      error = e.message
    }
    return { models, error, standard: standard.model, chosen: chosenModels(store), instructions: customInstructions(store) }
  }

  /** Empty or null goes back to the standard model. */
  function chooseModels(store: Store, change: unknown): void {
    if (!change || typeof change !== 'object') throw new HttpError(400, 'Expected models by task')
    const chosen = chosenModels(store)
    for (const task of AI_TASKS) {
      const model = (change as Record<string, unknown>)[task]
      if (model === undefined) continue
      if (model !== null && (typeof model !== 'string' || model.length > 200)) throw new HttpError(400, 'Expected the name of a model')
      if (model) chosen[task] = model
      else delete chosen[task]
    }
    store.setSetting('ai-models', chosen)
  }

  function changeInstructions(store: Store, change: Record<string, unknown>): void {
    const given = AI_TASKS.filter((task) => change[task] !== undefined)
    if (!given.length || given.some((task) => typeof change[task] !== 'string')) throw new HttpError(400, 'Expected instructions by task')
    for (const task of given) setCustomInstructions(store, task, change[task] as string)
  }

  async function api(req: IncomingMessage, url: URL): Promise<unknown> {
    const route = `${req.method} ${url.pathname}`
    if (route === 'GET /api/config') {
      const account = auth ? auth.account(req) : accounts.owner()
      const all = account?.tier === 'owner'
      return {
        app: 'japanese-trainer', ai: (all && ai?.model) || null, tutor: all && !!tutor, voice: !!account && !!voice,
        reviewDeck: account && learners.of(account).reviewDeck, login: auth && { user: account?.name ?? null, account: account?.id ?? null, tier: account?.tier ?? null },
      } satisfies ServerConfig
    }
    const account = requireLogin(req, route)
    const learner = learners.of(account)
    const { store, stories, reviews } = learner
    switch (route) {
      case 'GET /api/members':
        requireMembers(account)
        return { members: accounts.members() }
      case 'POST /api/members/logout': {
        requireMembers(account)
        logOutMember((await readJson<{ id?: unknown }>(req)).id)
        return { members: accounts.members() }
      }
      case 'GET /api/cards':
        return learner.cardsState()
      case 'POST /api/cards/import':
        return importCards(account, req, url)
      case 'POST /api/cards/download':
        return { download: downloadCards(account, await readJson(req)) }
      case 'GET /api/cards/download':
        return { download: lastDownload(account) }
      case 'POST /api/cards/deck': {
        const { deck } = await readJson<{ deck?: unknown }>(req)
        if (typeof deck !== 'string' || !(await learner.reviewFrom(deck))) throw new HttpError(400, 'There is no such deck')
        return learner.cardsState()
      }
      case 'POST /api/cards/new': {
        const { deck, count } = await readJson<{ deck?: unknown; count?: unknown }>(req)
        if (typeof deck !== 'string' || !Number.isInteger(count) || (count as number) < 0) throw new HttpError(400, 'Expected a deck and a number')
        await learner.cards.call('newPerDay', { deck, count })
        return learner.cardsState()
      }
      case 'GET /api/review':
        return reviewStatus(learner)
      case 'POST /api/review/start':
        await readJson(req)
        requireDeck(learner)
        // First what was reviewed elsewhere. Without the sync server it goes on with what is here.
        await learner.sync.run()
        return reviews.start(requireDeck(learner))
      case 'POST /api/review/more': {
        const { count } = await readJson<{ count?: unknown }>(req)
        if (!Number.isInteger(count) || (count as number) < 1) throw new HttpError(400, 'Expected a number of cards')
        requireDeck(learner)
        await learner.sync.run()
        learner.sync.later()
        return reviews.more(requireDeck(learner), count as number)
      }
      case 'POST /api/review/answer': {
        const { session, turn, grade } = await readJson<{ session: string; turn: number; grade: number }>(req)
        if (![1, 2, 3, 4].includes(grade)) throw new HttpError(400, 'grade must be 1 to 4')
        learner.sync.later()
        return reviews.answer(session, turn, grade)
      }
      case 'POST /api/review/undo': {
        const { session, turn } = await readJson<{ session: string; turn: number }>(req)
        learner.sync.later()
        return reviews.undo(session, turn)
      }
      case 'POST /api/review/finish': {
        const { counts, newLeft } = await reviews.finish((await readJson<{ session: string }>(req)).session)
        await learner.sync.run()
        return { deck: learner.reviewDeck, counts, newLeft, syncError: learner.sync.problem() } satisfies ReviewEnd
      }
      case 'POST /api/cards/sync/connect': {
        const { server, username, password } = await readJson<{ server?: unknown; username?: unknown; password?: unknown }>(req)
        if (![server, username, password].every((v) => typeof v === 'string' && v.trim())) throw new HttpError(400, 'Expected a server, a username and a password')
        requireNoImport(account)
        await learner.sync.connect(server as string, (username as string).trim(), password as string)
        return learner.cardsState()
      }
      case 'POST /api/cards/sync': {
        const { replace } = await readJson<{ replace?: unknown }>(req)
        requireNoImport(account)
        await learner.sync.run(replace === 'here' || replace === 'there' ? { replace } : {})
        return learner.cardsState()
      }
      case 'POST /api/cards/sync/disconnect':
        await readJson(req)
        learner.sync.disconnect()
        return learner.cardsState()
      case 'POST /api/sync': {
        const body = await readJson<SyncRequest>(req)
        if (!body.rows || !Array.isArray(body.events)) throw new HttpError(400, 'Expected rows and events')
        if (auth && body.account && body.account !== account.id) throw new HttpError(409, 'Somebody else is logged in now. Reload the page.')
        return store.sync({ ...body, resets: body.resets ?? {} })
      }
      case 'GET /api/profile': {
        const days = Number(url.searchParams.get('days') ?? 30)
        if (!(days > 0)) throw new HttpError(400, 'days must be a positive number')
        return store.profile(days)
      }
      case 'GET /api/mixups':
        return { answers: mixupAnswers(store) }
      case 'POST /api/mixups/pairs': {
        const { changes } = await readJson<{ changes?: unknown }>(req)
        if (!Array.isArray(changes)) throw new HttpError(400, 'Expected changes')
        return { pairs: changePairs(store, changes) }
      }
      case 'POST /api/notes': {
        const { author, text } = await readJson<{ author?: unknown; text?: unknown }>(req)
        if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Expected text')
        store.addNote(typeof author === 'string' && author ? author : 'unknown', text.trim().slice(0, 2000))
        return { ok: true }
      }
      case 'POST /api/anki':
        return anki(learner, req)
      case 'GET /api/ai/models':
        return aiModels(account)
      case 'POST /api/ai/models':
        requireAi(account)
        chooseModels(store, await readJson(req))
        return { chosen: chosenModels(store) }
      case 'POST /api/ai/instructions':
        requireAi(account)
        changeInstructions(store, await readJson(req))
        return { instructions: customInstructions(store) }
      case 'GET /api/ai/conversation':
        return { conversation: conversation(store, requireAi(account, 'sentences').model) }
      case 'POST /api/ai/conversation/fresh':
        requireAi(account)
        forget(store)
        return { conversation: null }
      case 'POST /api/ai/sentences': {
        const body = await readJson<GenerateRequest>(req)
        if (!Array.isArray(body.words) || !body.words.length) throw new HttpError(400, 'Expected words')
        const count = Math.min(Math.max(1, Math.floor(Number(body.count) || 5)), MAX_SENTENCES)
        return { sentences: await generate(requireAi(account, 'sentences'), store, { ...body, words: body.words.slice(0, MAX_WORDS), count }) }
      }
      case 'POST /api/ai/duel': {
        const body = await readJson<DuelSentencesRequest>(req)
        if (!Array.isArray(body.words) || body.words.length !== 2) throw new HttpError(400, 'Expected two words')
        const count = Math.min(Math.max(1, Math.floor(Number(body.count) || 1)), MAX_DUEL_SENTENCES)
        return { sentences: await duelSentences(requireAi(account, 'sentences'), store, { words: body.words, count }) }
      }
      case 'GET /api/ai/failed-sentences': {
        const count = Math.min(Math.max(1, Math.floor(Number(url.searchParams.get('count')) || 5)), MAX_SENTENCES)
        return { sentences: store.failedSentences(count) }
      }
      case 'POST /api/ai/check': {
        const body = await readJson<CheckRequest>(req)
        requireAnswer(body)
        const result = await check(requireAi(account, 'sentences'), store, body)
        // A sentence that was heard is stored as a listening answer by the app. Here it would count as read.
        if (!body.heard) store.addPractice(body, result)
        return result
      }
      // Without the AI, so for every account.
      case 'POST /api/sentences/answer': {
        const { verdict, ...body } = await readJson<MarkedAnswer>(req)
        requireAnswer(body)
        if (verdict !== 'correct' && verdict !== 'wrong') throw new HttpError(400, 'Expected whether it was right')
        store.addPractice(body, { verdict, feedback: '', missedIds: [] })
        return { ok: true }
      }
      case 'GET /api/progress':
        if (url.searchParams.has('reviewed')) learner.log.stale()
        await freshLog(learner)
        return progress(store, !!ai && account.tier === 'owner')
      case 'GET /api/anki/stuck':
        await freshLog(learner)
        return { cards: stuckCards(store) }
      case 'POST /api/progress/goal': {
        const { goal } = await readJson<{ goal: number }>(req)
        if (!GOALS.includes(goal)) throw new HttpError(400, `goal must be one of ${GOALS.join(', ')}`)
        store.setSetting('goal', goal)
        return { goal }
      }
      case 'POST /api/today': {
        const { day, done } = await readJson<{ day?: unknown; done?: unknown }>(req)
        const steps = Array.isArray(done) && done.length <= MAX_STEPS && done.every((s) => typeof s === 'string' && /^[a-z]{1,20}$/.test(s))
        if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) || !steps) throw new HttpError(400, 'Expected a day and what was done')
        return addDone(store, { day, done })
      }
      case 'GET /api/jisho': {
        const keyword = url.searchParams.get('keyword')?.trim() ?? ''
        const page = Number(url.searchParams.get('page') ?? 1)
        if (!keyword || keyword.length > MAX_KEYWORD) throw new HttpError(400, `Expected 1 to ${MAX_KEYWORD} characters to search for`)
        if (!Number.isInteger(page) || page < 1) throw new HttpError(400, 'Expected the number of a page')
        return jisho.search(keyword, page)
      }
      case 'GET /api/voice':
        return voiceState(learner)
      case 'POST /api/voice/settings':
        return voiceState(learner, await readJson<VoiceChange>(req))
      case 'POST /api/voice/hurry':
        requireVoice().hurry(await readJson<Partial<VoiceRequest>>(req), account.id)
        return { ok: true }
      case 'POST /api/voice/ahead': {
        const { requests } = await readJson<{ requests?: unknown }>(req)
        if (!Array.isArray(requests) || requests.length > MAX_AHEAD) throw new HttpError(400, `Expected at most ${MAX_AHEAD} requests`)
        void requireVoice().prepare(requests, account.id).catch((e) => e instanceof VoiceError || console.error(e))
        return { ok: true }
      }
      case 'GET /api/stories':
        return premadeState(store)
      case 'POST /api/stories/open': {
        const episode = await openPremade(store, await readJson<Partial<PremadeRequest>>(req))
        if (!episode) throw new HttpError(404, 'There is no such story')
        readAhead(account, episode)
        return episode
      }
      case 'POST /api/stories/read':
        if (!markRead(store, (await readJson<{ id?: unknown }>(req)).id)) throw new HttpError(404, 'There is no such story')
        return premadeState(store)
      case 'GET /api/story':
        return stories.state()
      case 'POST /api/story': {
        const body = await readJson<StoryRequest>(req)
        if (!stories.write(requireAi(account, 'story'), body, Date.now(), (episode) => readAhead(account, episode))) throw new HttpError(400, 'Expected words')
        return stories.state()
      }
      case 'POST /api/story/rewrite': {
        const { from, ...body } = await readJson<StoryRequest & { from?: unknown }>(req)
        const ai = requireAi(account, 'story')
        const { day } = requireEpisode(learner, from)
        const written = (episodes: StoryEpisode[]) => {
          for (const e of episodes) tutor?.forget(e.day)
          // The others are read ahead when they're opened.
          readAhead(account, episodes[0])
        }
        if (!stories.rewrite(ai, body, day, Date.now(), written)) throw new HttpError(400, 'Expected words')
        return stories.state()
      }
      case 'POST /api/story/steer': {
        const { text, keep } = await readJson<Partial<StorySteer>>(req)
        if (typeof text !== 'string') throw new HttpError(400, 'Expected text')
        stories.setSteer({ text, keep: keep === true })
        return stories.state()
      }
      case 'GET /api/story/episode': {
        const episode = requireEpisode(learner, url.searchParams.get('day'))
        // It may be an older one, or the voices were changed since it was written.
        readAhead(account, episode)
        return episode
      }
      case 'POST /api/story/reply': {
        const { day, text } = await readJson<{ day?: unknown; text?: unknown }>(req)
        const episode = requireEpisode(learner, day)
        if (typeof text !== 'string' || !text.trim() || text.length > MAX_REPLY) throw new HttpError(400, `Expected a text of at most ${MAX_REPLY} characters`)
        const answered = await replyTo(requireAi(account, 'story'), store, episode, text.trim())
        if (!answered) throw new HttpError(400, 'Nobody asked anything in this episode')
        return answered
      }
      case 'POST /api/story/chat': {
        const body = await readJson<{ day?: unknown; question?: unknown; about?: unknown }>(req)
        const episode = requireEpisode(learner, body.day)
        const question = cleanQuestion(body, episode.lines.length)
        if (!question) throw new HttpError(400, 'Expected a question')
        await requireTutor(account).ask(episode, question, requireAi(account, 'tutor').model)
        return { ok: true }
      }
      case 'POST /api/story/chat/stop':
        await requireTutor(account).stop(requireEpisode(learner, (await readJson<{ day?: unknown }>(req)).day).day)
        return { ok: true }
    }
    throw new HttpError(404, 'Not found')
  }

  /** Keeps the cards for an import alone, until the returned function is called. */
  function reserve(account: Account): () => void {
    if (!opts.cards) throw new HttpError(404, 'Not found')
    if (importing.has(account.id)) throw new HttpError(409, 'Another import is still under way')
    const { sync } = learners.of(account)
    if (sync.busy) throw new HttpError(409, 'Your cards are being synced. Try again in a moment.')
    importing.add(account.id)
    // For as long as the file takes to arrive, too: recordings that start arriving meanwhile would get mixed up with the new ones.
    const release = sync.hold()
    return () => {
      importing.delete(account.id)
      release()
    }
  }

  /**
   * Takes in a package from Anki, which `receive` puts at a path: a deck, which joins what is there, or with `whole` a collection,
   * which replaces it. Only after `reserve`.
   */
  async function takeIn(account: Account, { whole, schedule }: { whole: boolean; schedule: boolean }, receive: (path: string) => Promise<void>): Promise<CardImport> {
    const dir = opts.cards!.folder(account.id)
    const path = join(dir, `upload-${randomUUID()}`)
    try {
      // It holds everything about the learner.
      await mkdir(dir, { recursive: true, mode: 0o700 })
      // Left over when the server stopped in the middle of one.
      for (const name of await readdir(dir)) if (name.startsWith('upload-')) await rm(join(dir, name), { force: true })
      await receive(path)
      const learner = learners.of(account)
      let done: CardImport
      try {
        done = await learner.cards.call<CardImport>(whole ? 'importCollection' : 'importPackage', { path, schedule })
      } catch (e) {
        if (e instanceof AnkiCallError && /zip archive/i.test(e.message)) throw new HttpError(400, "That isn't a file exported from Anki")
        throw e
      }
      await learner.settleDeck()
      learner.log.stale(true)
      return done
    } finally {
      await rm(path, { force: true })
    }
  }

  async function importCards(account: Account, req: IncomingMessage, url: URL): Promise<CardImport> {
    const release = reserve(account)
    try {
      return await takeIn(account, { whole: url.searchParams.has('whole'), schedule: url.searchParams.has('schedule') }, async (path) => {
        let size = 0
        const limit = new Transform({
          transform(chunk: Buffer, _, done) {
            size += chunk.length
            done(size > MAX_UPLOAD ? new HttpError(413, 'That file is too large') : null, chunk)
          },
        })
        await pipeline(req, limit, createWriteStream(path, { mode: 0o600 }))
      })
    } finally {
      release()
    }
  }

  /** Only starts it: a proxy, or a phone on a bad connection, wouldn't wait for the end. `downloads` tells how it goes. */
  function downloadCards(account: Account, { link, schedule }: { link?: unknown; schedule?: unknown }): CardDownload {
    const from = readLink(link)
    const release = reserve(account)
    const now: CardDownload = { name: from.hostname, got: 0, total: null, adding: false, ended: 0, error: '', done: null }
    downloads.set(account.id, now)
    void takeIn(account, { whole: false, schedule: schedule === true }, async (path) => {
      // As with sync servers, only the owner may look around inside the network.
      const allowed = account.tier === 'owner' ? null : isPublic
      await download(from, path, { allowed, max: MAX_UPLOAD, ms: UPLOAD_MS, progress: (p) => Object.assign(now, p) })
      now.adding = true
    })
      .then(
        (done) => void (now.done = done),
        (e) => {
          const known = e instanceof HttpError || e instanceof AnkiCallError || e instanceof DownloadError
          if (!known) console.error(e)
          now.error = known ? e.message : 'Something went wrong on the server'
        },
      )
      .finally(() => {
        release()
        now.ended = Date.now()
      })
    return now
  }

  /** The one under way, or how the last one went, for a while. */
  function lastDownload(account: Account): CardDownload | null {
    const last = downloads.get(account.id)
    if (last?.ended && Date.now() - last.ended > DOWNLOAD_KEPT) downloads.delete(account.id)
    return downloads.get(account.id) ?? null
  }

  async function serveMedia(req: IncomingMessage, res: ServerResponse, name: string) {
    const { reviews, cards } = learners.of(requireLogin(req, 'GET /api/review/media'))
    const type = MEDIA[extname(name).toLowerCase()]
    const data = type && reviews.uses(name) ? await cards.file(name) : null
    if (!data) throw new HttpError(404, 'Not found')
    sendMedia(res, type, data)
  }

  /** A recording of any note, for listening practice. Unlike review media it needs no card on screen. */
  async function serveAudio(req: IncomingMessage, res: ServerResponse, note: string, name: string) {
    const { cards } = learners.of(requireLogin(req, 'GET /api/anki/audio'))
    const type = MEDIA[extname(name).toLowerCase()]
    const data = type?.startsWith('audio/') && /^\d+$/.test(note) ? await noteFile(cards, Number(note), name) : null
    if (!data) throw new HttpError(404, 'Not found')
    sendMedia(res, type, data)
  }

  async function serveVoice(req: IncomingMessage, res: ServerResponse) {
    const account = requireLogin(req, 'POST /api/voice/speak')
    const gone = new AbortController()
    res.on('close', () => res.writableFinished || gone.abort())
    let data: Buffer | null
    try {
      data = await requireVoice().speak(await readJson<Partial<VoiceRequest>>(req), account.id, gone.signal)
    } catch (e) {
      // Whoever asked has left, so nobody reads this.
      if (e instanceof Abandoned) return void res.destroy()
      throw e
    }
    if (!data) throw new HttpError(400, 'Expected parts and a style that exists')
    sendMedia(res, 'audio/wav', data)
  }

  /** The chat about an episode as server-sent events, for as long as the browser stays. */
  async function serveChat(req: IncomingMessage, res: ServerResponse, day: string | null) {
    const route = 'GET /api/story/chat'
    const account = requireLogin(req, route)
    const following = requireTutor(account)
    const episode = requireEpisode(learners.of(account), day)
    const gone = new AbortController()
    res.on('close', () => gone.abort())
    // nginx would hold the answer back until it's complete.
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' })
    const send = (event: TutorEvent) => void res.write(`data: ${JSON.stringify(event)}\n\n`)
    const beat = setInterval(() => {
      try {
        // A login can end while somebody is reading.
        requireLogin(req, route)
        res.write(':\n\n')
      } catch {
        res.end()
      }
    }, HEARTBEAT)
    try {
      await following.follow(episode.day, { chat: (chat) => send({ chat }), text: (id, text) => send({ id, text }) }, gone.signal)
    } finally {
      clearInterval(beat)
      res.end()
    }
  }

  function sendMedia(res: ServerResponse, type: string, data: Buffer) {
    res.writeHead(200, { 'content-type': type, 'content-length': data.length, 'cache-control': 'private, max-age=86400' }).end(data)
  }

  async function login(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!auth) throw new HttpError(404, 'Not found')
    try {
      if (req.method === 'GET' && url.pathname === '/auth/login') return await auth.login(req, res)
      if (req.method === 'GET' && url.pathname === '/auth/callback') return await auth.callback(req, res, url.searchParams)
    } catch (e) {
      if (!(e instanceof LoginError)) throw e
      return void res.writeHead(303, { location: `/?login-error=${encodeURIComponent(e.message)}`, 'cache-control': 'no-store' }).end()
    }
    if (req.method === 'POST' && url.pathname === '/auth/logout') {
      checkOrigin(req, publicUrls)
      auth.logout(req, res, url.searchParams.has('everywhere'))
      return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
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
    if (type.startsWith('text/html')) res.setHeader('content-security-policy', pagePolicy(data.toString()))
    // Vite puts a content hash in the names under assets/, so those never change.
    const immutable = name.startsWith('/assets/')
    res.setHeader('content-type', type)
    res.setHeader('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
    res.setHeader('vary', 'accept-encoding')
    if (takesGzip(req) && type !== 'application/octet-stream') {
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

  return createServer({ requestTimeout: UPLOAD_MS }, async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      res.setHeader('x-content-type-options', 'nosniff')
      res.setHeader('referrer-policy', 'no-referrer')
      if (!auth) checkHost(req, publicUrls)
      if (url.pathname.startsWith('/auth/')) return await login(req, res, url)
      if (url.pathname === '/mcp') return await serveMcp(req, res)
      if (!url.pathname.startsWith('/api/')) return await serveFile(req, res, url.pathname)
      checkOrigin(req, publicUrls)
      open.set(req, null)
      res.on('close', () => open.delete(req))
      if (req.method === 'GET' && url.pathname === '/api/review/media') return await serveMedia(req, res, url.searchParams.get('name') ?? '')
      if (req.method === 'GET' && url.pathname === '/api/anki/audio')
        return await serveAudio(req, res, url.searchParams.get('note') ?? '', url.searchParams.get('name') ?? '')
      if (req.method === 'GET' && url.pathname === '/api/story/chat') return await serveChat(req, res, url.searchParams.get('day'))
      if (req.method === 'POST' && url.pathname === '/api/voice/speak') return await serveVoice(req, res)
      await sendJson(req, res, await api(req, url))
    } catch (e) {
      const status = e instanceof HttpError ? e.status : e instanceof DownloadError ? 400 : e instanceof ReviewConflict ? 409 : e instanceof VoiceBusy ? 429 : e instanceof AiError || e instanceof AlbedoError || e instanceof AnkiCallError || e instanceof VoiceError || e instanceof JishoError ? 502 : 500
      if (status === 500) console.error(e)
      const message = status === 500 ? 'Something went wrong on the server' : (e as Error).message
      if (res.headersSent) res.destroy()
      else res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: message }))
    }
  })
}
