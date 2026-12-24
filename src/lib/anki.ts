/**
 * Minimal AnkiConnect client (https://foosoft.net/projects/anki-connect/, API version 6).
 * Talks to the trainer's server when there is one (see `ankiUrl` in server.svelte.ts).
 * Read-only: the trainer only looks cards up, it never changes the collection.
 */

export const DEFAULT_ANKI_URL = 'http://127.0.0.1:8765'

export class AnkiError extends Error {}

export async function invoke<T>(url: string, action: string, params: Record<string, unknown> = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', body: JSON.stringify({ action, version: 6, params }) })
  } catch {
    throw new AnkiError(
      url.startsWith('/')
        ? "Can't reach the trainer's server, which has your cards."
        : `Can't reach your cards: there is no connection to the trainer's server, and no AnkiConnect at ${url} that allows this page (webCorsOriginList). Kana and Vocabulary work without them.`,
    )
  }
  const body = (await res.json()) as { result: T; error: string | null }
  if (body.error) throw new AnkiError(body.error)
  return body.result
}

export interface AnkiNote {
  noteId: number
  modelName: string
  tags: string[]
  fields: Record<string, { value: string; order: number }>
}

/**
 * Asks Anki to allow this page if its origin isn't trusted yet (Anki shows a dialog).
 * Older AnkiConnect versions don't know the action; then there's nothing to ask.
 */
export async function requestPermission(url: string): Promise<boolean> {
  try {
    const r = await invoke<{ permission: 'granted' | 'denied' }>(url, 'requestPermission')
    return r.permission === 'granted'
  } catch (e) {
    if (e instanceof AnkiError && /unsupported action/i.test(e.message)) return true
    throw e
  }
}

export const deckNames = (url: string) => invoke<string[]>(url, 'deckNames')

/** Notes matching an Anki search, fetched in chunks so huge decks don't time out. */
export async function findNotes(url: string, query: string): Promise<AnkiNote[]> {
  const ids = await invoke<number[]>(url, 'findNotes', { query })
  const notes: AnkiNote[] = []
  for (let i = 0; i < ids.length; i += 500)
    notes.push(...(await invoke<AnkiNote[]>(url, 'notesInfo', { notes: ids.slice(i, i + 500) })))
  return notes
}

export const countCards = (url: string, query: string) => invoke<number[]>(url, 'findCards', { query }).then((ids) => ids.length)

export interface SyncStatus {
  /** ms epoch; 0 = never. */
  lastSync: number
  error: string | null
}

/** Has the headless Anki (anki/bridge.py) fetch new reviews. Null when talking to a regular Anki, which holds them already. */
export async function syncAnki(url: string): Promise<SyncStatus | null> {
  try {
    await invoke<SyncStatus>(url, 'syncStatus')
  } catch (e) {
    if (e instanceof AnkiError && /unsupported action/i.test(e.message)) return null
    throw e
  }
  return invoke<SyncStatus>(url, 'sync')
}
