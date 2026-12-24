import { randomBytes } from 'node:crypto'

/**
 * Client for albedo's daemon, which runs agent sessions. Its token lets whoever has it run commands as the
 * user the daemon runs as, so it never leaves this server. See docs/http-api-workflows.md in albedo's repository.
 */
export interface AlbedoOptions {
  /** http://127.0.0.1:4320 */
  url: string
  token: string
}

export class AlbedoError extends Error {
  /** albedo's name for what went wrong, or empty when it couldn't be reached. */
  code: string
  constructor(message: string, code = '') {
    super(message)
    this.code = code
  }
}
/** The session was deleted, or never existed. */
export const isGone = (e: unknown): boolean => e instanceof AlbedoError && (e.code === 'session_not_found' || e.code === 'session_deleted')

export interface HistoryEntry {
  id: string
  position: number
  kind: string
  turn_id: string | null
  content: { kind: string; text?: string }[]
  content_complete: boolean
}
interface History {
  items: HistoryEntry[]
  /** Why turns failed, by their id. */
  turn_outcomes?: Record<string, { code: string; detail: string }>
}
interface Snapshot {
  status: { phase: string }
  pending_inputs: unknown[]
  active_output: { message_id: string; kind: string; text: string | null }[]
  history: History
}
interface Batch {
  events: { type: string; data: Record<string, any> }[]
  /** Comes with a reset, and replaces everything known so far. */
  snapshot?: Snapshot
}

export interface NewSession {
  name: string
  /** An empty directory, so the session doesn't pick up some project's instructions. */
  workspace: string
  profile: string
  model: string
  system: string
  /** The only MCP servers it gets. */
  mcp: string[]
}

/** What a session looks like while it's being followed. */
export interface SessionView {
  entries: HistoryEntry[]
  /** Text being written, not in `entries` yet. */
  live: { id: string; text: string }[]
  busy: boolean
  /** Why the latest turn failed, or empty. */
  error: string
}
export interface Follower {
  /** Everything changed, or may have. */
  view: (view: SessionView) => void
  /** More text at the end of a live message. */
  text: (id: string, text: string) => void
}

const TIMEOUT = 15_000
const HISTORY = 200
/** The daemon says something at least every 15 seconds. */
const SILENCE = 45_000
/** Longest wait before connecting again. */
const MAX_WAIT = 15_000
/** Keeps an agent out of everything but the python tool every session has. Compaction stays, for long chats. */
const KEEP = new Set(['mcp', 'rolling'])

/** An id with the time in front (UUIDv7). albedo refuses ones that are far off its own clock. */
export function newId(now = Date.now()): string {
  const b = randomBytes(16)
  b.writeUIntBE(now, 0, 6)
  b[6] = (b[6] & 0x0f) | 0x70
  b[8] = (b[8] & 0x3f) | 0x80
  return b.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-')
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

export class Albedo {
  #url: string
  #token: string

  constructor({ url, token }: AlbedoOptions) {
    this.#url = url.replace(/\/+$/, '')
    this.#token = token
  }

  async #call<T>(method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<{ data: T; etag: string }> {
    let status = 0
    let text = ''
    let etag = ''
    try {
      const res = await fetch(this.#url + path, {
        method,
        headers: { authorization: `Bearer ${this.#token}`, ...(body && { 'content-type': 'application/json' }), ...headers },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
      })
      status = res.status
      etag = res.headers.get('etag') ?? ''
      text = await res.text()
    } catch (e) {
      throw new AlbedoError(`Can't reach albedo: ${reason(e)}`)
    }
    let data: any = null
    try {
      data = JSON.parse(text)
    } catch {
      /* below */
    }
    if (status >= 400 || !data) throw new AlbedoError(`albedo answered ${status}: ${data?.detail ?? text.slice(0, 200)}`, data?.code ?? 'unknown')
    return { data, etag }
  }

  /** Starts a session that has nothing but its instructions, the python tool and some MCP servers. */
  async create(s: NewSession): Promise<string> {
    const id = newId()
    const { data } = await this.#call<{ effective_selection: Record<'extensions' | 'mcp', Record<string, boolean>> }>(
      'PUT',
      `/sessions/${id}`,
      { kind: 'new', workspace: s.workspace, name: s.name, provider_profile: s.profile, model: s.model, prompts: { system: s.system } },
      { 'if-none-match': '*' },
    )
    // Off by what is there and not by name, so what a later albedo adds is off as well. Skills and instruction
    // files come from extensions, and go with them.
    const providers = await this.#providers(id)
    const extensions = Object.keys(data.effective_selection.extensions).filter((e) => !providers.has(e)).map((e) => [e, KEEP.has(e)])
    const mcp = Object.keys(data.effective_selection.mcp).map((m) => [m, s.mcp.includes(m)])
    await this.#configure(id, { selection: { extensions: Object.fromEntries(extensions), mcp: Object.fromEntries(mcp) } })
    return id
  }

  /** Extensions that reach models, which a session can't do without. */
  async #providers(id: string): Promise<Set<string>> {
    const found = new Set<string>()
    let next: string | null = null
    do {
      const { data }: { data: { discovery: { candidates: { id: string; extension?: { shelf: string } | null }[]; next: string | null } | null } } =
        await this.#call('GET', `/sessions/${id}/catalog${next ? `?next=${encodeURIComponent(next)}` : ''}`)
      if (!data.discovery) throw new AlbedoError("albedo couldn't say which extensions it has", 'unknown')
      for (const c of data.discovery.candidates) if (c.extension?.shelf === 'providers') found.add(c.id)
      next = data.discovery.next
    } while (next)
    return found
  }

  async #configure(id: string, patch: object): Promise<void> {
    const { etag } = await this.#call('GET', `/sessions/${id}/configuration`)
    await this.#call('PATCH', `/sessions/${id}/configuration`, patch, { 'if-match': etag, 'content-type': 'application/merge-patch+json' })
  }

  /** Only possible between turns. */
  setModel(id: string, profile: string, model: string): Promise<void> {
    return this.#configure(id, { provider_profile: profile, model })
  }

  /** Returns once the message is stored; the answer comes later, to those who follow. */
  async send(id: string, text: string): Promise<void> {
    const put = (input: string) => this.#call('PUT', `/sessions/${id}/inputs/${input}`, { kind: 'message', text })
    const input = newId()
    try {
      await put(input)
    } catch (e) {
      // It may have arrived all the same. With the same id it counts once.
      if (!(e instanceof AlbedoError) || e.code) throw e
      await put(input)
    }
  }

  /** Stops what runs now, and drops what waits. */
  async interrupt(id: string): Promise<void> {
    await this.#call('POST', `/sessions/${id}/interrupt`, {})
  }

  async #history(id: string): Promise<History> {
    return (await this.#call<History>('GET', `/sessions/${id}/history?limit=${HISTORY}`)).data
  }

  /**
   * Tells what happens in a session until `signal` ends it, over dropped connections and restarts of the
   * daemon. Every connection starts with a snapshot, so there is no position to keep. Throws when the session is gone.
   */
  async follow(id: string, to: Follower, signal: AbortSignal): Promise<void> {
    let wait = 0
    while (!signal.aborted) {
      const started = await this.#watch(id, to, signal)
      if (signal.aborted) return
      wait = started ? 250 : Math.min(MAX_WAIT, Math.max(250, wait * 2))
      await new Promise<void>((r) => {
        const done = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', done)
          r()
        }
        const timer = setTimeout(done, wait)
        signal.addEventListener('abort', done)
      })
      // A socket doesn't say why it was refused.
      if (!signal.aborted)
        await this.#call('GET', `/sessions/${id}/configuration`).catch((e) => {
          if (isGone(e)) throw e
        })
    }
  }

  /** One connection. Resolves when it ends, with whether it got as far as a snapshot. */
  #watch(id: string, to: Follower, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new WebSocket(`${this.#url.replace(/^http/, 'ws')}/events`, { headers: { authorization: `Bearer ${this.#token}` } })
      const view: SessionView = { entries: [], live: [], busy: false, error: '' }
      let started = false
      let ended = false
      let silence: NodeJS.Timeout
      /** Batches are worked through one at a time, as some need the history read. */
      let work = Promise.resolve()

      const end = () => {
        if (ended) return
        ended = true
        clearTimeout(silence)
        signal.removeEventListener('abort', end)
        socket.close()
        resolve(started)
      }
      const heard = () => {
        clearTimeout(silence)
        silence = setTimeout(end, SILENCE)
      }
      const tell = () => to.view({ ...view, live: view.live.map((l) => ({ ...l })) })

      const apply = async (batch: Batch) => {
        const { snapshot } = batch
        if (snapshot) {
          view.live = snapshot.active_output.flatMap((o) => (o.kind === 'text' && o.text ? [{ id: o.message_id, text: o.text }] : []))
          view.busy = snapshot.status.phase !== 'idle' || snapshot.pending_inputs.length > 0
          take(snapshot.history)
          started = true
        }
        let changed = !!snapshot
        let reread = false
        for (const { type, data } of batch.events) {
          if (type === 'failure') return end()
          if (type === 'text') {
            const last = view.live.find((l) => l.id === data.message_id)
            if (last) last.text += data.text
            else view.live.push({ id: data.message_id, text: data.text })
            // What is told in full anyway doesn't need this too.
            if (!changed && !reread) to.text(data.message_id, data.text)
          } else if (type === 'status') {
            view.busy = data.phase !== 'idle'
            changed = true
          } else if (type === 'message' || type === 'committed') {
            // Streamed text is provisional: what counts is in the history.
            const replaced = new Set<string>(data.replaces_live_ids)
            view.live = data.replaces_all_live ? [] : view.live.filter((l) => !replaced.has(l.id))
            reread = true
          } else if (type === 'turn_completed') {
            view.live = []
            reread = true
          }
        }
        if (reread) take(await this.#history(id))
        if ((changed || reread) && !ended) tell()
      }
      const take = (h: History) => {
        view.entries = h.items
        const turn = h.items.at(-1)?.turn_id
        view.error = (turn && h.turn_outcomes?.[turn]?.detail) || ''
      }

      signal.addEventListener('abort', end)
      socket.onopen = () => socket.send(JSON.stringify({ key: 'chat', type: 'session', session_id: id, tail: HISTORY }))
      socket.onerror = end
      socket.onclose = end
      socket.onmessage = ({ data }) => {
        heard()
        const frame = JSON.parse(String(data)) as { batch?: Batch; end?: boolean; failure?: unknown }
        if (frame.batch) {
          const { batch } = frame
          work = work.then(() => (ended ? undefined : apply(batch))).catch(end)
        } else if (frame.end || frame.failure) work = work.then(end)
      }
      heard()
      if (signal.aborted) end()
    })
  }
}
