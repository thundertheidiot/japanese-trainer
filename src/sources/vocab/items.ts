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

/** Ids of the words that are written like another one of the same source: 方 (ほう) and 方 (かた). */
export function sharedSpellings(entries: Iterable<VocabEntry>): Set<string> {
  const byText = new Map<string, { ids: string[]; words: Set<string> }>()
  for (const e of entries) {
    if (e.kind !== 'word') continue
    const key = `${e.id.split(':', 1)[0]}|${e.text}`
    const g = byText.get(key) ?? { ids: [], words: new Set() }
    g.ids.push(e.id)
    // The same card twice is one word.
    g.words.add(`${e.reading}|${e.meaning}`)
    byText.set(key, g)
  }
  return new Set([...byText.values()].flatMap((g) => (g.words.size > 1 ? g.ids : [])))
}

export function toQuizItem(e: VocabEntry, opts: { showFurigana: boolean; shared?: Set<string> }): QuizItem | null {
  const compileOpts = { lenientParticles: e.kind !== 'word' }
  const compiled = compileReading(e.reading, compileOpts)
  if (!compiled) return null
  const alts = (e.altReadings ?? []).map((r) => compileReading(r, compileOpts)).filter((c) => !!c)
  // Any reading matches; the main one's parts still drive mistake explanations.
  const pattern = alts.length ? new RegExp([compiled, ...alts].map((c) => `(?:${c.pattern.source})`).join('|')) : compiled.pattern
  return {
    id: e.id,
    prompt: e.text,
    segments: opts.showFurigana && e.segments ? e.segments : undefined,
    reading: e.segments ? e.reading : undefined,
    meaning: e.meaning,
    answers: [e.romaji ?? compiled.canonical, ...alts.map((c) => c.canonical)],
    pattern,
    parts: compiled.parts,
    script: scriptOf(e),
    spaced: e.kind !== 'word',
    shared: opts.shared?.has(e.id) || undefined,
    context: e.context,
  }
}
