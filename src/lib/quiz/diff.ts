import { normalize } from './answer'
import type { QuizItem } from './types'

/**
 * eq  – same character in both
 * sub – typed `a` where `b` was expected
 * ins – typed `a`, which shouldn't be there
 * del – `b` was expected but not typed
 */
export type DiffOp =
  | { type: 'eq'; a: string; b: string }
  | { type: 'sub'; a: string; b: string }
  | { type: 'ins'; a: string }
  | { type: 'del'; b: string }

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

/** Character-level edit script turning `typed` into `expected`. */
export function diffChars(typed: string, expected: string): DiffOp[] {
  const a = [...typed]
  const b = [...expected]
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)))
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))

  const ops: DiffOp[] = []
  let i = a.length
  let j = b.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      ops.push(a[i - 1] === b[j - 1] ? { type: 'eq', a: a[i - 1], b: b[j - 1] } : { type: 'sub', a: a[i - 1], b: b[j - 1] })
      i--
      j--
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      ops.push({ type: 'ins', a: a[--i] })
    } else {
      ops.push({ type: 'del', b: b[--j] })
    }
  }
  return ops.reverse()
}

/**
 * The accepted spelling closest to what was typed, so a learner who writes "si" for し
 * isn't also told that's wrong. For items with per-unit `parts`, picks one alternative per
 * unit by dynamic programming over (unit, input position).
 */
export function nearestSpelling(item: QuizItem, typed: string): string {
  const s = normalize(typed)
  if (!item.parts) {
    let best = item.answers[0]
    let bestCost = Infinity
    for (const a of item.answers) {
      const cost = levenshtein(s, normalize(a))
      if (cost < bestCost) [best, bestCost] = [normalize(a), cost]
    }
    return best
  }

  const n = s.length
  const P = item.parts.length
  // cost[k][j]: cheapest way for the first k units to account for s[0..j)
  const cost = Array.from({ length: P + 1 }, () => new Array<number>(n + 1).fill(Infinity))
  const choice = Array.from({ length: P + 1 }, () => new Array<[number, string] | null>(n + 1).fill(null))
  cost[0][0] = 0
  for (let k = 0; k < P; k++)
    for (let j0 = 0; j0 <= n; j0++) {
      if (cost[k][j0] === Infinity) continue
      for (const alt of item.parts[k]) {
        // A unit rarely soaks up more than a few characters beyond its own length.
        const maxEnd = Math.min(n, j0 + alt.length + 3)
        for (let j1 = j0; j1 <= maxEnd; j1++) {
          const c = cost[k][j0] + levenshtein(alt, s.slice(j0, j1))
          if (c < cost[k + 1][j1]) {
            cost[k + 1][j1] = c
            choice[k + 1][j1] = [j0, alt]
          }
        }
      }
    }

  // Far longer than the reading, such as a sentence typed for a word: nothing in it is close.
  if (!choice[P][n]) return item.answers[0]

  const picked: string[] = []
  for (let k = P, j = n; k > 0; k--) {
    const [j0, alt] = choice[k][j]!
    picked.push(alt)
    j = j0
  }
  return picked.reverse().join('')
}

/** A diff only helps when the answer was mostly right; otherwise the plain answer says it all. */
export function isNearMiss(ops: DiffOp[]): boolean {
  const expected = ops.filter((o) => o.type !== 'ins').length
  const same = ops.filter((o) => o.type === 'eq').length
  return expected >= 3 && same >= expected / 2
}

export function explainMistake(item: QuizItem, typed: string): DiffOp[] {
  return diffChars(normalize(typed), nearestSpelling(item, typed))
}
