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

/** The id finds it again after it was renamed in one of Anki's apps. */
type ReviewDeck = Pick<CardDeck, 'id' | 'name'>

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
    this.sync = new CardSync(sync, cards, store, async (replaced) => {
      this.reviews.settle()
      this.log.stale(replaced)
      await this.settleDeck()
    })
  }

  /** The deck reviews are from, once there are any cards. */
  get reviewDeck(): string | null {
    return this.store.setting<ReviewDeck>(REVIEW_DECK)?.name ?? null
  }

  async cardsState(): Promise<CardsState> {
    return { decks: await this.cards.call<CardDeck[]>('decks'), reviewDeck: this.reviewDeck, sync: this.sync.state() }
  }

  /** False when there is no such deck. */
  async reviewFrom(deck: string): Promise<boolean> {
    const found = (await this.cards.call<CardDeck[]>('decks')).find((d) => d.name === deck)
    if (found) this.#reviewFrom(found)
    return !!found
  }

  /** After cards came in: follows a deck that was renamed. With none to review, or one that is gone, takes the one studied most lately, or else the biggest. */
  async settleDeck(): Promise<void> {
    const decks = await this.cards.call<CardDeck[]>('decks')
    const now = this.store.setting<ReviewDeck>(REVIEW_DECK)
    // By name as well, as a deck from another collection has another id. The first of equals is the one the others are in.
    const next = decks.find((d) => d.id === now?.id) ?? decks.find((d) => d.name === now?.name) ?? decks.reduce<CardDeck | null>((a, b) => (a && (a.recent - b.recent || a.cards - b.cards) >= 0 ? a : b), null)
    if (next?.id !== now?.id || next?.name !== now?.name) this.#reviewFrom(next)
  }

  #reviewFrom(deck: ReviewDeck | null): void {
    this.store.setSetting(REVIEW_DECK, deck && { id: deck.id, name: deck.name })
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
