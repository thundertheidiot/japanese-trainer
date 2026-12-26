import { join } from 'node:path'
import type { Account } from './accounts.ts'
import type { Cards, CardService } from './cards.ts'
import { AnkiLog } from './progress.ts'
import { Reviews } from './review.ts'
import { Store } from './store.ts'
import { Stories } from './story.ts'
import { CardSync } from './sync.ts'
import type { CardDeck, CardsState } from './types.ts'

const REVIEW_DECK = 'review-deck'

/** Everything that belongs to one account: what they learned, their cards and their story. */
export class Learner {
  readonly store: Store
  readonly cards: Cards
  readonly stories: Stories
  readonly reviews: Reviews
  readonly log: AnkiLog
  readonly sync: CardSync

  constructor(store: Store, cards: Cards, sync: { standard: string | null; trusted: boolean } = { standard: null, trusted: false }) {
    this.store = store
    this.cards = cards
    this.stories = new Stories(store)
    this.reviews = new Reviews(cards.call)
    this.log = new AnkiLog(store, cards.call)
    this.sync = new CardSync(sync, cards, store, () => {
      this.reviews.settle()
      this.log.stale()
    })
  }

  /** The deck reviews are from, once there are any cards. */
  get reviewDeck(): string | null {
    return this.store.setting<string>(REVIEW_DECK)
  }

  async cardsState(): Promise<CardsState> {
    return { decks: await this.cards.call<CardDeck[]>('decks'), reviewDeck: this.reviewDeck, sync: this.sync.state() }
  }

  /** False when there is no such deck. */
  async reviewFrom(deck: string): Promise<boolean> {
    if (!(await this.cards.call<string[]>('deckNames')).includes(deck)) return false
    this.store.setSetting(REVIEW_DECK, deck)
    return true
  }

  /** After cards came in: with no deck to review, or one that is gone, takes the biggest. */
  async settleDeck(): Promise<void> {
    const { decks, reviewDeck } = await this.cardsState()
    if (!decks.length || decks.some((d) => d.name === reviewDeck)) return
    // The first of equals is the one the others are in.
    this.store.setSetting(REVIEW_DECK, decks.reduce((a, b) => (b.cards > a.cards ? b : a)).name)
  }
}

/** Opens what belongs to an account when it's first needed. One database each, so that nobody can end up in somebody else's. */
export class Learners {
  #dataDir: string
  #cards: CardService
  #open = new Map<string, Learner>()
  #syncUrl: string | null

  constructor(dataDir: string, cards: CardService, syncUrl: string | null = null) {
    this.#syncUrl = syncUrl
    this.#dataDir = dataDir
    this.#cards = cards
  }

  of(account: Account): Learner {
    let learner = this.#open.get(account.id)
    if (!learner) this.#open.set(account.id, (learner = new Learner(new Store(this.path(account)), this.#cards.of(account.id), { standard: this.#syncUrl, trusted: account.tier === 'owner' })))
    return learner
  }

  /** The owner's has the name it had before there were others. */
  path(account: Account): string {
    return account.tier === 'owner' ? join(this.#dataDir, 'trainer.db') : join(this.#dataDir, 'learners', `${account.id}.db`)
  }
}
