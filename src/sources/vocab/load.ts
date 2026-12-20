import { PHRASES } from '../../data/vocab/phrases'
import type { VocabEntry, VocabKind } from '../../data/vocab/types'
import { alignFurigana, parseFurigana } from '../../lib/japanese/furigana'
import { compileReading, tokenize } from '../../lib/japanese/romaji'

type RawEntry = [text: string, reading: string, gloss: string, isPhrase: number]

let cache: Promise<VocabEntry[]> | null = null
let sentenceCache: Promise<VocabEntry[]> | null = null

/** Loads (once) the Tatoeba sentences, a separate lazy chunk only fetched when they're wanted. */
export function loadSentences(): Promise<VocabEntry[]> {
  return (sentenceCache ??= buildSentences())
}

type RawSentence = [src: string, spokenWords: string, english: string, jlpt: number]

async function buildSentences(): Promise<VocabEntry[]> {
  const { default: data } = await import('../../data/vocab/sentences.json')
  const out: VocabEntry[] = []
  for (const [src, spoken, english, jlpt] of data.entries as RawSentence[]) {
    const { text, reading, segments } = parseFurigana(src)
    const units = tokenize(reading)
    if (!units || !compileReading(reading)) continue
    // Spaced answer, e.g. "kyou wa samui desu"; any spacing (or none) is accepted when typing.
    const words = spoken.split(' ').map((w) => compileReading(w)?.canonical)
    out.push({
      id: `sentence:${text}`,
      kind: 'sentence',
      text,
      reading,
      meaning: english,
      segments: segments.some((s) => s.ruby) ? segments : null,
      romaji: words.every(Boolean) ? words.join(' ') : undefined,
      rank: -1,
      jlpt,
      units,
    })
  }
  return out
}

/** Loads (once) the dictionary + curated phrases. The dictionary is a separate lazy chunk. */
export function loadVocab(): Promise<VocabEntry[]> {
  return (cache ??= build())
}

async function build(): Promise<VocabEntry[]> {
  const [{ default: dict }, { default: jlpt }] = await Promise.all([
    import('../../data/vocab/vocab.json'),
    import('../../data/vocab/jlpt.json'),
  ])
  const levels = jlpt.levels as Record<string, number>
  const out: VocabEntry[] = []

  for (const p of PHRASES) {
    const { text, reading, segments } = parseFurigana(p.src)
    const units = tokenize(reading)
    if (!units) continue
    const hasKanji = segments.some((s) => s.ruby)
    out.push({
      id: `phrase:${p.src}`,
      kind: 'phrase',
      text,
      reading,
      meaning: p.meaning,
      segments: hasKanji ? segments : null,
      romaji: p.romaji,
      rank: -1,
      jlpt: 0,
      units,
    })
  }

  // Entries are stored most common first, so the index is the frequency rank.
  for (const [rank, [text, reading, gloss, isPhrase]] of (dict.entries as RawEntry[]).entries()) {
    const units = tokenize(reading)
    if (!units || !compileReading(reading)) continue // e.g. readings ending in っ
    const kind: VocabKind = isPhrase ? 'expression' : 'word'
    out.push({
      id: `vocab:${text}|${reading}`,
      kind,
      text: text || reading,
      reading,
      meaning: gloss,
      segments: text ? alignFurigana(text, reading) : null,
      rank,
      jlpt: levels[`${text}|${reading}`] ?? 0,
      units,
    })
  }
  return out
}
