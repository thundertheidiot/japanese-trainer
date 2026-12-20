import type { VocabEntry } from '../../data/vocab/types'
import { isHiragana, isKatakana } from '../../lib/japanese/kana'
import { compileReading } from '../../lib/japanese/romaji'
import type { ItemScript, QuizItem } from '../../lib/quiz/types'

function scriptOf(e: VocabEntry): ItemScript {
  if (e.segments) return 'kanji'
  const chars = [...e.reading].filter((c) => isHiragana(c) || isKatakana(c))
  if (chars.every(isHiragana)) return 'hiragana'
  if (chars.every(isKatakana)) return 'katakana'
  return 'mixed'
}

export function toQuizItem(e: VocabEntry, opts: { showFurigana: boolean }): QuizItem | null {
  const compiled = compileReading(e.reading, { lenientParticles: e.kind !== 'word' })
  if (!compiled) return null
  return {
    id: e.id,
    prompt: e.text,
    segments: opts.showFurigana && e.segments ? e.segments : undefined,
    reading: e.segments ? e.reading : undefined,
    meaning: e.meaning,
    answers: [e.romaji ?? compiled.canonical],
    pattern: compiled.pattern,
    parts: compiled.parts,
    script: scriptOf(e),
    spaced: e.kind !== 'word',
  }
}
