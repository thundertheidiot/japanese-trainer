import type {
  CheckRequest, CheckResult, GenerateRequest, HistoryRow, PracticeSentence, ServerConfig, SyncRequest, SyncResponse,
} from '../../server/types'
import { history } from './history.svelte'
import { outbox } from './outbox.svelte'
import { settings } from './settings.svelte'

/** The trainer's own server (server/). The app also works without it, minus syncing and AI. */
export const server = $state({ online: false, ai: null as string | null, syncError: '' })

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) })
  } catch {
    throw new Error("Can't reach the trainer's server.")
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error ?? `The trainer's server answered ${res.status}.`)
  return data as T
}

/** Resolves once we know whether there is a server. A static host answers this path with a 404 or a page. */
export const serverReady: Promise<void> = call<ServerConfig>('/api/config').then(
  (c) => {
    if (c.app !== 'japanese-trainer') return
    server.online = true
    server.ai = c.ai
  },
  () => {},
)

/** Where to reach AnkiConnect: through the server when there is one, else straight from this browser. */
export async function ankiUrl(): Promise<string> {
  await serverReady
  return server.online ? '/api/anki' : settings.anki.url
}

/** Fold the server's rows into `local`. Newer answers win; `pending` changes haven't been sent yet. */
export function mergeRows(local: typeof history, rows: Record<string, HistoryRow>, pending: Record<string, number>): void {
  for (const [id, row] of Object.entries(rows)) {
    if (row.last <= Math.max(local[id]?.last ?? 0, pending[id] ?? 0)) continue
    if (row.stat) local[id] = row.stat
    else delete local[id]
  }
}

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
  if (!server.online) return
  if (!outbox.seeded) {
    for (const [id, s] of Object.entries(history)) outbox.dirty[id] ??= s.last
    outbox.seeded = true
  }
  const dirty = { ...$state.snapshot(outbox.dirty) }
  const events = $state.snapshot(outbox.events)
  const rows: SyncRequest['rows'] = {}
  for (const [id, last] of Object.entries(dirty)) rows[id] = { last, stat: $state.snapshot(history[id]) ?? null }
  try {
    const res = await call<SyncResponse>('/api/sync', { rows, events } satisfies SyncRequest)
    // Keep whatever was answered while the request was under way.
    for (const [id, at] of Object.entries(dirty)) if (outbox.dirty[id] === at) delete outbox.dirty[id]
    const sent = new Set(events.map((e) => e.uid))
    outbox.events = outbox.events.filter((e) => !sent.has(e.uid))
    mergeRows(history, res.rows, outbox.dirty)
    server.syncError = ''
  } catch (e) {
    server.syncError = e instanceof Error ? e.message : String(e)
  }
}

export const generateSentences = (req: GenerateRequest) =>
  call<{ sentences: PracticeSentence[] }>('/api/ai/sentences', req).then((r) => r.sentences)
export const checkAnswer = (req: CheckRequest) => call<CheckResult>('/api/ai/check', req)
