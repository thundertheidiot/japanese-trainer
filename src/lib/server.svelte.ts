import type {
  AiModels, AiTask, CardDownload, CardImport, CardsState, DayDone, OwnPair, PairChange, PracticeConversation, CheckRequest, CheckResult, DuelSentence, DuelSentencesRequest, FailedSentence, GenerateRequest, HistoryRow, MarkedAnswer, Member, JishoPage, PracticeSentence, PremadeRequest, PremadeState, ReviewState, ReviewEnd, ReviewStatus, ServerConfig, StoryEpisode, StoryRequest, StoryState, StorySteer, TutorChat, TutorEvent, TutorQuestion,
  ProgressState, StudyEvent, SyncRequest, SyncResponse, VoiceChange, VoiceRequest, VoiceState,
} from '../../server/types'
import { NoRoom, switchAccount } from './account'
import { history, refreshHistory, updateHistory } from './history.svelte'
import { mergeLookups } from './lookups.svelte'
import { outbox, refreshOutbox, updateOutbox } from './outbox.svelte'
import { settings } from './settings.svelte'

/** The trainer's own server (server/). The app also works without it, minus syncing and AI. */
export const server = $state({
  online: false,
  ai: null as string | null,
  /** Whether there is a tutor to ask about the story. */
  tutor: false,
  /** Whether it can speak with VOICEVOX. */
  voice: false,
  reviewDeck: null as string | null,
  syncError: '',
  /** Whether the server has a login, who is logged in, and whether it's waiting for you to. */
  hasLogin: false,
  user: null as string | null,
  account: null as string | null,
  /** Logged in, but not as the owner: the AI isn't part of the account. */
  member: false,
  loginNeeded: false,
  /** The things of whoever used this browser before can't be put aside, so nothing may be shown or sent. */
  noRoom: false,
})

/** An error reply from the server. */
export class ServerError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  let text: string
  try {
    res = await fetch(path, body === undefined ? { signal } : { method: 'POST', body: JSON.stringify(body), signal })
    // The connection can still break off here.
    text = await res.text()
  } catch {
    throw new Error("Can't reach the trainer's server.")
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    /* below */
  }
  if (res.status === 401) server.loginNeeded = true
  if (!res.ok || !data) throw new ServerError(res.status, data?.error ?? `The trainer's server answered ${res.status}.`)
  return data as T
}

/** Longest the page waits for the server before it opens without. */
const PATIENCE = 6000
/** The same for a sync, which may have a lot to send over a slow connection. */
const SYNC_PATIENCE = 60_000
const RETRY = 30_000
/** Whether there may be a server that can't be reached now. A static host answers with a 404 or a page. */
let unreachable = false
let retry: ReturnType<typeof setTimeout> | undefined

/** Nothing of the page may start with somebody else's things. */
const never = () => new Promise<void>(() => {})

const connect = (): Promise<void> => call<ServerConfig>('/api/config', undefined, AbortSignal.timeout(PATIENCE)).then(
  (c) => {
    unreachable = false
    if (c.app !== 'japanese-trainer') return
    try {
      if (c.login?.account && switchAccount(c.login.account)) {
        location.reload()
        return never()
      }
    } catch (e) {
      if (!(e instanceof NoRoom)) throw e
      server.noRoom = true
      return never()
    }
    server.online = true
    server.ai = c.ai
    server.tutor = !!c.tutor
    server.voice = !!c.voice
    server.reviewDeck = c.reviewDeck
    server.hasLogin = !!c.login
    server.user = c.login?.user ?? null
    server.account = c.login?.account ?? null
    server.member = c.login?.tier === 'member'
    server.loginNeeded = server.hasLogin && !server.user
  },
  (e) => {
    unreachable = mayPass(e)
    if (unreachable) retryLater()
  },
)

/** Whether it may work later: no connection, or a proxy without the server behind it. */
const mayPass = (e: unknown) => !(e instanceof ServerError) || e.status >= 500

function retryLater(): void {
  clearTimeout(retry)
  retry = setTimeout(reconnect, RETRY)
}

/** Resolves once we know whether there is a server. */
export const serverReady: Promise<void> = connect()

/** The app also opens without a connection. Once there is one, what was answered meanwhile is sent. */
async function reconnect(): Promise<void> {
  clearTimeout(retry)
  if (unreachable) await connect()
  if (server.online) void syncHistory()
}
if (typeof window !== 'undefined') window.addEventListener('online', () => void reconnect())

/** Where to reach AnkiConnect: through the server when there is one, else straight from this browser. */
export async function ankiUrl(): Promise<string> {
  await serverReady
  return server.online ? '/api/anki' : settings.anki.url
}

/** Take over the server's rows, which include everything sent; `pending` items have changed since. */
export function mergeRows(local: typeof history, rows: Record<string, HistoryRow>, pending: Record<string, number>): void {
  for (const [id, row] of Object.entries(rows)) {
    if (id in pending || row.last < (local[id]?.last ?? 0)) continue
    if (row.stat) local[id] = row.stat
    else delete local[id]
  }
}

/** Called when new answers have reached the server. */
export const onSynced = new Set<() => void>()

let running: Promise<void> | null = null
let again = false

/** Exchange study progress with the server. Safe to call any time; overlapping calls are combined. */
export function syncHistory(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = exchange().finally(() => {
    running = null
    if (again) {
      again = false
      void syncHistory()
    }
  })
  return running
}

/** Whether this page got everything once. After that, only what's new is asked for. */
let whole = false
/** Tabs seldom get in each other's way more than once. */
const TRIES = 5

async function exchange(): Promise<void> {
  await serverReady
  if (!server.online || server.loginNeeded) return
  try {
    for (let i = 0; i < TRIES; i++) if (await exchangeOnce()) return void (server.syncError = '')
    retryLater()
  } catch (e) {
    server.syncError = e instanceof Error ? e.message : String(e)
    if (mayPass(e)) retryLater()
  }
}

/** False when another tab took over a reply meanwhile. This one may be older, and bring back what was reset since, so it's dropped. */
async function exchangeOnce(): Promise<boolean> {
  // In this order: answers are stored in the history first, so it has everything the outbox speaks of.
  refreshOutbox()
  refreshHistory()
  if (!outbox.seeded)
    updateOutbox(() => {
      for (const [id, s] of Object.entries(history)) if (!(id in outbox.known)) outbox.dirty[id] ??= s.last
      outbox.seeded = true
    })
  const { synced } = outbox
  const dirty = { ...$state.snapshot(outbox.dirty) }
  const resets = { ...$state.snapshot(outbox.resets) }
  const known = { ...$state.snapshot(outbox.known) }
  const lookups = { ...$state.snapshot(outbox.lookups) }
  const events = $state.snapshot(outbox.events)
  const rounds = $state.snapshot(outbox.rounds)
  const rows: SyncRequest['rows'] = {}
  // Only progress that goes with the outbox. Without any, the server would take it for a reset. And if it's newer, another tab is
  // just queueing an answer that is in there already, and would count twice. The answers sent along are enough then.
  for (const [id, last] of Object.entries(dirty)) if (history[id]?.last === last) rows[id] = { last, stat: $state.snapshot(history[id]) }
  const since = whole && synced ? synced : undefined
  const res = await call<SyncResponse>('/api/sync', { resets, rows, known, events, rounds, lookups: Object.values(lookups), since, account: server.account ?? undefined } satisfies SyncRequest, AbortSignal.timeout(SYNC_PATIENCE))
  refreshOutbox()
  // What was sent stays in the outbox then, and is sent again: it counts once, and its rows come along.
  if (outbox.synced !== synced) return false
  updateOutbox(() => {
    outbox.synced = res.cursor
    // Keep whatever was answered while the request was under way.
    for (const [id, at] of Object.entries(dirty)) if (outbox.dirty[id] === at) delete outbox.dirty[id]
    for (const [id, at] of Object.entries(resets)) if (outbox.resets[id] === at) delete outbox.resets[id]
    for (const [id, at] of Object.entries(known)) if (outbox.known[id] === at) delete outbox.known[id]
    // A server from before there were any says nothing about them.
    if (res.lookups) for (const [key, l] of Object.entries(lookups)) if (outbox.lookups[key]?.joined === l.joined) delete outbox.lookups[key]
    const sent = new Set([...events, ...rounds].map((e) => e.uid))
    outbox.events = outbox.events.filter((e) => !sent.has(e.uid))
    outbox.rounds = outbox.rounds.filter((r) => !sent.has(r.uid))
  })
  updateHistory(() => {
    const pending = { ...outbox.dirty, ...outbox.resets, ...outbox.known }
    // The server may have had real answers for these, even if older ones.
    for (const id of Object.keys(known)) if (!(id in pending) && res.rows[id]) delete history[id]
    mergeRows(history, res.rows, pending)
  })
  if (res.lookups) mergeLookups(res.lookups, $state.snapshot(outbox.lookups))
  whole = true
  if (events.length || rounds.length) for (const f of onSynced) f()
  return true
}

export const generateSentences = (req: GenerateRequest) =>
  call<{ sentences: PracticeSentence[] }>('/api/ai/sentences', req).then((r) => r.sentences)
export const saveAnswer = (answer: MarkedAnswer) => call<{ ok: true }>('/api/sentences/answer', answer)
export const loadFailedSentences = (count: number) =>
  call<{ sentences: FailedSentence[] }>(`/api/ai/failed-sentences?count=${count}`).then((r) => r.sentences)
export const duelSentences = (req: DuelSentencesRequest) =>
  call<{ sentences: DuelSentence[] }>('/api/ai/duel', req).then((r) => r.sentences)
export const aiModels = () => call<AiModels>('/api/ai/models')
/** Null goes back to the standard model. */
export const chooseModel = (task: AiTask, model: string | null) => call<Pick<AiModels, 'chosen'>>('/api/ai/models', { [task]: model })
/** Empty takes them away. */
export const saveInstructions = (task: AiTask, text: string) => call<Pick<AiModels, 'instructions'>>('/api/ai/instructions', { [task]: text })
type Conversation = { conversation: PracticeConversation | null }
export const practiceConversation = () => call<Conversation>('/api/ai/conversation').then((r) => r.conversation)
export const freshConversation = () => call<Conversation>('/api/ai/conversation/fresh', {}).then((r) => r.conversation)
export const checkAnswer = (req: CheckRequest) => call<CheckResult>('/api/ai/check', req)

/** Adds what was finished today to what other devices did, and gets it all. */
export const sendDone = (done: DayDone) => call<DayDone>('/api/today', done)

export const searchJisho = (keyword: string, page = 1) => call<JishoPage>(`/api/jisho?${new URLSearchParams({ keyword, page: String(page) })}`)

/** Ids of the Anki cards that keep being failed, worst first. */
export const stuckCards = () => call<{ cards: number[] }>('/api/anki/stuck').then((r) => r.cards)

/** Wrong answers and duels of the last months, for the Mix-ups tab. */
export const mixupAnswers = () => call<{ answers: StudyEvent[] }>('/api/mixups').then((r) => r.answers)
/** Sends changes to the pairs you added, if any, and gets them all. */
export const changePairs = (changes: PairChange[]) => call<{ pairs: OwnPair[] }>('/api/mixups/pairs', { changes }).then((r) => r.pairs)

export const review = {
  status: () => call<ReviewStatus>('/api/review'),
  start: () => call<ReviewState>('/api/review/start', {}),
  /** Goes on with this many more new cards today. */
  more: (count: number) => call<ReviewState>('/api/review/more', { count }),
  answer: (s: ReviewState, grade: number) => call<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade }),
  undo: (s: ReviewState) => call<ReviewState>('/api/review/undo', { session: s.session, turn: s.turn }),
  finish: (s: ReviewState) => call<ReviewEnd>('/api/review/finish', { session: s.session }),
}

export const cardsApi = {
  state: () => call<CardsState>('/api/cards'),
  reviewFrom: (deck: string) => call<CardsState>('/api/cards/deck', { deck }),
  newPerDay: (deck: string, count: number) => call<CardsState>('/api/cards/new', { deck, count }),
  connect: (server: string, username: string, password: string) => call<CardsState>('/api/cards/sync/connect', { server, username, password }),
  disconnect: () => call<CardsState>('/api/cards/sync/disconnect', {}),
  /** `replace`: the copy that gives way when the two don't match. */
  sync: (replace?: 'here' | 'there') => call<CardsState>('/api/cards/sync', { replace }),
  /** Has the server get a deck from a link, so it doesn't go through this connection. Only starts it. */
  download: (link: string, schedule: boolean) => call<{ download: CardDownload }>('/api/cards/download', { link, schedule }).then((r) => r.download),
  /** The one under way or the last one, if that wasn't long ago. */
  downloading: () => call<{ download: CardDownload | null }>('/api/cards/download').then((r) => r.download),
  /** Not `fetch`, which can't say how much has been sent. `sent` goes from 0 to 1. */
  import: (file: File, { schedule, whole }: { schedule: boolean; whole: boolean }, sent: (part: number) => void) =>
    new Promise<CardImport>((resolve, reject) => {
      const req = new XMLHttpRequest()
      req.open('POST', `/api/cards/import?${whole ? 'whole' : schedule ? 'schedule' : ''}`)
      req.upload.onprogress = (e) => sent(e.loaded / e.total)
      req.onerror = () => reject(new Error("Can't reach the trainer's server."))
      req.onload = () => {
        let reply: (CardImport & { error?: string }) | null = null
        try {
          reply = JSON.parse(req.responseText)
        } catch {
          /* below */
        }
        if (req.status === 200 && reply) resolve(reply)
        // From a proxy in front of the server.
        else reject(new ServerError(req.status, reply?.error ?? (req.status === 413 ? 'The server takes no files this large.' : `The trainer's server answered ${req.status}.`)))
      }
      req.send(file)
    }),
}

/** Stories written beforehand. */
export const premade = {
  state: () => call<PremadeState>('/api/stories'),
  open: (req: PremadeRequest) => call<StoryEpisode>('/api/stories/open', req),
  read: (id: string) => call<PremadeState>('/api/stories/read', { id }),
}

export const story = {
  state: () => call<StoryState>('/api/story'),
  /** Starts writing; `state` tells when it's done. */
  write: (req: StoryRequest) => call<StoryState>('/api/story', req),
  /** Writes the episode of this day and all later ones again. */
  rewrite: (from: string, req: StoryRequest) => call<StoryState>('/api/story/rewrite', { ...req, from }),
  steer: (steer: StorySteer) => call<StoryState>('/api/story/steer', steer),
  reply: (day: string, text: string) => call<StoryEpisode>('/api/story/reply', { day, text }),
  episode: (day: string) => call<StoryEpisode>(`/api/story/episode?day=${day}`),
}

export const tutor = {
  ask: (day: string, q: TutorQuestion) => call<{ ok: true }>('/api/story/chat', { day, ...q }),
  stop: (day: string) => call<{ ok: true }>('/api/story/chat/stop', { day }),
  /** Tells what is in the chat about an episode, now and as it changes, until the returned function is called. */
  follow(day: string, to: { chat: (chat: TutorChat) => void; text: (id: string, text: string) => void; connected: (on: boolean) => void }): () => void {
    let source: EventSource
    let timer: ReturnType<typeof setTimeout> | undefined
    const open = () => {
      source = new EventSource(`/api/story/chat?day=${day}`)
      source.onmessage = (e) => {
        const event = JSON.parse(e.data) as TutorEvent
        to.connected(true)
        if ('chat' in event) to.chat(event.chat)
        else to.text(event.id, event.text)
      }
      source.onerror = () => {
        to.connected(false)
        // It tries again by itself after a lost connection, but not after an error reply. That could be a login that ended.
        if (source.readyState !== EventSource.CLOSED) return
        void call('/api/story').catch(() => {})
        timer = setTimeout(open, 5000)
      }
    }
    open()
    return () => {
      clearTimeout(timer)
      source.close()
    }
  },
}

export const progressApi = {
  /** `reviewed`: cards were just reviewed here, so look at Anki's log again. */
  state: (reviewed = false) => call<ProgressState>(`/api/progress${reviewed ? '?reviewed' : ''}`),
  goal: (goal: number) => call<{ goal: number }>('/api/progress/goal', { goal }),
}

export const voiceApi = {
  state: () => call<VoiceState>('/api/voice'),
  save: (s: VoiceChange) => call<VoiceState>('/api/voice/settings', s),
  /** What was asked for with `ahead` is needed now. */
  hurry: (req: VoiceRequest) => call<{ ok: true }>('/api/voice/hurry', req),
  ahead: (requests: VoiceRequest[]) => call<{ ok: true }>('/api/voice/ahead', { requests }),
  async speak(req: VoiceRequest, signal: AbortSignal): Promise<Blob> {
    const res = await fetch('/api/voice/speak', { method: 'POST', body: JSON.stringify(req), signal })
    if (res.status === 401) server.loginNeeded = true
    if (!res.ok) throw new ServerError(res.status, (await res.json().catch(() => null))?.error ?? `The trainer's server answered ${res.status}.`)
    return res.blob()
  },
}

/** Only for the owner. */
export const members = {
  list: () => call<{ members: Member[] }>('/api/members'),
  /** Ends all their logins. */
  logOut: (id: string) => call<{ members: Member[] }>('/api/members/logout', { id }),
}

export async function logout({ everywhere = false } = {}): Promise<void> {
  await call(`/auth/logout${everywhere ? '?everywhere' : ''}`, {})
  location.reload()
}
