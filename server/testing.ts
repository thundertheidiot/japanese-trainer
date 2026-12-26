import { Accounts } from './accounts.ts'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import type { Cards } from './cards.ts'
import { Learner } from './learners.ts'
import type { Store } from './store.ts'

const none: AnkiCall = async () => {
  throw new AnkiCallError('No cards in this test')
}

/** For `createApp`: an owner with this store, and nobody else. */
export function ownerWith(store: Store, cards: Partial<Cards> = {}) {
  const learner = new Learner(store, { call: none, file: async () => null, ...cards })
  return { accounts: new Accounts(':memory:'), learners: { of: () => learner } }
}
