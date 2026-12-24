import { ankiUrl } from '../lib/server.svelte'
import { kanaWords, loadStudied, type Word } from './words'

/** Cards change little within a session. */
const KEEP_MS = 10 * 60 * 1000

class Known {
  /** Every kana and studied word, for drills to say what a wrong answer belongs to. */
  words = $state.raw<Word[]>(kanaWords)
}
export const known = new Known()

let loadedAt = -Infinity
let loading: Promise<void> | null = null

/** Looks the studied words up, unless that was done lately. Without Anki, only kana are known. */
export function knowWords(now = Date.now()): Promise<void> {
  if (now - loadedAt < KEEP_MS) return Promise.resolve()
  return (loading ??= load(now).finally(() => (loading = null)))
}

async function load(now: number): Promise<void> {
  try {
    known.words = [...kanaWords, ...(await loadStudied(await ankiUrl())).words]
    loadedAt = now
  } catch {
    // The next one to ask tries again.
  }
}
