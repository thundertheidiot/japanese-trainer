import type { ReviewCard } from '../../server/types'
import { parseFurigana, type Segment } from '../lib/japanese/furigana'
import { cleanField } from '../sources/anki/notes'

/** Text with the studied word marked. */
export type Marked = { bold: boolean; segments: Segment[] }[]

export interface KaishiCard {
  word: string
  sentence: Marked
  wordFurigana: Segment[]
  meaning: string
  sentenceFurigana: Marked
  sentenceMeaning: string
  notes: string
  /** File names; '' when the card has none. */
  wordAudio: string
  sentenceAudio: string
  picture: string
}

/** Anki's furigana markup; a space before a word with a reading only marks where that word starts. */
const furigana = (html: string): Segment[] => parseFurigana(cleanField(html).replace(/ (?=[^\s[\]]+\[)/g, '')).segments

/** Splits on <b>, which is how Kaishi marks the word in its sentence. */
function marked(html: string): Marked {
  return html
    .split(/(<b\b[^>]*>[\s\S]*?<\/b>)/i)
    .map((part) => ({ bold: /^<b\b/i.test(part), segments: furigana(part) }))
    .filter((p) => p.segments.length)
}

const soundIn = (html: string) => /\[sound:([^\]]+)\]/.exec(html)?.[1] ?? ''
const imageIn = (html: string) => /<img[^>]*?\ssrc\s*=\s*["']?([^"'>]+)/i.exec(html)?.[1]?.replaceAll('&amp;', '&') ?? ''

/** The parts of a Kaishi 1.5k card, or null for another note type (the deck has a welcome note). */
export function kaishiCard(card: ReviewCard): KaishiCard | null {
  const f = new Map(card.fields.map((x) => [x.name, x.value]))
  const get = (name: string) => f.get(name) ?? ''
  if (!f.has('Word') || !f.has('Word Meaning')) return null
  return {
    word: cleanField(get('Word')),
    sentence: marked(get('Sentence')),
    wordFurigana: furigana(get('Word Furigana') || get('Word')),
    meaning: cleanField(get('Word Meaning')),
    sentenceFurigana: marked(get('Sentence Furigana') || get('Sentence')),
    sentenceMeaning: cleanField(get('Sentence Meaning')),
    notes: cleanField(get('Notes')),
    wordAudio: soundIn(get('Word Audio')),
    sentenceAudio: soundIn(get('Sentence Audio')),
    picture: imageIn(get('Picture')),
  }
}
