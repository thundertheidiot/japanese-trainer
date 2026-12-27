import type { StoryLookup, StudyEvent, StudyRound } from '../../server/types'
import { sharedState } from './persisted.svelte'

/**
 * Study results waiting to reach the server. Filled whether or not there is one, so nothing
 * learned offline is lost once the server is back.
 */
const store = sharedState<{ dirty: Record<string, number>; resets: Record<string, number>; known: Record<string, number>; lookups: Record<string, StoryLookup>; events: StudyEvent[]; rounds: StudyRound[]; seeded: boolean; synced: string }>('japanese:outbox:v1', {
  /** Items whose history changed, with when. */
  dirty: {},
  /** Items whose progress was reset, with when. */
  resets: {},
  /** Items marked as known without an answer, with when. */
  known: {},
  /** Words looked up in the story, by episode and word. */
  lookups: {},
  events: [],
  rounds: [],
  /** Whether history from before syncing existed has been queued. */
  seeded: false,
  /** `cursor` of the server's reply that was taken over last, by whichever tab. */
  synced: '',
})
export const outbox = store.state
/** Change the outbox only in here. */
export const updateOutbox = store.update
/** Takes over what other tabs just stored. */
export const refreshOutbox = store.refresh

const MAX_EVENTS = 2000

// Not crypto.randomUUID: it is missing on plain-http pages, i.e. a home server on your phone.
export const makeUid = (at: number) => `${at.toString(36)}-${Math.random().toString(36).slice(2, 12)}`

export function queueRound(r: Omit<StudyRound, 'uid'>): void {
  updateOutbox(() => {
    outbox.rounds.push({ uid: makeUid(r.at), ...r })
    if (outbox.rounds.length > MAX_EVENTS) outbox.rounds.splice(0, outbox.rounds.length - MAX_EVENTS)
  })
}

export function queueEvent(e: Omit<StudyEvent, 'uid'>): void {
  const uid = makeUid(e.at)
  updateOutbox(() => {
    outbox.dirty[e.itemId] = e.at
    outbox.events.push({ uid, ...e })
    if (outbox.events.length > MAX_EVENTS) outbox.events.splice(0, outbox.events.length - MAX_EVENTS)
  })
}
