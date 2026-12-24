import type { ItemResult, QuizItem, QuizResult } from './types'

/**
 * Records answers during a run. Shared by all modes so results are comparable.
 * Counters are reactive for live score displays.
 */
export class ResultTracker {
  firstTryCorrect = $state(0)
  misses = $state(0)
  #byId = new Map<string, ItemResult>()

  constructor(items: readonly QuizItem[]) {
    for (const item of items) this.#byId.set(item.id, { item, attempts: [], wrong: [], firstTry: false })
  }

  record(item: QuizItem, given: string, correct: boolean): void {
    const r = this.#byId.get(item.id)!
    if (r.attempts.length === 0 && correct) {
      r.firstTry = true
      this.firstTryCorrect++
    }
    if (!correct) {
      this.misses++
      if (given) r.wrong.push(given)
    }
    r.attempts.push(given)
  }

  /** The last answer was marked wrong but wasn't: count it as right after all. */
  takeBack(item: QuizItem): void {
    const r = this.#byId.get(item.id)!
    const given = r.attempts.pop()
    if (given === undefined) return
    if (given) r.wrong.pop()
    this.misses--
    this.record(item, given, true)
  }

  result(): QuizResult {
    return { items: [...this.#byId.values()] }
  }
}
