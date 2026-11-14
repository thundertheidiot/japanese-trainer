import { shuffle } from '../../lib/quiz/shuffle'
import type { QuizItem } from '../../lib/quiz/types'

/** An English meaning on the board. `decoy` cards belong to a word that isn't on the board. */
export interface MeaningCard {
  /** Changes whenever the slot gets new content, so the UI can animate and selections go stale. */
  key: number
  item: QuizItem
  decoy: boolean
}

/** Normalised senses of a gloss: "Hello; good afternoon (casual)" → ["hello", "good afternoon"]. */
export function senses(meaning: string | undefined): string[] {
  if (!meaning) return []
  return meaning
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .split(';')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

/** Words that carry no meaning of their own in a gloss ("to go", "thank you very much"). */
const FILLER = new Set(['to', 'a', 'an', 'the', 'of', 'you', 'very', 'much', 'be', 'is', 'it', 'one', "one's", 'something', 'someone', 'etc'])
/** Close synonyms common in glosses, folded together so "pleased to meet you" ≈ "nice to meet you". */
const SYNONYMS: Record<string, string> = {
  pleased: 'nice', glad: 'nice', happy: 'nice',
  thanks: 'thank', hi: 'hello', bye: 'goodbye', farewell: 'goodbye',
  large: 'big', little: 'small', tiny: 'small', quick: 'fast', rapid: 'fast',
  sorry: 'apologize', pardon: 'apologize',
}

/** Content words of one sense, lightly normalised: "Pleased to meet you!" → {nice, meet}. */
function contentWords(sense: string): Set<string> {
  const words = sense.match(/[a-z0-9']+/g) ?? []
  return new Set(
    words
      .map((w) => SYNONYMS[w] ?? w)
      .filter((w) => !FILLER.has(w))
      .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)),
  )
}

const isSubset = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((w) => b.has(w))

/**
 * Two words that shouldn't share a board: same spelling, or meanings close enough that either
 * could be "right": one sense's content words all appear in a sense of the other
 * ("thanks" vs "thank you very much", "nice to meet you" vs "pleased to meet you").
 * "good evening" vs "good afternoon" stay allowed: telling those apart is the point.
 */
export function conflicts(a: QuizItem, b: QuizItem): boolean {
  if (a.id === b.id) return false
  if (a.prompt === b.prompt) return true
  const wa = senses(a.meaning).map(contentWords)
  const wb = senses(b.meaning).map(contentWords)
  return wa.some((x) => wb.some((y) => isSubset(x, y) || isSubset(y, x)))
}

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]

/**
 * A rolling board: a few words on one side, their meanings (plus decoys) on the other.
 * Matched pairs are replaced in place by the next word, so the board never thins out
 * to a give-away last pair until the queue runs dry, and decoys keep even that honest.
 */
export class MatchBoard {
  left = $state<(QuizItem | null)[]>([])
  right = $state<(MeaningCard | null)[]>([])

  readonly #all: readonly QuizItem[]
  readonly #queue: QuizItem[]
  readonly #decoys: number
  #nextKey = 0

  constructor(items: readonly QuizItem[], opts: { size: number; decoys: number }) {
    this.#all = items
    this.#queue = shuffle(items)
    this.#decoys = opts.decoys
    const slots = Math.min(opts.size, items.length)
    this.left = Array(slots).fill(null)
    this.right = Array(slots + opts.decoys).fill(null)
    for (let i = 0; i < slots; i++) this.left[i] = this.#take()
    // Initial meanings go in random slots; any slots left over become decoys.
    const order = shuffle(this.right.map((_, i) => i))
    this.left.forEach((item) => item && (this.right[order.pop()!] = this.#card(item, false)))
    this.#topUpDecoys()
  }

  get finished(): boolean {
    return this.#queue.length === 0 && this.left.every((x) => x === null)
  }

  /** Remove a matched pair and refill the board from the queue. */
  replace(leftIdx: number, rightIdx: number): void {
    this.left[leftIdx] = null
    this.right[rightIdx] = null
    this.#fill()
  }

  /** Put a word back into the queue a few words later, to see it again. */
  requeue(item: QuizItem): void {
    const pos = Math.min(this.#queue.length, 2 + Math.floor(Math.random() * 3))
    this.#queue.splice(pos, 0, item)
    if (this.left.every((x) => x === null)) this.#fill()
  }

  #card(item: QuizItem, decoy: boolean): MeaningCard {
    return { key: this.#nextKey++, item, decoy }
  }

  #onBoard(): QuizItem[] {
    return this.left.filter((x): x is QuizItem => x !== null)
  }

  /** Next queued word that doesn't clash with the words already on the board. */
  #take(): QuizItem | null {
    const board = this.#onBoard()
    const i = this.#queue.findIndex((q) => board.every((b) => !conflicts(q, b)))
    return i < 0 ? null : this.#queue.splice(i, 1)[0]
  }

  #fill(): void {
    for (let j = 0; j < this.left.length; j++) {
      if (this.left[j]) continue
      const next = this.#take()
      if (!next) break
      this.left[j] = next
      this.#show(next)
    }
  }

  /** Make sure a newly placed word's meaning is on the board, without revealing where. */
  #show(item: QuizItem): void {
    const existing = this.right.findIndex((c) => c?.item.id === item.id)
    if (existing >= 0) {
      // Its meaning was already up as a decoy; it simply stops being one.
      this.right[existing] = { ...this.right[existing]!, decoy: false }
      this.#topUpDecoys()
      return
    }
    // A decoy that also fits the new word would make the pair ambiguous.
    this.right.forEach((c, i) => c?.decoy && conflicts(c.item, item) && (this.right[i] = null))

    const empty = this.#indices((c) => c === null)
    const decoys = this.#indices((c) => !!c?.decoy)
    if (!empty.length && !decoys.length) {
      this.right.push(this.#card(item, false))
      return
    }
    const slot = pick([...empty, ...decoys])
    this.right[slot] = this.#card(item, false)
    // Always change a second card, so the one new card isn't obviously the answer.
    const others = decoys.filter((i) => i !== slot)
    if (others.length) this.right[pick(others)] = null
    this.#topUpDecoys()
  }

  #topUpDecoys(): void {
    let count = this.#indices((c) => !!c?.decoy).length
    for (const i of shuffle(this.#indices((c) => c === null))) {
      if (count >= this.#decoys) break
      const d = this.#pickDecoy()
      if (!d) break
      this.right[i] = this.#card(d, true)
      count++
    }
  }

  /** A word from this run that isn't shown anywhere and whose meaning fits nothing on the board. */
  #pickDecoy(): QuizItem | null {
    const shown = new Set(this.right.filter((c) => c).map((c) => c!.item.id))
    const board = this.#onBoard()
    for (const b of board) shown.add(b.id)
    const owners = [...board, ...this.right.filter((c) => c).map((c) => c!.item)]
    const candidates = this.#all.filter((d) => !shown.has(d.id) && owners.every((o) => !conflicts(d, o)))
    return candidates.length ? pick(candidates) : null
  }

  #indices(pred: (c: MeaningCard | null) => boolean): number[] {
    return this.right.flatMap((c, i) => (pred(c) ? [i] : []))
  }
}
