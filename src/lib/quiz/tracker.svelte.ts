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
    for (const item of items) this.#byId.set(item.id, { item, attempts: [], firstTry: false })
  }

  record(item: QuizItem, given: string, correct: boolean): void {
    const r = this.#byId.get(item.id)!
    if (r.attempts.length === 0 && correct) {
      r.firstTry = true
      this.firstTryCorrect++
    }
    if (!correct) this.misses++
    r.attempts.push(given)
  }

  result(): QuizResult {
    return { items: [...this.#byId.values()] }
  }
}
