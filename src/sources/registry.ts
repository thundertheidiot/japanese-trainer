import KanaSetup from './kana/KanaSetup.svelte'
import type { QuizSource } from './types'
import WordsSetup from './WordsSetup.svelte'

/** Register new content sources here, and in the list in practice/PracticeFrame.svelte. Vocabulary is two of them on one page. */
export const SOURCES: QuizSource[] = [
  { id: 'kana', name: 'Kana', setup: KanaSetup },
  { id: 'vocab', name: 'Vocabulary', setup: WordsSetup },
  { id: 'anki', name: 'Anki', setup: WordsSetup },
]

export function getSource(id: string): QuizSource {
  return SOURCES.find((s) => s.id === id) ?? SOURCES[0]
}
