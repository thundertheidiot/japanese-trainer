import type { OwnPair, PairChange } from './types.ts'

/** The pairs learners add to the map of mix-ups themselves. Used by the server and the app. */

export const MAX_PAIRS = 200

const samePair = (p: OwnPair, q: OwnPair) => (p.a.id === q.a.id && p.b.id === q.b.id) || (p.a.id === q.b.id && p.b.id === q.a.id)

/** The list after these changes, newest pair first. */
export function applyPairChanges(pairs: OwnPair[], changes: PairChange[]): OwnPair[] {
  let out = pairs
  for (const c of changes) {
    if ('remove' in c) out = out.filter((p) => !samePair(p, c.remove))
    else if (out.length < MAX_PAIRS && !out.some((p) => samePair(p, c.add))) out = [c.add, ...out]
  }
  return out
}
