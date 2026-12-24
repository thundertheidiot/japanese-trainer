import AnkiSetup from './anki/AnkiSetup.svelte'
import KanaSetup from './kana/KanaSetup.svelte'
import type { QuizSource } from './types'
import VocabSetup from './vocab/VocabSetup.svelte'

/** Register new content sources here; they appear under Practice. */
export const SOURCES: QuizSource[] = [
  { id: 'kana', name: 'Kana', setup: KanaSetup },
  { id: 'vocab', name: 'Vocabulary', setup: VocabSetup },
  { id: 'anki', name: 'Anki', setup: AnkiSetup },
]

export function getSource(id: string): QuizSource {
  return SOURCES.find((s) => s.id === id) ?? SOURCES[0]
}
