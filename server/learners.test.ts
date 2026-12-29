import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { AnkiCall } from './anki.ts'
import { Accounts } from './accounts.ts'
import type { CardService } from './cards.ts'
import { Learner, Learners } from './learners.ts'
import { ReviewConflict } from './review.ts'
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

it('has a database for each account, and lets only the owner sync inside the network', async () => {
  const asked: [string, unknown][] = []
  const of = (id: string) => ({
    file: async () => null,
    call: (async (action: string, params: { private?: boolean }) => {
      if (action === 'syncLogin') asked.push([id, params.private])
      return action === 'syncLogin' ? { key: 'k' } : action === 'decks' ? [] : { choose: false, replaced: false }
    }) as AnkiCall,
  })
  const accounts = new Accounts(':memory:')
  const [owner, friend] = [accounts.owner(), accounts.login({ issuer: 'i', subject: 's', name: 'Friend' })]
  const learners = new Learners(mkdtempSync(join(tmpdir(), 'trainer-')), { of } as unknown as CardService)
  learners.of(owner).store.addNote('me', 'mine')
  expect([owner, friend].map((a) => learners.of(a).store.profile().notes.length)).toEqual([1, 0])
  for (const a of [owner, friend]) await learners.of(a).sync.connect('https://10.0.0.2/', 'me', 'x')
  expect(asked).toEqual([[owner.id, true], [friend.id, false]])
})

it('takes back no answer that was synced since', async () => {
  const shown = { card: { cardId: 1, log: 0, fields: [], intervals: [] }, counts: { new: 1, learning: 0, review: 0 } }
  const call = (async (action: string) => (action === 'syncLogin' ? { key: 'k' } : action === 'sync' ? { choose: false, replaced: false } : action === 'decks' ? [deck(1, 'Kaishi', 25)] : { ...shown, answered: 7 })) as AnkiCall
  const learner = new Learner(new Store(':memory:'), { call, file: async () => null }, { standard: null, trusted: true })
  await learner.sync.connect('sync.example.com', 'me', 'x')
  let s = await learner.reviews.start('Kaishi')
  s = await learner.reviews.answer(s.session, s.turn, 3)
  expect(s.canUndo).toBe(true)
  await learner.sync.run()
  await expect(learner.reviews.undo(s.session, s.turn)).rejects.toThrow(ReviewConflict)
})
