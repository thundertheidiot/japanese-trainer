import { skillId } from '../../server/schedule'
import type { ItemStat, PracticeSentence, StudyWord } from '../../server/types'
import type { VocabEntry } from '../data/vocab/types'
import { findNotes, type AnkiNote } from '../lib/anki'
import type { Segment } from '../lib/japanese/furigana'
import { hasMeaning } from '../lib/quiz/meaning'
import { shuffle } from '../lib/quiz/shuffle'
import type { ListenSettings } from '../lib/settings.svelte'
import { server } from '../lib/server.svelte'
import { settings } from '../lib/settings.svelte'
import { speech } from '../lib/speech.svelte'
import { premadeSentences, type PremadeQuestion } from '../sentences/premade'
import { guessFields, noteAudio, noteToEntries, parseAnkiFurigana } from '../sources/anki/notes'
import { NOT_GRAMMAR, readingLookup } from '../sources/anki/words'

/** One recording to listen to. */
export interface CardClip {
  noteId: number
  file: string
  /** What is said: the word or the sentence. */
  entry: VocabEntry
  /** The note's word, which is what gets the progress. */
  word: VocabEntry | null
}

/** A premade sentence, read by a voice. */
export interface SpokenClip {
  spoken: Segment[]
  entry: VocabEntry
  sentence: PracticeSentence
  /** Those the answer counts for. */
  words: StudyWord[]
  /** Those you don't study yet. */
  fresh: StudyWord[]
}

export type Clip = CardClip | SpokenClip

/** Whether anything here can read Japanese aloud. */
export const hasVoice = (): boolean => server.voice || speech.hasJapaneseVoice
/** Where the recordings come from. Without a voice only the cards have any. */
export const listenSource = (): ListenSettings['source'] => (hasVoice() ? settings.listen.source : 'anki')

export function spokenClip({ sentence, words, fresh }: PremadeQuestion): SpokenClip {
  const { text, reading, segments } = parseAnkiFurigana(sentence.ja)
  return {
    spoken: segments, sentence, words, fresh,
    entry: { id: `premade:${text}`, kind: 'sentence', text, reading, meaning: sentence.en, segments: text === reading ? null : segments, rank: -1, jlpt: 0, units: [] },
  }
}

/** Premade sentences for a round, with words from an Anki search, or due by ear. Works without any cards too. */
export async function findSpoken(url: string, window: string, count: number, history: Record<string, ItemStat>, now = Date.now()): Promise<SpokenClip[]> {
  const due = (id: string) => (history[skillId(id, 'listening')]?.due ?? Infinity) <= now
  return (await premadeSentences(url, window, count, settings.sentences.newWords, due)).map(spokenClip)
}

/** History id for hearing a note's word, on its own or in its sentence. */
export const listenId = (clip: Pick<CardClip, 'noteId'>) => skillId(`anki:${clip.noteId}`, 'listening')

/** The note's recording, or null when it has none that can be asked about. */
export function clipOf(note: AnkiNote, s: Pick<ListenSettings, 'what' | 'answer'>, lookup?: (text: string) => string | undefined): CardClip | null {
  const map = settings.anki.fields[note.modelName] ?? guessFields(Object.keys(note.fields))
  const file = noteAudio(note, map)[s.what]
  const { entries } = noteToEntries(note, map, 0, lookup)
  const entry = entries.find((e) => e.kind === s.what)
  if (!file || !entry || (s.answer === 'meaning' && !(s.what === 'word' ? hasMeaning(entry.meaning) : entry.meaning))) return null
  return { noteId: note.noteId, file, entry, word: entries.find((e) => e.kind === 'word') ?? null }
}

/** Recordings on the cards matching an Anki search, and how many notes were looked at. */
export async function findClips(url: string, query: string, s: Pick<ListenSettings, 'what' | 'answer'>): Promise<{ clips: CardClip[]; notes: number }> {
  const [notes, readings] = await Promise.all([findNotes(url, `(${query}) ${NOT_GRAMMAR}`), readingLookup()])
  return { clips: notes.map((n) => clipOf(n, s, (t) => readings.get(t))).filter((c) => !!c), notes: notes.length }
}

/** Kaishi uses some sentences on two cards; the second time you'd know the answer. */
export function distinctClips(clips: CardClip[]): CardClip[] {
  const seen = new Set<string>()
  return clips.filter((c) => !seen.has(c.entry.text + c.entry.reading) && seen.add(c.entry.text + c.entry.reading))
}

/** Clips for a round: due ones first (most overdue first), then ones never heard, then those due soonest. */
export function pickClips(clips: CardClip[], count: number, history: Record<string, ItemStat>, now = Date.now()): CardClip[] {
  const rank = (c: CardClip) => {
    const s = history[listenId(c)]
    return !s ? 1 : s.due <= now ? 0 : 2
  }
  const due = (c: CardClip) => history[listenId(c)]?.due ?? 0
  const sorted = shuffle(clips).sort((a, b) => rank(a) - rank(b) || due(a) - due(b))
  return distinctClips(sorted).slice(0, count)
}
