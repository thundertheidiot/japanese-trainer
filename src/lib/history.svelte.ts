import { persisted } from './persisted.svelte'
import type { QuizResult } from './quiz/types'

/**
 * Per-item study history across sessions: a small Leitner-style spaced-repetition schedule.
 * Keyed by QuizItem id, so it covers every source (kana, vocab, …) and every mode.
 */
export interface ItemStat {
  /** 0 = learning; each first-try success on a due item moves it up a box (longer interval). */
  box: number
  /** When it should next be reviewed (ms epoch). */
  due: number
  seen: number
  misses: number
  /** Last time it was answered (ms epoch). */
  last: number
}

export type ItemStatus = 'new' | 'due' | 'learning' | 'known'

const DAY = 24 * 60 * 60 * 1000
/** Days until the next review after reaching box N (index = box). */
const INTERVAL_DAYS = [0, 1, 2, 4, 8, 16, 32, 64, 128]
const MAX_BOX = INTERVAL_DAYS.length - 1
/** Boxes at or above this (a week or more between reviews) count as known. */
export const KNOWN_BOX = 4

export const history = persisted<Record<string, ItemStat>>('japanese:history:v1', {})

/** Fold one finished run into the history. */
export function recordRun(result: QuizResult, now = Date.now()): void {
  for (const { item, attempts, firstTry } of result.items) {
    if (!attempts.length) continue
    const s = (history[item.id] ??= { box: 0, due: 0, seen: 0, misses: 0, last: 0 })
    s.seen++
    s.last = now
    if (firstTry) {
      // Reviewing early (not yet due) doesn't stretch the interval further.
      if (s.due <= now) {
        s.box = Math.min(s.box + 1, MAX_BOX)
        s.due = now + INTERVAL_DAYS[s.box] * DAY
      }
    } else {
      s.misses++
      s.box = Math.max(0, s.box - 2)
      s.due = now
    }
  }
}

export function statusOf(id: string, now = Date.now()): ItemStatus {
  const s = history[id]
  if (!s) return 'new'
  if (s.due <= now) return 'due'
  return s.box >= KNOWN_BOX ? 'known' : 'learning'
}

export function resetHistory(ids?: Iterable<string>): void {
  for (const id of ids ?? Object.keys(history)) delete history[id]
}
