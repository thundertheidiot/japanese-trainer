import type { StudyEvent } from '../../server/types'
import { sharedState } from './persisted.svelte'

/**
 * Study results waiting to reach the server. Filled whether or not there is one, so nothing
 * learned offline is lost once the server is back.
 */
const store = sharedState<{ dirty: Record<string, number>; resets: Record<string, number>; events: StudyEvent[]; seeded: boolean }>('japanese:outbox:v1', {
  /** Items whose history changed, with when. */
  dirty: {},
  /** Items whose progress was reset, with when. */
  resets: {},
  events: [],
  /** Whether history from before syncing existed has been queued. */
  seeded: false,
})
export const outbox = store.state
/** Change the outbox only in here. */
export const updateOutbox = store.update

const MAX_EVENTS = 2000

export function queueEvent(e: Omit<StudyEvent, 'uid'>): void {
  // Not crypto.randomUUID: it is missing on plain-http pages, i.e. a home server on your phone.
  const uid = `${e.at.toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  updateOutbox(() => {
    outbox.dirty[e.itemId] = e.at
    outbox.events.push({ uid, ...e })
    if (outbox.events.length > MAX_EVENTS) outbox.events.splice(0, outbox.events.length - MAX_EVENTS)
  })
}
