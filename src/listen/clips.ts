import { skillId } from '../../server/schedule'
import type { ItemStat } from '../../server/types'
import type { VocabEntry } from '../data/vocab/types'
import { findNotes, type AnkiNote } from '../lib/anki'
import { isKana } from '../lib/japanese/kana'
import { compileReading } from '../lib/japanese/romaji'
import { shuffle } from '../lib/quiz/shuffle'
import type { ListenSettings } from '../lib/settings.svelte'
import { settings } from '../lib/settings.svelte'
import { guessFields, noteAudio, noteToEntries } from '../sources/anki/notes'
import { NOT_GRAMMAR, readingLookup } from '../sources/anki/words'

/** One recording to listen to. */
export interface Clip {
  noteId: number
  file: string
  /** What is said: the word or the sentence. */
  entry: VocabEntry
  /** The note's word, which is what gets the progress. */
  word: VocabEntry | null
}

/** History id for hearing a note's word, on its own or in its sentence. */
export const listenId = (clip: Clip) => skillId(`anki:${clip.noteId}`, 'listening')

/** The note's recording, or null when it has none that can be asked about. */
export function clipOf(note: AnkiNote, s: Pick<ListenSettings, 'what' | 'answer'>, lookup?: (text: string) => string | undefined): Clip | null {
  const map = settings.anki.fields[note.modelName] ?? guessFields(Object.keys(note.fields))
  const file = noteAudio(note, map)[s.what]
  const { entries } = noteToEntries(note, map, 0, lookup)
  const entry = entries.find((e) => e.kind === s.what)
  if (!file || !entry || (s.answer === 'meaning' && !entry.meaning)) return null
  return { noteId: note.noteId, file, entry, word: entries.find((e) => e.kind === 'word') ?? null }
}

/** Recordings on the cards matching an Anki search, and how many notes were looked at. */
export async function findClips(url: string, query: string, s: Pick<ListenSettings, 'what' | 'answer'>): Promise<{ clips: Clip[]; notes: number }> {
  const [notes, readings] = await Promise.all([findNotes(url, `(${query}) ${NOT_GRAMMAR}`), readingLookup()])
  return { clips: notes.map((n) => clipOf(n, s, (t) => readings.get(t))).filter((c) => !!c), notes: notes.length }
}

/** Clips for a round: due ones first (most overdue first), then ones never heard, then those due soonest. */
export function pickClips(clips: Clip[], count: number, history: Record<string, ItemStat>, now = Date.now()): Clip[] {
  const rank = (c: Clip) => {
    const s = history[listenId(c)]
    return !s ? 1 : s.due <= now ? 0 : 2
  }
  const due = (c: Clip) => history[listenId(c)]?.due ?? 0
  const sorted = shuffle(clips).sort((a, b) => rank(a) - rank(b) || due(a) - due(b))
  // Kaishi uses some sentences on two cards; the second time you'd know the answer.
  const seen = new Set<string>()
  return sorted.filter((c) => !seen.has(c.entry.text + c.entry.reading) && seen.add(c.entry.text + c.entry.reading)).slice(0, count)
}

/** Typed kana as romaji, so it's graded and compared like the rest. Anything else stays as typed. */
export function kanaToRomaji(typed: string): string {
  return [...typed].some(isKana) ? (compileReading(typed)?.canonical ?? typed) : typed
}
