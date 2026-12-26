import { splitSkill } from '../../server/schedule'
import type { PairWord, StudyEvent } from '../../server/types'
import { SCRIPTS } from '../data/kana'
import { findNotes, invoke, type AnkiNote } from '../lib/anki'
import { alignFurigana, type Segment } from '../lib/japanese/furigana'
import { compileReading } from '../lib/japanese/romaji'
import { rowKey } from '../lib/quiz/selection'
import type { QuizItem } from '../lib/quiz/types'
import { settings } from '../lib/settings.svelte'
import { cleanField, guessFields, noteAudio, noteToEntries, parseAnkiFurigana, type FieldMap, type NoteAudio } from '../sources/anki/notes'
import { NOT_GRAMMAR, readingLookup } from '../sources/anki/words'
import { buildKanaPool } from '../sources/kana/pool'
import { toQuizItem } from '../sources/vocab/items'

export interface Sentence {
  /** In order; `hit` marks the studied word, in the form it has here. */
  parts: { segments: Segment[]; hit: boolean }[]
  text: string
  en: string
}

/** Something that can be mixed up: a kana or a word. */
export interface Word extends QuizItem {
  sentence?: Sentence
  /** Files with the card's recordings. */
  audio?: NoteAudio
}

/** From the Listen tab, where the prompt may be a whole sentence. */
export const isHeard = (e: Pick<StudyEvent, 'mode'>) => e.mode === 'listen' || e.mode === 'dictation'

export const isKana = (w: Pick<Word, 'id'>) => /^(hiragana|katakana):/.test(w.id)

export const kanaWords: Word[] = buildKanaPool(SCRIPTS.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => rowKey(s.id, g.id, r.id)))))

/** A card's example sentence, or one written like it. The studied word is the part in bold. */
export function parseSentence(html: string, en: string, furigana: (piece: string) => { segments: Segment[] } = parseAnkiFurigana): Sentence | undefined {
  // Every other piece was between <b> and </b>.
  const parts = html
    .split(/<\/?(?:b|strong)(?:\s[^>]*)?>/i)
    .map((piece, i) => ({ segments: furigana(piece).segments, hit: i % 2 === 1 }))
    .filter((p) => p.segments.length)
  const text = parts.flatMap((p) => p.segments.map((s) => s.text)).join('')
  return text ? { parts, text, en } : undefined
}

/**
 * The words on these notes. Unlike `findWords`, words with the same spelling and reading are all
 * kept: よく (well) and よく (often) are what this is about.
 */
export function wordsOf(notes: AnkiNote[], fieldsFor: (n: AnkiNote) => FieldMap, lookup?: (text: string) => string | undefined): Word[] {
  return notes.flatMap((n, i) => {
    const map = fieldsFor(n)
    const field = (name?: string) => (name ? n.fields[name]?.value : '') ?? ''
    const entry = noteToEntries(n, map, i, lookup).entries.find((e) => e.kind === 'word')
    const item = entry && toQuizItem(entry, { showFurigana: true })
    return item ? [{ ...item, audio: noteAudio(n, map), sentence: parseSentence(field(map.sentence), cleanField(field(map.sentenceMeaning))) }] : []
  })
}

/** Every studied word, and the ids of those failed in Anki in the last 30 days. */
export async function loadStudied(url: string): Promise<{ words: Word[]; failed: Set<string> }> {
  const [notes, failed, readings] = await Promise.all([
    findNotes(url, `-is:new ${NOT_GRAMMAR}`),
    invoke<number[]>(url, 'findNotes', { query: `rated:30:1 ${NOT_GRAMMAR}` }),
    readingLookup(),
  ])
  const fields = (n: AnkiNote) => settings.anki.fields[n.modelName] ?? guessFields(Object.keys(n.fields))
  return { words: wordsOf(notes, fields, (t) => readings.get(t)), failed: new Set(failed.map((id) => `anki:${id}`)) }
}

/** A word known only from an answer or a pair, such as one from the dictionary. */
function wordFrom(e: Omit<PairWord, 'id'>, id: string): Word | null {
  const compiled = compileReading(e.reading ?? e.prompt)
  if (!compiled) return null
  return {
    id, prompt: e.prompt, reading: e.reading, meaning: e.meaning, answers: [compiled.canonical], pattern: compiled.pattern,
    segments: e.reading ? alignFurigana(e.prompt, e.reading) : undefined, script: e.reading ? 'kanji' : 'mixed',
  }
}

/**
 * Finds words by item id. Dictionary words count as the card for the same word, so that a word
 * practiced in two places is on the map once.
 */
export class WordIndex {
  readonly words: Word[]
  readonly #byId: Map<string, Word>

  /** `paired`: words in pairs you added, which may be on no card and have no answers yet. */
  constructor(studied: Word[], answers: StudyEvent[], paired: PairWord[] = []) {
    this.#byId = new Map([...kanaWords, ...studied].map((w) => [w.id, w]))
    const add = (id: string, e: Omit<PairWord, 'id'>) => {
      // Whole sentences and grammar points are recorded too, but they aren't words.
      if (this.#byId.has(id) || !/^(anki|vocab|phrase):/.test(id) || id.endsWith(':sentence')) return
      const same = studied.filter((w) => w.prompt === e.prompt && (w.reading ?? w.prompt) === (e.reading ?? e.prompt))
      const word = same.length === 1 ? same[0] : wordFrom(e, id)
      if (word) this.#byId.set(id, word)
    }
    for (const e of answers) if (!isHeard(e)) add(splitSkill(e.itemId).id, e)
    for (const w of paired) add(w.id, w)
    this.words = [...new Set(this.#byId.values())]
  }

  get(itemId: string): Word | undefined {
    return this.#byId.get(splitSkill(itemId).id)
  }
}
