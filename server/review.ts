import { randomBytes } from 'node:crypto'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import type { ReviewCard, ReviewCounts, ReviewState, ReviewStatus } from './types.ts'

/** The client's idea of the session no longer matches; it should start again. */
export class ReviewConflict extends Error {}

/** Something sent to Anki. It is never sent again; a retry only finds out what became of it. */
type Action =
  | { kind: 'answer'; grade: number; applied: boolean }
  | { kind: 'undo'; cardId: number; log: number; applied: boolean }

interface Shown {
  turn: number
  card: ReviewCard | null
  /** Newest review of `card` when it was shown. */
  log: number
  counts: ReviewCounts
  media: Set<string>
}

interface Session extends Shown {
  id: string
  /** Answers given since the last sync, newest last; syncing makes them final. */
  undo: { cardId: number; log: number }[]
  /** Sent, but the next card hasn't been shown yet. */
  pending: Action | null
  /** What led from the previous turn to this one. */
  previous: Action | null
}

interface GuiCard {
  cardId: number
  deckName: string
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
 *
 * Other things may sync that Anki at any moment, which can change the card on its screen. So every
 * step checks what Anki shows, and when in doubt the session ends rather than guess: starting again
 * shows where Anki really is.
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
    return this.#alone(async () => ({ counts: await this.#counts(), syncError: this.#syncError }))
  }

  /** Fetches reviews made elsewhere, then opens the deck. Replaces any session on another device. */
  start(): Promise<ReviewState> {
    return this.#alone(async () => {
      this.#session = null
      await this.#sync()
      if (this.#syncError) throw new AnkiCallError(this.#syncError)
      await this.#openDeck()
      const s: Session = { id: randomBytes(16).toString('hex'), ...(await this.#look(1)), undo: [], pending: null, previous: null }
      this.#session = s
      return view(s)
    })
  }

  answer(id: string, turn: number, grade: number): Promise<ReviewState> {
    return this.#alone(async () => {
      const s = this.#require(id)
      const again = this.#repeated(s, turn, (a) => a.kind === 'answer' && a.grade === grade)
      if (again) return view(s)
      if (!s.card) throw new ReviewConflict('There is no card to answer.')
      const { cardId } = s.card
      if (!s.pending) {
        if ((await this.#lastReview(cardId)).id !== s.log) this.#end('This card was just answered on another device, so your answer was not counted.')
        await this.#anki('guiShowAnswer')
        // A sync may have changed the card since it was shown to you. If one comes after this check, Anki
        // goes back to showing a question and refuses the answer.
        const gui = await this.#current()
        if (gui?.cardId !== cardId || !this.#inDeck(gui)) this.#end('Anki has moved on to another card, so your answer was not counted.')
        // The same card can also come right back after an answer elsewhere, with other intervals.
        if ((await this.#lastReview(cardId)).id !== s.log) this.#end('This card was just answered on another device, so your answer was not counted.')
        const sent: Action = { kind: 'answer', grade, applied: false }
        s.pending = sent
        this.#syncLater()
        if (!(await this.#anki<boolean>('guiAnswerCard', { ease: grade }))) {
          s.pending = null
          throw new AnkiCallError("Anki didn't accept the answer. Try again.")
        }
      }
      if (!s.pending.applied) {
        if (!(await this.#until(async () => (await this.#lastReview(cardId)).id !== s.log))) this.#end("It's not clear whether Anki saved that answer.")
        const saved = await this.#lastReview(cardId)
        if (saved.ease !== grade) this.#end('This card was answered on another device at the same time.')
        s.pending.applied = true
        s.undo.push({ cardId, log: saved.id })
      }
      return this.#advance(s)
    })
  }

  undo(id: string, turn: number): Promise<ReviewState> {
    return this.#alone(async () => {
      const s = this.#require(id)
      if (this.#repeated(s, turn, (a) => a.kind === 'undo')) return view(s)
      if (!s.pending) {
        const last = s.undo.at(-1)
        if (!last) throw new ReviewConflict('There is nothing to undo.')
        // Someone else's change on top would be undone instead of the answer.
        if ((await this.#lastReview(last.cardId)).id !== last.log) this.#end('This card has changed since, so the answer stays.')
        s.pending = { kind: 'undo', ...last, applied: false }
        await this.#anki('guiUndo')
      }
      const { pending } = s
      if (pending.kind === 'undo' && !pending.applied) {
        if (!(await this.#until(async () => (await this.#lastReview(pending.cardId)).id !== pending.log))) this.#end("Anki can't undo that any more. It has probably synced since.")
        pending.applied = true
        // A sync meanwhile may have emptied the list already.
        s.undo = s.undo.filter((u) => u.log !== pending.log)
      }
      if (!(await this.#current())) await this.#openDeck()
      return this.#advance(s)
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

  /** Whether the previous turn already did this, because the reply got lost. Anything else must fit the current turn. */
  #repeated(s: Session, turn: number, same: (a: Action) => boolean): boolean {
    if (turn === s.turn - 1 && s.previous && same(s.previous)) return true
    if (turn !== s.turn) throw new ReviewConflict('This page is behind: Anki already moved on.')
    if (s.pending && !same(s.pending)) this.#end("The step before this one wasn't confirmed.")
    return false
  }

  #end(why: string): never {
    this.#session = null
    throw new ReviewConflict(`${why} Start again to continue where Anki is.`)
  }

  async #openDeck(): Promise<void> {
    await this.#requireDeck()
    if (!(await this.#anki<boolean>('guiDeckReview', { name: this.#deck }))) throw new AnkiCallError(`Anki couldn't open “${this.#deck}”.`)
    await sleep(200)
  }

  /** Shows what follows a completed action. Changes the session only once everything is known. */
  async #advance(s: Session): Promise<ReviewState> {
    const next = await this.#look(s.turn + 1)
    Object.assign(s, next, { previous: s.pending, pending: null })
    return view(s)
  }

  #require(id: string): Session {
    if (this.#session?.id !== id) throw new ReviewConflict('This review session was opened somewhere else or has ended.')
    return this.#session
  }

  #inDeck(gui: GuiCard): boolean {
    return gui.deckName === this.#deck || gui.deckName.startsWith(`${this.#deck}::`)
  }

  /** Reads the card on Anki's screen. */
  async #look(turn: number): Promise<Shown> {
    const gui = await this.#current()
    if (gui && !this.#inDeck(gui)) this.#end(`Anki is showing another deck (${gui.deckName}).`)
    const card = gui && {
      cardId: gui.cardId,
      fields: Object.entries(gui.fields)
        .sort(([, a], [, b]) => a.order - b.order)
        .map(([name, f]) => ({ name, value: f.value })),
      // "<\u20681\u2069m" → "<1m"
      intervals: gui.nextReviews.map((t) => t.replace(/[\u2066-\u2069]/g, '')),
    }
    return {
      turn,
      card,
      log: gui ? (await this.#lastReview(gui.cardId)).id : 0,
      counts: await this.#counts(),
      media: new Set(card?.fields.flatMap((f) => mediaIn(f.value))),
    }
  }

  async #current(): Promise<GuiCard | null> {
    try {
      return await this.#anki<GuiCard>('guiCurrentCard')
    } catch (e) {
      if (e instanceof AnkiCallError && NOT_REVIEWING.test(e.message)) return null
      throw e
    }
  }

  async #lastReview(cardId: number): Promise<{ id: number; ease: number }> {
    const r = await this.#anki<Record<string, { id: number; ease: number }[]>>('getReviewsOfCards', { cards: [cardId] })
    return (r[cardId] ?? []).reduce((a, b) => (b.id > a.id ? b : a), { id: 0, ease: 0 })
  }

  async #counts(): Promise<ReviewCounts> {
    await this.#requireDeck()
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
      this.#syncLater()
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
