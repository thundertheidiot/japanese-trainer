import type { VocabEntry } from '../../data/vocab/types'
import { alignFurigana, parseFurigana, type Segment } from '../../lib/japanese/furigana'
import { isKana } from '../../lib/japanese/kana'
import { compileReading, tokenize } from '../../lib/japanese/romaji'
import type { WordContext } from '../../lib/quiz/types'
import type { AnkiNote } from '../../lib/anki'

/** What a note field is used for. Every role is optional except `text` (or `furigana`). */
export type Role = 'text' | 'reading' | 'furigana' | 'meaning' | 'sentence' | 'sentenceMeaning'
export type FieldMap = Partial<Record<Role, string>>

export const ROLES: { id: Role; label: string; hint: string }[] = [
  { id: 'text', label: 'Word', hint: 'The word as written, e.g. 本当' },
  { id: 'reading', label: 'Reading', hint: 'Its kana reading, e.g. ほんとう' },
  { id: 'furigana', label: 'Word furigana', hint: 'Anki furigana markup, e.g. 本[ほん] 当[とう]; used before Word + Reading' },
  { id: 'meaning', label: 'Meaning', hint: 'English meaning' },
  { id: 'sentence', label: 'Sentence', hint: 'Example sentence, ideally with furigana markup' },
  { id: 'sentenceMeaning', label: 'Sentence meaning', hint: 'English translation of the sentence' },
]

/** Best guess at which field plays which role, from the field names. */
export function guessFields(fields: string[]): FieldMap {
  const find = (re: RegExp, not?: RegExp) => fields.find((f) => re.test(f) && !not?.test(f))
  const sentenceish = /sentence|example|cloze|audio|sound|image|picture/i
  return {
    text:
      find(/^(word|expression|vocab(ulary)?|kanji|japanese|front|term)$/i) ??
      find(/(word|expression|vocab|kanji)$/i, /reading|furigana|meaning|audio|spaced|cloze/i) ??
      fields[0],
    reading: find(/reading|kana|hiragana|yomi/i, /sentence|furigana|cloze/i),
    furigana: find(/furigana/i, /sentence/i),
    meaning: find(/meaning|english|translation|definition|gloss|^back$/i, sentenceish),
    sentence: find(/sentence.*furigana|example.*furigana/i) ?? find(/^(sentence|example)$/i),
    sentenceMeaning: find(/(sentence|example).*(meaning|english|translation)/i),
  }
}

export interface NoteAudio {
  word?: string
  sentence?: string
}

/** Files with the recordings of a note's word and sentence, from the names of the fields holding them. */
export function noteAudio(note: AnkiNote, map: FieldMap): NoteAudio {
  const names = Object.keys(note.fields)
  const sound = /audio|sound|pronunciation/i
  const sentenceish = /sentence|example|context/i
  const file = (name: string | undefined) => (name ? soundIn(note.fields[name]?.value ?? '') : undefined)
  return {
    // Decks without a field for it often put the recording next to the text.
    word: file(names.find((f) => sound.test(f) && !sentenceish.test(f))) ?? file(map.text),
    sentence: file(names.find((f) => sound.test(f) && sentenceish.test(f))) ?? file(map.sentence),
  }
}

/** First [sound:…] file in a field. */
const soundIn = (html: string) => /\[sound:([^\]]+)\]/.exec(html)?.[1].replaceAll('&amp;', '&')

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Field HTML → plain text: drops [sound:…], tags and entities. */
export function cleanField(html: string | undefined): string {
  return (html ?? '')
    .replace(/\[sound:[^\]]*\]/g, '')
    .replace(/<br\s*\/?>|<\/(div|p|li)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(1).replace(/^x/i, ''), /^#x/i.test(e) ? 16 : 10)) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Anki's furigana markup ("その 話[はなし]は本[ほん] 当[とう]") → text, reading and segments.
 * Spaces there only separate a reading's base from what comes before, so they're dropped.
 */
export function parseAnkiFurigana(html: string) {
  // Dialogue lines ("A「…」 B「…」") lose their speaker letters.
  const text = cleanField(html).replace(/(^|[\s」])[A-ZＡ-Ｚ][:：]?(?=「)/g, '$1')
  return parseFurigana(text.replace(/\s+/g, ''))
}

const quizzable = (reading: string) => !!tokenize(reading)?.length && !!compileReading(reading)
const allKana = (s: string) => [...s].every((c) => isKana(c) || /[\s、。！？!?・〜～「」『』（）()…]/u.test(c))

/** First reading when a field lists several ("ほんとう、ほんと"). */
const splitReadings = (s: string) => s.split(/[、,;；／/・\s]+/).filter(Boolean)

/**
 * Readings spelled out by furigana whose rubies may list alternatives (何[なに・なん]):
 * the first is every ruby's first choice, then one per other choice.
 */
function furiganaReadings(segments: Segment[]): string[] {
  const choices = segments.map((s) => (s.ruby ? splitReadings(s.ruby) : [s.text]))
  const first = choices.map((c) => c[0] ?? '')
  const out = [first.join('')]
  choices.forEach((c, i) => {
    for (const alt of c.slice(1)) out.push(first.map((f, j) => (j === i ? alt : f)).join(''))
  })
  return out
}

/** The example sentence without furigana, split around the word the card has in bold. */
function contextOf(html: string | undefined): WordContext | undefined {
  const m = /^([\s\S]*?)<b\b[^>]*>([\s\S]*?)<\/b>([\s\S]*)$/i.exec(html ?? '')
  const [before, word, after] = (m?.slice(1) ?? [html, '', '']).map((s) => parseAnkiFurigana(s ?? '').text)
  return before || word ? { before, word, after } : undefined
}

export interface NoteEntries {
  entries: VocabEntry[]
  /** Parts of the note that couldn't be turned into quizzable text (no reading, odd characters). */
  skipped: number
}

/**
 * Turns one note into a word entry and/or a sentence entry.
 * `lookup` finds a reading for a kanji word when the note has neither furigana nor a reading field.
 */
export function noteToEntries(note: AnkiNote, map: FieldMap, rank: number, lookup?: (text: string) => string | undefined): NoteEntries {
  const field = (role: Role) => (map[role] ? note.fields[map[role]!]?.value : undefined)
  const entries: VocabEntry[] = []
  let skipped = 0

  // Word
  let text = ''
  let readings: string[] = []
  let segments: Segment[] | null = null
  const furi = cleanField(field('furigana'))
  const listed = splitReadings(cleanField(field('reading')))
  if (furi.includes('[')) {
    const p = parseAnkiFurigana(furi)
    text = p.text
    readings = furiganaReadings(p.segments)
    segments = p.segments.some((s) => s.ruby) ? p.segments : null
  } else {
    text = cleanField(field('text')) || furi
    if (allKana(text)) readings = [text]
    else readings = listed.length ? [...listed] : [lookup?.(text) ?? '']
    if (readings[0] && !allKana(text)) segments = alignFurigana(text, readings[0])
  }
  // Every reading the note lists is accepted (四: よん, し), not only the one in the furigana.
  if (!allKana(text)) readings.push(...listed)
  readings = [...new Set(readings)].filter(quizzable)
  const [reading, ...altReadings] = readings
  if (text) {
    if (reading) {
      entries.push({
        id: `anki:${note.noteId}`,
        kind: 'word',
        text,
        reading,
        altReadings: altReadings.length ? altReadings : undefined,
        meaning: cleanField(field('meaning')),
        segments,
        rank,
        jlpt: 0,
        units: tokenize(reading)!,
        context: contextOf(field('sentence')),
      })
    } else skipped++
  }

  // Example sentence
  const sentence = cleanField(field('sentence'))
  if (sentence) {
    const p = parseAnkiFurigana(sentence)
    p.reading = furiganaReadings(p.segments)[0]
    if (quizzable(p.reading)) {
      entries.push({
        id: `anki:${note.noteId}:sentence`,
        kind: 'sentence',
        text: p.text,
        reading: p.reading,
        meaning: cleanField(field('sentenceMeaning')),
        segments: p.segments.some((s) => s.ruby) ? p.segments : null,
        rank,
        jlpt: 0,
        units: tokenize(p.reading)!,
      })
    } else skipped++
  }
  return { entries, skipped }
}

/** Anki search for the chosen deck and scope, plus any extra search text. */
export function buildQuery(deck: string, scope: AnkiScope, extra: string): string {
  const parts = [deck ? `"deck:${deck.replace(/"/g, '\\"')}"` : '', SCOPES.find((s) => s.id === scope)?.query ?? '', extra.trim()]
  return parts.filter(Boolean).join(' ') || 'deck:*'
}

export type AnkiScope = 'studied' | 'week' | 'month' | 'all'
export const SCOPES: { id: AnkiScope; label: string; query: string }[] = [
  { id: 'studied', label: "Cards I've studied", query: '-is:new' },
  { id: 'week', label: 'Reviewed in the last 7 days', query: 'rated:7' },
  { id: 'month', label: 'Learned in the last 30 days', query: 'introduced:30' },
  { id: 'all', label: 'All cards, new ones too', query: '' },
]
