import type { ScriptId } from '../../data/kana'

/** One question in a quiz run. */
export interface QuizItem {
  /** Unique across scripts, e.g. "katakana:シ". */
  id: string
  kana: string
  answers: string[]
  script: ScriptId
  /** Selection key of the row this came from. */
  rowKey: string
}

export interface ItemResult {
  item: QuizItem
  /** Every answer given, in order ("" = skipped). */
  attempts: string[]
  /** Answered correctly on the first attempt. */
  firstTry: boolean
}

export interface QuizResult {
  items: ItemResult[]
}
