import type { Segment } from '../japanese/furigana'

/** Colour/label category for an item. Matches `[data-script]` rules in app.css. */
export type ItemScript = 'hiragana' | 'katakana' | 'kanji' | 'mixed'

/** An example sentence, split around the word it's for (`word` is empty when the card doesn't mark it). */
export interface WordContext {
  before: string
  word: string
  after: string
}

/** One question in a quiz run. Sources (kana chart, vocab, …) produce these; modes consume them. */
export interface QuizItem {
  /** Unique within a run, e.g. "katakana:シ" or "vocab:学校|がっこう". */
  id: string
  /** Text shown as the question. */
  prompt: string
  /** Optional furigana breakdown of `prompt`; rendered instead of the plain prompt. */
  segments?: Segment[]
  /** Kana reading, when it differs from what `prompt` shows (kanji words). */
  reading?: string
  /** English meaning. Drills show it after the answer, or ask for it. */
  meaning?: string
  /** Accepted answers; `answers[0]` is shown as the correct one. */
  answers: string[]
  /** When set, any normalized input matching this is also accepted. */
  pattern?: RegExp
  /** Accepted spellings per unit (what `pattern` was built from); used to explain mistakes. */
  parts?: string[][]
  script: ItemScript
  /** Several words (phrases, sentences): Space types a space until the answer is complete. */
  spaced?: boolean
  /** Another word is written the same way (方: ほう, かた), so drills show something to tell them apart. */
  shared?: boolean
  context?: WordContext
}

export interface ItemResult {
  item: QuizItem
  /** Every answer given, in order ("" = skipped). */
  attempts: string[]
  /** The wrong ones among them, without skips. */
  wrong: string[]
  /** Answered correctly on the first attempt. */
  firstTry: boolean
}

export interface QuizResult {
  items: ItemResult[]
  /** Speed typing only; `ms` counts from the first key. */
  typing?: { wpm: number; accuracy: number; ms: number }
}
