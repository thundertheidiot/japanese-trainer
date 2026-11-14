import type { QuizItem } from './types'

export function normalize(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, '')
}

export function isCorrect(item: QuizItem, input: string): boolean {
  return item.answers.includes(normalize(input))
}

/** "chi (ti)" style label for showing the expected answer. */
export function answerLabel(item: QuizItem): string {
  const [main, ...alts] = item.answers
  return alts.length ? `${main} (${alts.join(', ')})` : main
}
