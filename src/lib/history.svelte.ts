import { afterAnswer } from '../../server/schedule'
import type { ItemStat as SharedStat } from '../../server/types'
import { outbox, queueEvent } from './outbox.svelte'
import { persisted } from './persisted.svelte'
import { isCorrect } from './quiz/answer'
import type { QuizItem, QuizResult } from './quiz/types'

/**
 * Per-item study history across sessions: a small Leitner-style spaced-repetition schedule.
 * Keyed by QuizItem id, so it covers every source (kana, vocab, …) and every mode.
 *
 * box:  0 = learning; each first-try success on a due item moves it up a box (longer interval).
 * due:  when it should next be reviewed (ms epoch).
 * last: when it was last answered (ms epoch).
 */
export type ItemStat = SharedStat

export type ItemStatus = 'new' | 'due' | 'learning' | 'known'

/** Boxes at or above this (a week or more between reviews) count as known. */
export const KNOWN_BOX = 4

export const history = persisted<Record<string, ItemStat>>('japanese:history:v1', {}, true)

/** Fold one finished run into the history. `choices` = attempts are picked meanings, not typed readings. */
export function recordRun(result: QuizResult, now = Date.now(), mode = 'single', choices = false): void {
  for (const { item, attempts, firstTry } of result.items) {
    if (!attempts.length) continue
    const wrong = attempts.filter((a) => a && (choices ? a !== item.meaning : !isCorrect(item, a)))
    recordAnswer(item, firstTry, { now, mode, wrong })
  }
}

/** Fold one answer into the history and queue it for the server. */
export function recordAnswer(
  item: Pick<QuizItem, 'id' | 'prompt' | 'reading' | 'meaning'>,
  correct: boolean,
  { now = Date.now(), mode, wrong = [] }: { now?: number; mode: string; wrong?: string[] },
): void {
  history[item.id] = afterAnswer(history[item.id], correct, now)
  outbox.dirty[item.id] = now
  queueEvent({ at: now, itemId: item.id, prompt: item.prompt, reading: item.reading, meaning: item.meaning, mode, correct, wrong })
}

export function statusOf(id: string, now = Date.now()): ItemStatus {
  const s = history[id]
  if (!s) return 'new'
  if (s.due <= now) return 'due'
  return s.box >= KNOWN_BOX ? 'known' : 'learning'
}

export function resetHistory(ids?: Iterable<string>): void {
  const now = Date.now()
  for (const id of ids ?? Object.keys(history)) {
    if (!history[id]) continue
    delete history[id]
    delete outbox.dirty[id]
    outbox.resets[id] = now
  }
}
