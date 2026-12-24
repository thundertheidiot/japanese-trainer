import type { Store } from './store.ts'
import type { StudyEvent } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
/** Older mix-ups say little about today. */
const WINDOW_DAYS = 180

/** Wrong answers, and every duel answer, oldest first: what the app builds its map of mix-ups from. */
export function mixupAnswers(store: Store, now = Date.now()): StudyEvent[] {
  return store
    .all(
      `SELECT uid, at, item_id AS itemId, prompt, reading, meaning, mode, correct, wrong, against FROM events
       WHERE at >= ? AND (mode = 'duel' OR (correct = 0 AND wrong != '[]')) ORDER BY at, uid`,
      now - WINDOW_DAYS * DAY,
    )
    .map((r) => ({ ...r, correct: !!r.correct, wrong: JSON.parse(r.wrong as string) }) as StudyEvent)
}
