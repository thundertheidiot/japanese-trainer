import type { Segment } from '../../lib/japanese/furigana'
import type { WordContext } from '../../lib/quiz/types'

/** word / expression come from JMdict; phrase from the curated list in phrases.ts; sentence from Tatoeba. */
export type VocabKind = 'word' | 'expression' | 'phrase' | 'sentence'

export const VOCAB_KINDS: { id: VocabKind; label: string; hint: string }[] = [
  { id: 'word', label: 'Words', hint: 'Common dictionary words' },
  { id: 'expression', label: 'Expressions', hint: 'Set expressions from the dictionary' },
  { id: 'phrase', label: 'Phrases', hint: 'Everyday phrases and greetings' },
  { id: 'sentence', label: 'Sentences', hint: 'Short example sentences (Tatoeba), easiest first' },
]

export interface VocabEntry {
  id: string
  kind: VocabKind
  /** Display form (kanji or kana). */
  text: string
  /** Kana reading; what the user types the romaji of. */
  reading: string
  /** Other accepted readings (何: なん besides なに), e.g. from Anki cards that list several. */
  altReadings?: string[]
  meaning: string
  /** Furigana breakdown when `text` contains kanji, else null. */
  segments: Segment[] | null
  /** Preferred answer spelling, when the automatic one reads badly. */
  romaji?: string
  /** Frequency rank among dictionary entries (0 = most common); -1 for phrases and sentences. */
  rank: number
  /** JLPT level: 5 = N5 (easiest) … 1 = N1; 0 = not on the lists. */
  jlpt: number
  /** Kana units of the reading (see lib/japanese/romaji.ts tokenize). */
  units: string[]
  /** The word in its card's example sentence. */
  context?: WordContext
}
