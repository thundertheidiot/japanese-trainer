import { expect, it } from 'vitest'
import type { AnkiCall } from './anki.ts'
import { Learner } from './learners.ts'
import { Store } from './store.ts'

const deck = (id: number, name: string, cards: number, recent = 0) => ({ id, name, cards, recent, newPerDay: 20 })

it('keeps to the deck that is reviewed when a sync brings another name for it', async () => {
  let decks = [deck(1, 'Big', 100), deck(2, 'Kaishi', 25)]
  const call = (async (action: string) => (action === 'syncLogin' ? { key: 'k' } : action === 'sync' ? { choose: false, replaced: false } : action === 'decks' ? decks : null)) as AnkiCall
  const learner = new Learner(new Store(':memory:'), { call, file: async () => null }, { standard: null, trusted: true })
  await learner.sync.connect('sync.example.com', 'me', 'x')
  expect(learner.reviewDeck).toBe('Big')
  expect(await learner.reviewFrom('Nope')).toBe(false)
  expect(await learner.reviewFrom('Kaishi')).toBe(true)
  decks = [deck(1, 'Big', 100), deck(2, 'Japanese::Kaishi', 25)]
  await learner.sync.run()
  expect(learner.reviewDeck).toBe('Japanese::Kaishi')
  // From another collection, where it has another id.
  decks = [deck(1, 'Big', 100), deck(3, 'Japanese::Kaishi', 25)]
  await learner.sync.run()
  expect(learner.reviewDeck).toBe('Japanese::Kaishi')
  decks = [deck(1, 'Big', 100)]
  await learner.sync.run()
  expect(learner.reviewDeck).toBe('Big')
  // A big one that was never studied isn't what somebody reviews.
  decks = [deck(4, 'Never opened', 4240), deck(5, 'Studied', 1501, 139)]
  await learner.sync.run()
  expect(learner.reviewDeck).toBe('Studied')
  decks = []
  await learner.sync.run()
  expect(learner.reviewDeck).toBeNull()
})
