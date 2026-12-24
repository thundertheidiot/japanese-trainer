import { applyPairChanges } from './pairs.ts'
import type { Store } from './store.ts'
import type { OwnPair, PairChange, PairWord, StudyEvent } from './types.ts'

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

const SETTING = 'mixup-pairs'
const MAX_TEXT = 500

/** Only what belongs there, or null. */
function cleanWord(w: Partial<PairWord> | undefined): PairWord | null {
  const text = (v: unknown) => (typeof v === 'string' && v && v.length <= MAX_TEXT ? v : undefined)
  const [id, prompt] = [text(w?.id), text(w?.prompt)]
  return id && prompt ? { id, prompt, reading: text(w?.reading), meaning: text(w?.meaning) } : null
}

function cleanPair(p: Partial<OwnPair> | undefined): OwnPair | null {
  const [a, b] = [cleanWord(p?.a), cleanWord(p?.b)]
  return a && b && a.id !== b.id ? { a, b } : null
}

/** Makes a device's changes to the learner's own pairs and returns them all. What makes no sense is skipped: refused, it would be sent forever. */
export function changePairs(store: Store, changes: unknown[]): OwnPair[] {
  const good = changes.flatMap((c): PairChange[] => {
    const { add, remove } = (c ?? {}) as { add?: OwnPair; remove?: OwnPair }
    const pair = cleanPair(add ?? remove)
    return pair ? [{ uid: '', ...(add ? { add: pair } : { remove: pair }) }] : []
  })
  const pairs = store.setting<OwnPair[]>(SETTING) ?? []
  if (!good.length) return pairs
  const changed = applyPairChanges(pairs, good)
  store.setSetting(SETTING, changed)
  return changed
}
