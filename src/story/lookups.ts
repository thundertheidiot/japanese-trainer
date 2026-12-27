import type { StoryLookup, StudyWord } from '../../server/types'
import { addLookups } from '../lib/lookups.svelte'
import type { Chunk } from './explain'
import { dictionary, type Lookup } from './words'

type Found = Omit<StoryLookup, 'day' | 'at' | 'joined'>

/** The words a tapped chunk is about: not names, particles or endings. Without a `lookup`, only those on cards. */
export function wordsIn(chunk: Chunk, words: StudyWord[], lookup?: Lookup): Found[] {
  return chunk.pieces.flatMap((p): Found[] => {
    if (p.kind === 'grammar' || p.kind === 'name') return []
    const mine: StudyWord[] = []
    // Two cards for one word, such as both kinds of 聞く, are one lookup. The parts of a compound are several.
    for (const w of words) if (p.cards.includes(w.id) && !mine.some((m) => m.text === w.text || m.reading === w.reading)) mine.push(w)
    if (mine.length) return mine.map(({ id, text, reading, meaning }) => ({ id, text, reading, meaning }))
    if (!lookup) return []
    const entry = lookup(p.base, p.reading)
    return [entry ? { id: entry.id, text: entry.text, reading: entry.reading, meaning: entry.meaning } : { id: `word:${p.base}|${p.reading}`, text: p.base, reading: p.reading, meaning: '' }]
  })
}

/** Notes that the meaning of a chunk was shown. */
export async function logLookup(day: string, chunk: Chunk, words: StudyWord[], at = Date.now()): Promise<void> {
  const log = (found: Found[]) => addLookups(found.map((w) => ({ ...w, day, at })))
  log(wordsIn(chunk, words))
  const lookup = await dictionary().catch(() => undefined)
  if (lookup) log(wordsIn(chunk, words, lookup))
}
