import type { VocabEntry } from '../../data/vocab/types'
import { findNotes } from '../../lib/anki'
import { settings } from '../../lib/settings.svelte'
import { loadVocab } from '../vocab/load'
import { guessFields, noteToEntries } from './notes'

let lookup: Promise<Map<string, string>> | null = null

/** Kanji word → reading from the built-in dictionary, for notes without a reading field. */
export function readingLookup(): Promise<Map<string, string>> {
  return (lookup ??= loadVocab().then((entries) => {
    const m = new Map<string, string>()
    for (const e of entries) if (e.kind === 'word' && e.segments && !m.has(e.text)) m.set(e.text, e.reading)
    return m
  }))
}

/** Anki searches for the cards to practice with. */
export const WINDOWS = [
  { id: 'rated:2:1', label: 'Failed since yesterday' },
  { id: 'rated:1', label: "Today's cards" },
  { id: 'rated:7', label: "This week's cards" },
  { id: 'introduced:7', label: 'New this week' },
  { id: '-is:new', label: 'Everything studied' },
]

/** Grammar cards hold questions and drills, not words. */
export const NOT_GRAMMAR = '-deck:*grammar*'

/** Words on the cards matching an Anki search, one entry per word and meaning (聞く "to ask" and 聞く "to hear" are two). */
export async function findWords(url: string, query: string): Promise<VocabEntry[]> {
  const [notes, readings] = await Promise.all([findNotes(url, `(${query}) ${NOT_GRAMMAR}`), readingLookup()])
  const seen = new Set<string>()
  const out: VocabEntry[] = []
  notes.forEach((n, i) => {
    const map = settings.anki.fields[n.modelName] ?? guessFields(Object.keys(n.fields))
    for (const e of noteToEntries(n, map, i, (t) => readings.get(t)).entries) {
      const key = `${e.text}|${e.reading}|${e.meaning}`
      if (e.kind !== 'word' || seen.has(key)) continue
      seen.add(key)
      out.push(e)
    }
  })
  return out
}
