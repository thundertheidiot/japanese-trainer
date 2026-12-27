import { randomBytes } from 'node:crypto'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { CardConflict } from './cards.ts'
import type { ReviewCard, ReviewCounts, ReviewState } from './types.ts'

/** The client's idea of the session no longer matches; it should start again. */
export class ReviewConflict extends Error {}

/** What led from the previous turn to this one. */
type Action = { kind: 'answer'; grade: number } | { kind: 'undo' }

/** What the cards service says to show. */
interface Shown {
  /** `log`: its newest review. */
  card: (ReviewCard & { log: number }) | null
  counts: ReviewCounts
}

interface Session extends Shown {
  id: string
  deck: string
  turn: number
  shownAt: number
  /** Answers given in this session, newest last. */
  undo: { cardId: number; log: number }[]
  previous: Action | null
}

/** After this long without an answer, nobody is reviewing any more. */
const ACTIVE_MS = 5 * 60_000

/** Sound and image files a card's fields refer to. */
export function mediaIn(html: string): string[] {
  const names = [...html.matchAll(/\[sound:([^\]]+)\]/g)].map((m) => m[1])
  for (const m of html.matchAll(/<img[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) names.push(m[1] ?? m[2] ?? m[3])
  return names.map((n) => n.replaceAll('&amp;', '&'))
}

/**
 * Reviews one account's cards. Anki's library does all the scheduling. This adds what a phone on a shaky connection needs:
 * an answer sent twice counts once, and a second device takes over instead of interfering.
 */
export class Reviews {
  #cards: AnkiCall
  #session: Session | null = null
  #queue: Promise<unknown> = Promise.resolve()

  constructor(cards: AnkiCall) {
    this.#cards = cards
  }

  /** One thing at a time, so that a repeated answer finds the first one done. */
  #alone<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn)
    this.#queue = run.catch(() => {})
    return run
  }

  status(deck: string): Promise<{ counts: ReviewCounts }> {
    return this.#alone(async () => ({ counts: (await this.#cards<Shown>('queue', { deck })).counts }))
  }

  /** Replaces any session on another device. */
  start(deck: string): Promise<ReviewState> {
    return this.#open('queue', { deck })
  }

  /** The same, with this many more new cards today than the deck's limit. Asked again after a lost reply, it adds none. */
  more(deck: string, count: number): Promise<ReviewState> {
    return this.#open('moreNew', { deck, count })
  }

  #open(action: string, params: { deck: string; count?: number }): Promise<ReviewState> {
    const { deck } = params
    return this.#alone(async () => {
      this.#session = null
      const shown = await this.#cards<Shown>(action, params)
      const s: Session = { ...shown, id: randomBytes(16).toString('hex'), deck, turn: 1, shownAt: Date.now(), undo: [], previous: null }
      this.#session = s
      return view(s)
    })
  }

  answer(id: string, turn: number, grade: number): Promise<ReviewState> {
    return this.#alone(async () => {
      const s = this.#require(id)
      if (repeated(s, turn, (a) => a.kind === 'answer' && a.grade === grade)) return view(s)
      if (!s.card) throw new ReviewConflict('There is no card to answer.')
      const { cardId, log } = s.card
      const { answered, ...next } = await this.#change<Shown & { answered: number }>('answer', { deck: s.deck, cardId, log, grade, took: Date.now() - s.shownAt })
      s.undo.push({ cardId, log: answered })
      return advance(s, next, { kind: 'answer', grade })
    })
  }

  undo(id: string, turn: number): Promise<ReviewState> {
    return this.#alone(async () => {
      const s = this.#require(id)
      if (repeated(s, turn, (a) => a.kind === 'undo')) return view(s)
      const last = s.undo.at(-1)
      if (!last) throw new ReviewConflict('There is nothing to undo.')
      const next = await this.#change<Shown>('undo', { deck: s.deck, ...last })
      s.undo.pop()
      return advance(s, next, { kind: 'undo' })
    })
  }

  finish(id: string): Promise<{ counts: ReviewCounts; newLeft: number }> {
    return this.#alone(async () => {
      const { deck } = this.#require(id)
      this.#session = null
      return { counts: (await this.#cards<Shown>('queue', { deck })).counts, newLeft: await this.#cards<number>('newLeft', { deck }) }
    })
  }

  /** Whether somebody answered something just now, and may want to undo it. */
  get active(): boolean {
    return !!this.#session?.undo.length && Date.now() - this.#session.shownAt < ACTIVE_MS
  }

  /** The cards were synced, which makes all answers final. */
  settle(): void {
    if (this.#session) this.#session.undo = []
  }

  /** Whether the card on screen uses a file. */
  uses(name: string): boolean {
    return !!this.#session?.card?.fields.some((f) => mediaIn(f.value).includes(name))
  }

  /** After any failure it isn't certain what was saved, so the session ends. Starting again shows where the cards really are. */
  async #change<T>(action: string, params: Record<string, unknown>): Promise<T> {
    try {
      return await this.#cards<T>(action, params)
    } catch (e) {
      this.#session = null
      if (!(e instanceof AnkiCallError)) throw e
      throw new ReviewConflict(`${e instanceof CardConflict ? e.message : `It's not certain that this was saved: ${e.message}`} Start again to go on.`)
    }
  }

  #require(id: string): Session {
    if (this.#session?.id !== id) throw new ReviewConflict('This review session was opened somewhere else or has ended.')
    return this.#session
  }
}

/** Whether the previous turn already did this, because the reply got lost. Anything else must fit the current turn. */
function repeated(s: Session, turn: number, same: (a: Action) => boolean): boolean {
  if (turn === s.turn - 1 && s.previous && same(s.previous)) return true
  if (turn !== s.turn) throw new ReviewConflict('This page is behind: another card is up by now.')
  return false
}

function advance(s: Session, next: Shown, previous: Action): ReviewState {
  Object.assign(s, next, { previous, turn: s.turn + 1, shownAt: Date.now() })
  return view(s)
}

const view = (s: Session): ReviewState => ({
  session: s.id, turn: s.turn, counts: s.counts, canUndo: s.undo.length > 0,
  card: s.card && { cardId: s.card.cardId, fields: s.card.fields, intervals: s.card.intervals },
})
