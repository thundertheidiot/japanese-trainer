import { applyPairChanges } from '../../server/pairs'
import type { OwnPair, PairChange } from '../../server/types'
import { makeUid } from '../lib/outbox.svelte'
import { sharedState } from '../lib/persisted.svelte'
import { changePairs, server, serverReady } from '../lib/server.svelte'

/** The pairs you added yourself. Changes show at once and wait here until the server has them. */
const store = sharedState<{ pairs: OwnPair[]; changes: PairChange[] }>('japanese:mixup-pairs:v1', { pairs: [], changes: [] })
export const own = store.state

export function changeOwn(change: { add: OwnPair } | { remove: OwnPair }): void {
  store.update(() => {
    const c: PairChange = { uid: makeUid(Date.now()), ...change }
    own.pairs = applyPairChanges(own.pairs, [c])
    // Without a server they pile up, but only until there is one.
    own.changes = [...own.changes, c]
  })
}

let running: Promise<void> = Promise.resolve()

/** Sends what changed here and takes over what changed elsewhere. One at a time, so an older reply can't arrive last. */
export function syncOwn(): Promise<void> {
  const next = running.then(exchange)
  running = next.catch(() => {})
  return next
}

async function exchange(): Promise<void> {
  await serverReady
  if (!server.online || server.loginNeeded) return
  const sent = $state.snapshot(own.changes) as PairChange[]
  const pairs = await changePairs(sent)
  const arrived = new Set(sent.map((c) => c.uid))
  store.update(() => {
    own.changes = own.changes.filter((c) => !arrived.has(c.uid))
    own.pairs = applyPairChanges(pairs, own.changes)
  })
}
