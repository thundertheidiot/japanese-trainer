import type {
  AiModels, AiTask, PracticeConversation, CheckRequest, CheckResult, GenerateRequest, HistoryRow, PracticeSentence, ReviewState, ReviewStatus, ServerConfig, StoryEpisode, StoryRequest, StoryState, StorySteer, TutorChat, TutorEvent, TutorQuestion,
  ProgressState, StudyEvent, SyncRequest, SyncResponse, VoiceChange, VoiceRequest, VoiceState,
} from '../../server/types'
import { history, updateHistory } from './history.svelte'
import { outbox, updateOutbox } from './outbox.svelte'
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
  loginNeeded: false,
})

/** An error reply from the server. */
export class ServerError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) })
  } catch {
    throw new Error("Can't reach the trainer's server.")
  }
  const data = await res.json().catch(() => null)
  if (res.status === 401) server.loginNeeded = true
  if (!res.ok || !data) throw new ServerError(res.status, data?.error ?? `The trainer's server answered ${res.status}.`)
  return data as T
}

/** Resolves once we know whether there is a server. A static host answers this path with a 404 or a page. */
export const serverReady: Promise<void> = call<ServerConfig>('/api/config').then(
  (c) => {
    if (c.app !== 'japanese-trainer') return
    server.online = true
    server.ai = c.ai
    server.tutor = !!c.tutor
    server.voice = !!c.voice
    server.reviewDeck = c.reviewDeck
    server.hasLogin = !!c.login
    server.user = c.login?.user ?? null
    server.loginNeeded = server.hasLogin && !server.user
  },
  () => {},
)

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

async function exchange(): Promise<void> {
  await serverReady
  if (!server.online || server.loginNeeded) return
  if (!outbox.seeded)
    updateOutbox(() => {
      for (const [id, s] of Object.entries(history)) if (!(id in outbox.known)) outbox.dirty[id] ??= s.last
      outbox.seeded = true
    })
  const dirty = { ...$state.snapshot(outbox.dirty) }
  const resets = { ...$state.snapshot(outbox.resets) }
  const known = { ...$state.snapshot(outbox.known) }
  const events = $state.snapshot(outbox.events)
  const rounds = $state.snapshot(outbox.rounds)
  const rows: SyncRequest['rows'] = {}
  for (const [id, last] of Object.entries(dirty)) rows[id] = { last, stat: $state.snapshot(history[id]) ?? null }
  try {
    const res = await call<SyncResponse>('/api/sync', { resets, rows, known, events, rounds } satisfies SyncRequest)
    updateOutbox(() => {
      // Keep whatever was answered while the request was under way.
      for (const [id, at] of Object.entries(dirty)) if (outbox.dirty[id] === at) delete outbox.dirty[id]
      for (const [id, at] of Object.entries(resets)) if (outbox.resets[id] === at) delete outbox.resets[id]
      for (const [id, at] of Object.entries(known)) if (outbox.known[id] === at) delete outbox.known[id]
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
    server.syncError = ''
    if (events.length || rounds.length) for (const f of onSynced) f()
  } catch (e) {
    server.syncError = e instanceof Error ? e.message : String(e)
  }
}

export const generateSentences = (req: GenerateRequest) =>
  call<{ sentences: PracticeSentence[] }>('/api/ai/sentences', req).then((r) => r.sentences)
export const aiModels = () => call<AiModels>('/api/ai/models')
/** Null goes back to the standard model. */
export const chooseModel = (task: AiTask, model: string | null) => call<Pick<AiModels, 'chosen'>>('/api/ai/models', { [task]: model })
/** Empty takes them away. */
export const saveInstructions = (task: AiTask, text: string) => call<Pick<AiModels, 'instructions'>>('/api/ai/instructions', { [task]: text })
type Conversation = { conversation: PracticeConversation | null }
export const practiceConversation = () => call<Conversation>('/api/ai/conversation').then((r) => r.conversation)
export const freshConversation = () => call<Conversation>('/api/ai/conversation/fresh', {}).then((r) => r.conversation)
export const checkAnswer = (req: CheckRequest) => call<CheckResult>('/api/ai/check', req)

/** Wrong answers and duels of the last months, for the Mix-ups tab. */
export const mixupAnswers = () => call<{ answers: StudyEvent[] }>('/api/mixups').then((r) => r.answers)

export const review = {
  status: () => call<ReviewStatus>('/api/review'),
  start: () => call<ReviewState>('/api/review/start', {}),
  answer: (s: ReviewState, grade: number) => call<ReviewState>('/api/review/answer', { session: s.session, turn: s.turn, grade }),
  undo: (s: ReviewState) => call<ReviewState>('/api/review/undo', { session: s.session, turn: s.turn }),
  finish: (s: ReviewState) => call<ReviewStatus>('/api/review/finish', { session: s.session }),
}

export const story = {
  state: () => call<StoryState>('/api/story'),
  /** Starts writing; `state` tells when it's done. */
  write: (req: StoryRequest) => call<StoryState>('/api/story', req),
  steer: (steer: StorySteer) => call<StoryState>('/api/story/steer', steer),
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
  async speak(req: VoiceRequest, signal: AbortSignal): Promise<Blob> {
    const res = await fetch('/api/voice/speak', { method: 'POST', body: JSON.stringify(req), signal })
    if (res.status === 401) server.loginNeeded = true
    if (!res.ok) throw new ServerError(res.status, (await res.json().catch(() => null))?.error ?? `The trainer's server answered ${res.status}.`)
    return res.blob()
  },
}

export async function logout(): Promise<void> {
  await call('/auth/logout', {})
  location.reload()
}
