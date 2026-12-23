import { randomBytes } from 'node:crypto'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import type { ReviewCard, ReviewCounts, ReviewState, ReviewStatus } from './types.ts'

/** The client's idea of the session no longer matches; it should start again. */
export class ReviewConflict extends Error {}

interface Session {
  id: string
  turn: number
  card: ReviewCard | null
  /** Newest review of `card` when it was shown. A newer one means it has been answered. */
  log: number
  counts: ReviewCounts
  /** Answers given since the last sync, newest last; syncing makes them final. */
  undo: { cardId: number; log: number }[]
  media: Set<string>
}

interface GuiCard {
  cardId: number
  fields: Record<string, { value: string; order: number }>
  nextReviews: string[]
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const NOT_REVIEWING = /not currently active/i

/** Sound and image files a card's fields refer to. */
export function mediaIn(html: string): string[] {
  const names = [...html.matchAll(/\[sound:([^\]]+)\]/g)].map((m) => m[1])
  for (const m of html.matchAll(/<img[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) names.push(m[1] ?? m[2] ?? m[3])
  return names.map((n) => n.replaceAll('&amp;', '&'))
}

/**
 * Reviews one deck by driving the real review screen of an Anki nobody is looking at, through
 * AnkiConnect. Anki does all the scheduling. This adds what a phone on a shaky connection needs:
 * an answer sent twice counts once, and a second device takes over instead of interfering.
 */
export class Reviews {
  #anki: AnkiCall
  #deck: string
  #idleSync: number
  #session: Session | null = null
  #syncError: string | null = null
  #queue: Promise<unknown> = Promise.resolve()
  #timer: NodeJS.Timeout | undefined

  constructor(anki: AnkiCall, deck: string, idleSync = 5 * 60_000) {
    this.#anki = anki
    this.#deck = deck
    this.#idleSync = idleSync
  }

  get deck() {
    return this.#deck
  }

  /** One thing at a time: there is only one review screen. */
  #alone<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn)
    this.#queue = run.catch(() => {})
    return run
  }

  status(): Promise<ReviewStatus> {
    return this.#alone(async () => {
      await this.#requireDeck()
      return { counts: await this.#counts(), syncError: this.#syncError }
    })
  }

  /** Fetches reviews made elsewhere, then opens the deck. Replaces any session on another device. */
  start(): Promise<ReviewState> {
    return this.#alone(async () => {
      this.#session = null
      await this.#requireDeck()
      await this.#sync()
      if (this.#syncError) throw new AnkiCallError(this.#syncError)
      await this.#anki('guiDeckReview', { name: this.#deck })
      const s: Session = {
        id: randomBytes(16).toString('hex'), turn: 0, card: null, log: 0, counts: { new: 0, learning: 0, review: 0 }, undo: [], media: new Set(),
      }
      await sleep(200)
      await this.#show(s)
      this.#session = s
      return view(s)
    })
  }

  answer(id: string, turn: number, grade: number): Promise<ReviewState> {
    return this.#alone(async () => {
      const s = this.#require(id)
      // The same answer again, because the reply to the first got lost.
      if (turn === s.turn - 1) return view(s)
      if (turn !== s.turn || !s.card) throw new ReviewConflict('This card was already answered.')
      const { cardId } = s.card
      // Also true if a previous attempt went through but we didn't hear back from Anki.
      if ((await this.#lastReview(cardId)) === s.log) {
        const current = await this.#current()
        if (current?.cardId !== cardId) {
          this.#session = null
          throw new ReviewConflict('Anki has moved on to another card, so this answer was not counted.')
        }
        await this.#anki('guiShowAnswer')
        if (!(await this.#anki<boolean>('guiAnswerCard', { ease: grade }))) throw new AnkiCallError("Anki didn't accept the answer. Try again.")
        if (!(await this.#until(async () => (await this.#lastReview(cardId)) !== s.log)))
          throw new AnkiCallError("Anki hasn't saved the answer yet. Try again.")
      }
      s.undo.push({ cardId, log: await this.#lastReview(cardId) })
      this.#syncLater()
      await this.#show(s)
      return view(s)
    })
  }

  undo(id: string, turn: number): Promise<ReviewState> {
    return this.#alone(async () => {
      const s = this.#require(id)
      const last = s.undo.at(-1)
      if (turn !== s.turn || !last) throw new ReviewConflict('There is nothing to undo.')
      // Someone else's change on top would be undone instead of the answer.
      if ((await this.#lastReview(last.cardId)) !== last.log) {
        s.undo = []
        throw new ReviewConflict('This card has changed since, so the answer stays.')
      }
      await this.#anki('guiUndo')
      if (!(await this.#until(async () => (await this.#lastReview(last.cardId)) !== last.log))) {
        s.undo = []
        throw new ReviewConflict("Anki can't undo that any more. It has probably synced since.")
      }
      s.undo.pop()
      if (!(await this.#current())) await this.#anki('guiDeckReview', { name: this.#deck })
      await sleep(200)
      await this.#show(s)
      return view(s)
    })
  }

  finish(id: string): Promise<ReviewStatus> {
    return this.#alone(async () => {
      this.#require(id)
      this.#session = null
      await this.#anki('guiDeckBrowser')
      await this.#sync()
      return { counts: await this.#counts(), syncError: this.#syncError }
    })
  }

  /** A file the current session's card uses, or null. */
  async media(name: string): Promise<Buffer | null> {
    if (!this.#session?.media.has(name)) return null
    const data = await this.#anki<string | false>('retrieveMediaFile', { filename: name })
    return data ? Buffer.from(data, 'base64') : null
  }

  close(): void {
    clearTimeout(this.#timer)
  }

  /** AnkiConnect creates decks it's asked about and doesn't know. */
  async #requireDeck(): Promise<void> {
    if (!(await this.#anki<string[]>('deckNames')).includes(this.#deck)) throw new AnkiCallError(`Anki has no deck called “${this.#deck}”.`)
  }

  #require(id: string): Session {
    if (this.#session?.id !== id) throw new ReviewConflict('This review session was opened somewhere else or has ended.')
    return this.#session
  }

  async #show(s: Session): Promise<void> {
    const gui = await this.#current()
    s.turn++
    s.counts = await this.#counts()
    s.log = gui ? await this.#lastReview(gui.cardId) : 0
    s.card = gui && {
      cardId: gui.cardId,
      fields: Object.entries(gui.fields)
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([name, f]) => ({ name, value: f.value })),
      // "<\u20681\u2069m" → "<1m"
      intervals: gui.nextReviews.map((t) => t.replace(/[\u2066-\u2069]/g, '')),
    }
    s.media = new Set(s.card?.fields.flatMap((f) => mediaIn(f.value)))
  }

  async #current(): Promise<GuiCard | null> {
    try {
      return await this.#anki<GuiCard>('guiCurrentCard')
    } catch (e) {
      if (e instanceof AnkiCallError && NOT_REVIEWING.test(e.message)) return null
      throw e
    }
  }

  async #lastReview(cardId: number): Promise<number> {
    const r = await this.#anki<Record<string, { id: number }[]>>('getReviewsOfCards', { cards: [cardId] })
    return Math.max(0, ...(r[cardId] ?? []).map((x) => x.id))
  }

  async #counts(): Promise<ReviewCounts> {
    const r = await this.#anki<Record<string, { new_count: number; learn_count: number; review_count: number }>>('getDeckStats', { decks: [this.#deck] })
    const d = Object.values(r)[0]
    return { new: d?.new_count ?? 0, learning: d?.learn_count ?? 0, review: d?.review_count ?? 0 }
  }

  /** Anki saves answers in the background and then shows the next card, so give it a moment after either. */
  async #until(done: () => Promise<boolean>): Promise<boolean> {
    for (let i = 0; i < 60; i++) {
      if (await done()) {
        await sleep(150)
        return true
      }
      await sleep(80)
    }
    return false
  }

  async #sync(): Promise<void> {
    clearTimeout(this.#timer)
    if (this.#session) this.#session.undo = []
    try {
      await this.#anki('sync')
      this.#syncError = null
      // AnkiConnect then starts a second, visible sync (for media), which redraws Anki's window.
      await sleep(1000)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      // Statuses other than "done" mean one copy has to replace the other. AnkiConnect never does that by itself.
      this.#syncError = /Sync status \d/.test(message)
        ? "Anki's copies no longer match and one has to replace the other. Nothing is lost yet: open Anki on the server's collection, sync, and choose which copy to keep."
        : `Anki couldn't sync: ${message}`
    }
  }

  /** In case the phone is put away without finishing. */
  #syncLater(): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.#alone(() => this.#sync()), this.#idleSync)
    this.#timer.unref()
  }
}

const view = (s: Session): ReviewState => ({
  session: s.id, turn: s.turn, card: s.card, counts: s.counts, canUndo: s.undo.length > 0,
})
