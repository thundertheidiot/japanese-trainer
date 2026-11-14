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
