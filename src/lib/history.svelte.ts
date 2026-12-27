import { afterAnswer, KNOWN_BOX, skillId, SKILLS, splitSkill, type Skill } from '../../server/schedule'
import type { ItemStat as SharedStat } from '../../server/types'
import { forgetLookups, lookups } from './lookups.svelte'
import { outbox, queueEvent, updateOutbox } from './outbox.svelte'
import { sharedState } from './persisted.svelte'
import type { QuizItem, QuizResult } from './quiz/types'

/**
 * Per-item study history across sessions: a small Leitner-style spaced-repetition schedule.
 * Keyed by QuizItem id plus the skill that was tested (`skillId`), so knowing how a word is read
 * says nothing about knowing what it means. Covers every source (kana, vocab, …).
 *
 * box:  0 = learning; each first-try success on a due item moves it up a box (longer interval).
 * due:  when it should next be reviewed (ms epoch).
 * last: when it was last answered (ms epoch).
 */
export type ItemStat = SharedStat

export type ItemStatus = 'new' | 'due' | 'learning' | 'known'

export { KNOWN_BOX }

const store = sharedState<Record<string, ItemStat>>('japanese:history:v1', {})
export const history = store.state
/** Change the history only in here. */
export const updateHistory = store.update
/** Takes over what other tabs just stored. */
export const refreshHistory = store.refresh

/** Fold one finished run into the history of the skill it tested. */
export function recordRun(result: QuizResult, now = Date.now(), mode = 'single', skill: Skill = 'reading'): void {
  for (const { item, attempts, wrong, firstTry } of result.items) {
    if (attempts.length) recordAnswer({ ...item, id: skillId(item.id, skill) }, firstTry, { now, mode, wrong })
  }
}

/** Fold one answer into the history and queue it for the server. `item.id` includes the skill (`skillId`). */
export function recordAnswer(
  item: Pick<QuizItem, 'id' | 'prompt' | 'reading' | 'meaning'>,
  correct: boolean,
  { now = Date.now(), mode, wrong = [], against }: { now?: number; mode: string; wrong?: string[]; against?: string },
): void {
  updateHistory(() => {
    history[item.id] = afterAnswer(history[item.id], correct, now)
  })
  queueEvent({ at: now, itemId: item.id, prompt: item.prompt, reading: item.reading, meaning: item.meaning, mode, correct, wrong, against })
}

/** `id` includes the skill, as everywhere in the history. */
export function statusOf(id: string, now = Date.now()): ItemStatus {
  const s = history[id]
  if (!s) return 'new'
  if (s.due <= now) return 'due'
  return s.box >= KNOWN_BOX ? 'known' : 'learning'
}

/** Forgets items in every skill, also ones only another device knows about yet. */
export function resetHistory(ids?: Iterable<string>): void {
  const now = Date.now()
  const base = (id: string) => splitSkill(id).id
  const have = new Set([...Object.keys(history).map(base), ...lookups.list.map((l) => l.id)])
  const items = new Set([...(ids ?? have)].map(base).filter((id) => have.has(id)))
  const gone = [...items].flatMap((id) => (id.startsWith('grammar:') ? [id, skillId(id, 'production')] : SKILLS.map((s) => skillId(id, s))))
  updateHistory(() => {
    for (const id of gone) delete history[id]
  })
  forgetLookups(items)
  updateOutbox(() => {
    for (const [key, l] of Object.entries(outbox.lookups)) if (items.has(l.id)) delete outbox.lookups[key]
    for (const id of gone) {
      delete outbox.dirty[id]
      delete outbox.known[id]
      outbox.resets[id] = now
    }
  })
}
