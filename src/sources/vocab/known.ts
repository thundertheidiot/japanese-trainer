import type { VocabEntry } from '../../data/vocab/types'

/** What the studied Anki cards say you can read. */
export interface Known {
  kanji: Set<string>
  /** The words on the cards, as `text|reading`. */
  words: Set<string>
}

const KANJI = /\p{Script=Han}/u
/** 々 repeats the kanji before it, so there is nothing more to know. */
const isKanji = (c: string) => c !== '々' && KANJI.test(c)

/** Only the words themselves count: a card's example sentence can have kanji you haven't got to yet. */
export function knownFrom(cards: VocabEntry[]): Known {
  return {
    kanji: new Set(cards.flatMap((e) => [...e.text].filter(isKanji))),
    words: new Set(cards.flatMap((e) => [e.reading, ...(e.altReadings ?? [])].map((r) => `${e.text}|${r}`))),
  }
}

/** Entries written in kana and known kanji only, without the cards' own words when `skipCards` is on. */
export function filterKnown(entries: VocabEntry[], known: Known, skipCards: boolean): VocabEntry[] {
  return entries.filter(
    (e) => [...e.text].every((c) => !isKanji(c) || known.kanji.has(c)) && !(skipCards && known.words.has(`${e.text}|${e.reading}`)),
  )
}
