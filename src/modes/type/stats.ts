/** Typing-test numbers, monkeytype style: a "word" is 5 characters, spaces included. */

export interface TypedWord {
  typed: string
  correct: boolean
}

/** Words per minute from a character count. */
export function wpm(chars: number, ms: number): number {
  return ms > 0 ? chars / 5 / (ms / 60000) : 0
}

/** Characters counted for WPM: each word plus the space after it. Raw counts every word. */
export function typedChars(words: readonly TypedWord[], raw = false): number {
  return words.reduce((n, w) => n + (raw || w.correct ? w.typed.length + 1 : 0), 0)
}

/** Share of keystrokes that kept the word on track, 0–100. */
export function accuracy(correctKeys: number, keys: number): number {
  return keys ? (correctKeys / keys) * 100 : 100
}
