import { grammarItemId } from '../../server/grammar'
import { afterAnswer } from '../../server/schedule'
import { history, updateHistory } from '../lib/history.svelte'
import { updateOutbox, outbox } from '../lib/outbox.svelte'
import { syncHistory } from '../lib/server.svelte'

/**
 * "I know this already": the point gets the schedule of one right answer, so it counts as met and
 * comes back tomorrow for a check. No answer is recorded, since none was given.
 */
export function markKnown(id: string, now = Date.now()): void {
  const key = grammarItemId(id)
  if (history[key]) return
  updateHistory(() => (history[key] = afterAnswer(null, true, now)))
  updateOutbox(() => (outbox.known[key] = now))
  void syncHistory()
}
