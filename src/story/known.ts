import { afterMarkedKnown, grammarItemId } from '../../server/grammar'
import { KNOWN_BOX } from '../../server/schedule'
import { history, updateHistory } from '../lib/history.svelte'
import { updateOutbox, outbox } from '../lib/outbox.svelte'
import { syncHistory } from '../lib/server.svelte'

/** Whether a point counts as known, by answers or because you said so. It may be due for a check. */
export const isKnown = (id: string): boolean => (history[grammarItemId(id)]?.box ?? 0) >= KNOWN_BOX

/**
 * Says which points you know (true) or don't after all (false). Known ones don't hold up new grammar, and are
 * checked a week or more later. The others start over, as if never met. No answer is recorded, since none was given.
 */
export function setKnown(changes: Record<string, boolean>, now = Date.now()): void {
  const changed = Object.entries(changes).filter(([id, known]) => known !== isKnown(id)).map(([id, known]) => ({ key: grammarItemId(id), known }))
  if (!changed.length) return
  updateHistory(() => {
    for (const { key, known } of changed) {
      if (known) history[key] = afterMarkedKnown(history[key], key, now)
      else delete history[key]
    }
  })
  updateOutbox(() => {
    for (const { key, known } of changed) {
      if (known) outbox.known[key] = now
      else {
        // Not resetHistory: what Build knows about the point has a schedule of its own.
        delete outbox.dirty[key]
        delete outbox.known[key]
        outbox.resets[key] = now
      }
    }
  })
  void syncHistory()
}

/** "I know this already" */
export const markKnown = (id: string, now = Date.now()): void => setKnown({ [id]: true }, now)
