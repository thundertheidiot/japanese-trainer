import type { Direction, PracticeSentence, StudyWord } from '../../server/types'
import type { VocabEntry } from '../data/vocab/types'
import { parseFurigana } from '../lib/japanese/furigana'
import { compileReading, kanaToRomaji } from '../lib/japanese/romaji'
import { normalize } from '../lib/quiz/answer'
import { sharedState } from '../lib/persisted.svelte'
import { shuffle } from '../lib/quiz/shuffle'
import { findWords } from '../sources/anki/words'
import { loadVocab } from '../sources/vocab/load'

/** Sentences that come with the app, to translate or to listen to. */
export interface Premade {
  /** Japanese with 漢字[かんじ] furigana markup. */
  ja: string
  en: string
  /** Other right translations. Articles, contractions and punctuation don't matter. */
  also?: string[]
  /** Other right ways to say it in Japanese. */
  alsoJa?: string[]
  /** Kaishi words in it, in dictionary form, as `text|reading`, or `text|reading|meaning` where the dictionary doesn't have it. */
  words: string[]
  /** The words that aren't in Kaishi, in the same form. */
  others?: string[]
}

export const loadPremade = (): Promise<Premade[]> => import('../data/practice/sentences.json').then((m) => m.default.sentences)

/** How often each was picked. */
const picks = sharedState<Record<string, number>>('japanese:premade:v1', {})

/** How many words you haven't studied a sentence may have. There may be too few without any, so those with the fewest follow. */
export const NEW_WORDS = [
  { id: 0, label: 'As few as possible' },
  { id: 1, label: 'Up to 1' },
  { id: 2, label: 'Up to 2' },
  { id: 99, label: 'Any number' },
]

/**
 * Sentences with no more than `most` words you don't study first, then those with the wanted or due words, then ones not picked yet, then those with
 * due words, then those with the fewest words you don't study, and of those the easy ones.
 * Without any cards nobody knows which words are new, so they go by the list, which begins with the easy ones.
 */
export function pick(all: Premade[], wanted: Studied, studied: Studied, count: number, due: (word: string) => boolean = () => false, most = 0): Premade[] {
  const unknown = (p: Premade) => (studied.size ? [...p.words, ...(p.others ?? [])].filter((w) => !studied.has(w)).length : 0)
  const rank = (p: Premade, i: number) => {
    const n = unknown(p)
    // By the hundred, which leaves something to chance.
    return [Math.max(0, n - most), Number(!p.words.some((w) => wanted.has(w) || due(w))), picks.state[p.ja] ?? 0, Number(!p.words.some(due)), n, n && Math.floor(i / 100)]
  }
  const listed = all.map((p, i) => ({ p, by: rank(p, i) }))
  const ranked = studied.size ? shuffle(listed) : listed
  ranked.sort((a, b) => a.by.map((n, i) => n - b.by[i]).find((d) => d) ?? 0)
  const out = ranked.slice(0, count).map((r) => r.p)
  picks.update(() => out.forEach((p) => (picks.state[p.ja] = (picks.state[p.ja] ?? 0) + 1)))
  return out
}

export interface Studied {
  size: number
  /** Takes a word as in `Premade.words`. */
  has: (word: string) => boolean
}

const isKana = (s: string) => /^[ぁ-ゖァ-ヺー]+$/u.test(s)

/** たくさん and 沢山 are one word: with the same reading, only two different kanji spellings are two. */
export function studiedWords(cards: Pick<VocabEntry, 'text' | 'reading' | 'altReadings'>[]): Studied {
  const keys = new Set(cards.flatMap(keysOf))
  const readings = new Set(cards.flatMap((e) => [e.reading, ...(e.altReadings ?? [])]))
  const inKana = new Set(cards.filter((e) => isKana(e.text)).map((e) => e.reading))
  return {
    size: cards.length,
    has(word) {
      const [text, reading] = word.split('|')
      return keys.has(keyOf(word)) || inKana.has(reading) || (isKana(text) && readings.has(reading))
    },
  }
}

/** Without the meaning. */
const keyOf = (word: string) => word.split('|', 2).join('|')

function ownWord(word: string): StudyWord[] {
  const [text, reading, meaning] = word.split('|')
  return meaning ? [{ id: `vocab:${text}|${reading}`, text, reading, meaning }] : []
}

const keysOf = (e: Pick<VocabEntry, 'text' | 'reading' | 'altReadings'>) => [e.reading, ...(e.altReadings ?? [])].map((r) => `${e.text}|${r}`)

export interface PremadeQuestion {
  sentence: PracticeSentence
  /** Those the answer counts for: the ones you study, or all of them when you have no cards. */
  words: StudyWord[]
  /** Those you don't study yet. */
  fresh: StudyWord[]
}

/** `window` is an Anki search for the wanted words, `most` is one of NEW_WORDS, and `due` tells which ids are due. Works without any cards too. */
export async function premadeSentences(url: string, window: string, count: number, most: number, due?: (id: string) => boolean): Promise<PremadeQuestion[]> {
  const find = (query: string) => findWords(url, query).catch(() => [])
  const [all, vocab, wanted, cards] = await Promise.all([loadPremade(), loadVocab(), find(window), find('-is:new')])
  const byKey = new Map<string, VocabEntry>()
  // The words on your cards last, so that answers count for those.
  for (const e of [...vocab.filter((e) => e.kind === 'word').reverse(), ...cards, ...wanted]) for (const key of keysOf(e)) byKey.set(key, e)
  const studied = studiedWords(cards)
  const lookUp = (list: string[]) => list.flatMap((w): StudyWord[] => {
    const e = byKey.get(keyOf(w))
    return e ? [{ id: e.id, text: e.text, reading: e.reading, meaning: e.meaning }] : ownWord(w)
  })
  return pick(all, studiedWords(wanted), studied, count, due && ((w) => studied.has(w) && lookUp([w]).some((e) => due(e.id))), most).map(({ ja, en, words, others = [] }) => {
    const counted = lookUp(studied.size ? words.filter(studied.has) : words)
    return { sentence: { ja, en, wordIds: counted.map((w) => w.id) }, words: counted, fresh: studied.size ? lookUp([...words, ...others].filter((w) => !studied.has(w))) : [] }
  })
}

const plainEnglish = (s: string) =>
  s.toLowerCase().replace(/[’`]/g, "'")
    .replace(/\bcan't\b/g, 'cannot').replace(/\bcan not\b/g, 'cannot').replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not')
    .replace(/'m\b/g, ' am').replace(/'re\b/g, ' are').replace(/'s\b/g, ' is').replace(/'ve\b/g, ' have').replace(/'ll\b/g, ' will')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\b(a|an|the)\b/g, ' ').replace(/\s+/g, ' ').trim()

const plainJapanese = (s: string) => s.replace(/[\s、。，．,.！？!?「」]/gu, '')
/** Particles as they are said: "watashi wa" is written わたしは. */
const asWritten = (s: string) => s.replace(/ wa(?= )/g, ' ha').replace(/ e(?= )/g, ' he').replace(/ o(?= )/g, ' wo')

/** Whether it's one of the answers known to be right. Any other may be right just as well: only you can tell. */
export function isKnownAnswer(sentence: PracticeSentence, direction: Direction, answer: string, all: Premade[]): boolean {
  const more = all.find((p) => p.ja === sentence.ja)
  if (direction === 'ja-en') {
    const given = plainEnglish(answer)
    return !!given && [sentence.en, ...(more?.also ?? [])].some((en) => plainEnglish(en) === given)
  }
  const { text, reading } = parseFurigana(sentence.ja)
  const given = plainJapanese(answer)
  if (!given) return false
  if ([text, reading, ...(more?.alsoJa ?? [])].some((ja) => plainJapanese(ja) === given)) return true
  const pattern = compileReading(plainJapanese(reading))?.pattern
  const romaji = answer.toLowerCase().replace(/[,.!?、。！？]/g, ' ').replace(/\s+/g, ' ').trim()
  return !!pattern && [romaji, asWritten(romaji)].some((r) => pattern.test(normalize(kanaToRomaji(r))))
}
