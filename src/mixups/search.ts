import type { VocabEntry } from '../data/vocab/types'
import { toHiragana } from '../lib/japanese/kana'
import { compileReading } from '../lib/japanese/romaji'
import { glosses } from '../lib/quiz/meaning'
import { toQuizItem } from '../sources/vocab/items'
import { kanaWords, type Word } from './words'

const MAX_FOUND = 6

interface Entry {
  prompt: string
  /** In hiragana. */
  kana: string
  romaji: string[]
  /** Without "to". */
  glosses: string[]
  word: () => Word | null
}
export type SearchIndex = Entry[]

const bare = (gloss: string) => gloss.replace(/^to /, '')

/** Everything a pair can be made of: kana, the words on your cards, then the rest of the dictionary, most common first. */
export function searchIndex(studied: Word[], dictionary: VocabEntry[]): SearchIndex {
  const entry = (prompt: string, reading: string, romaji: string[], meaning: string | undefined, word: Entry['word']): Entry =>
    ({ prompt, kana: toHiragana(reading), romaji, glosses: glosses(meaning).map(bare), word })
  const key = (prompt: string, reading: string) => `${prompt}|${reading}`
  const have = new Set(studied.map((w) => key(w.prompt, w.reading ?? w.prompt)))
  return [
    ...[...kanaWords, ...studied].map((w) => entry(w.prompt, w.reading ?? w.prompt, w.answers, w.meaning, () => w)),
    ...dictionary
      .filter((e) => !have.has(key(e.text, e.reading)))
      .map((e) => entry(e.text, e.reading, [e.romaji ?? compileReading(e.reading)?.canonical ?? ''], e.meaning, () => toQuizItem(e, { showFurigana: true }))),
  ]
}

/** Finds words by how they're written, their reading in kana or romaji, or a meaning. Best fits first. */
export function searchWords(index: SearchIndex, query: string): Word[] {
  const text = query.trim().toLowerCase()
  if (!text) return []
  const kana = toHiragana(text)
  const gloss = bare(text)
  const fit = (e: Entry): number => {
    if (e.prompt === text) return 0
    if (e.kana === kana || e.romaji.includes(text)) return 1
    if (e.glosses.includes(gloss)) return 2
    return e.prompt.startsWith(text) || e.kana.startsWith(kana) ? 3 : -1
  }
  const found: Entry[][] = [[], [], [], []]
  for (const e of index) {
    const f = fit(e)
    if (f >= 0 && found[f].length < MAX_FOUND) found[f].push(e)
  }
  return found.flat().slice(0, MAX_FOUND).flatMap((e) => e.word() ?? [])
}
