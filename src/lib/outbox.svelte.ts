import type { StudyEvent } from '../../server/types'
import { persisted } from './persisted.svelte'

/**
 * Study results waiting to reach the server. Filled whether or not there is one, so nothing
 * learned offline is lost once the server is back.
 */
export const outbox = persisted<{ dirty: Record<string, number>; resets: Record<string, number>; events: StudyEvent[]; seeded: boolean }>('japanese:outbox:v1', {
  /** Items whose history changed, with when. */
  dirty: {},
  /** Items whose progress was reset, with when. */
  resets: {},
  events: [],
  /** Whether history from before syncing existed has been queued. */
  seeded: false,
}, true)

const MAX_EVENTS = 2000

export function queueEvent(e: Omit<StudyEvent, 'uid'>): void {
  // Not crypto.randomUUID: it is missing on plain-http pages, i.e. a home server on your phone.
  const uid = `${e.at.toString(36)}-${Math.random().toString(36).slice(2, 12)}`
  outbox.events.push({ uid, ...e })
  if (outbox.events.length > MAX_EVENTS) outbox.events.splice(0, outbox.events.length - MAX_EVENTS)
}
