import type { QuizItem } from './types'

export function normalize(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, '').replace(/[’‘`]/g, "'")
}

export function isCorrect(item: QuizItem, input: string): boolean {
  const n = normalize(input)
  return item.answers.some((a) => normalize(a) === n) || (item.pattern?.test(n) ?? false)
}

/** "chi (ti)" style label for showing the expected answer. */
export function answerLabel(item: QuizItem): string {
  const [main, ...alts] = item.answers
  return alts.length ? `${main} (${alts.join(', ')})` : main
}

/**
 * Could `input` still grow into an accepted answer? Used for live feedback while typing.
 * For items with per-unit `parts`, walks the units so any mix of spellings counts.
 */
export function isPrefix(item: QuizItem, input: string): boolean {
  const s = normalize(input)
  if (!s) return true
  if (item.answers.some((a) => normalize(a).startsWith(s))) return true
  const parts = item.parts
  if (!parts) return false
  const failed = new Set<number>()
  const walk = (k: number, j: number): boolean => {
    if (j === s.length) return true
    if (k === parts.length) return false
    const key = k * (s.length + 1) + j
    if (failed.has(key)) return false
    const rest = s.slice(j)
    for (const alt of parts[k]) {
      if (alt.startsWith(rest)) return true
      if (rest.startsWith(alt) && walk(k + 1, j + alt.length)) return true
    }
    failed.add(key)
    return false
  }
  return walk(0, 0)
}

/**
 * Should Space type a space rather than submit? Only in multi-word items (sentences, phrases)
 * that have been started but aren't complete yet. Spaces never affect grading.
 */
export function spaceIsText(item: QuizItem, input: string): boolean {
  return !!item.spaced && normalize(input) !== '' && !isCorrect(item, input)
}
