import { SCRIPTS } from '../data/kana'
import type { Direction } from '../../server/types'
import type { VocabKind } from '../data/vocab/types'
import type { AnkiScope, FieldMap } from '../sources/anki/notes'
import { DEFAULT_ANKI_URL } from './anki'
import { persisted } from './persisted.svelte'
import { rowKey } from './quiz/selection'

export interface VocabSettings {
  /** Kana rows the words may use (same keys as the kana selection). */
  selection: string[]
  kinds: Record<VocabKind, boolean>
  includeKanji: boolean
  showFurigana: boolean
  /** Allow っ and ー, which aren't rows of their own. */
  allowSpecial: boolean
  /** Only the N most common dictionary entries; 0 = all. Curated phrases are always in. */
  topN: number
  /** Min / max length in kana units; 0 = no limit. */
  minLength: number
  maxLength: number
  /** Items per round; 0 = all matching. */
  count: number
  /** Restrict words to the selected kana rows. Off = any word (handy for meaning practice). */
  kanaFilter: boolean
  /** Easiest JLPT level to stop at: 5 = N5 only, 4 = N5–N4 … 1 = N5–N1; 0 = don't filter by JLPT. */
  jlpt: number
  /** 'smart' = due reviews, then new words (easiest first); 'random' = any matching words. */
  order: 'smart' | 'random'
}

/** The same filters for words in kanji you know, kept apart so switching doesn't change the others. */
export interface KnownKanjiSettings extends VocabSettings {
  /** Leave out words that are on a studied card themselves. */
  skipCards: boolean
}

export interface AnkiSettings {
  /** AnkiConnect address. */
  url: string
  /** Deck name; '' = all decks. */
  deck: string
  scope: AnkiScope
  /** Extra Anki search text, e.g. "tag:verb". */
  query: string
  kinds: { word: boolean; sentence: boolean }
  showFurigana: boolean
  count: number
  order: 'smart' | 'random'
  /** Field roles per note type name. */
  fields: Record<string, FieldMap>
}

export interface SentenceSettings {
  /** Anki search for the words to use. */
  window: string
  direction: Direction
  count: number
  furigana: boolean
  /** Written by the AI, or the ones that come with the app. Without an AI it's always the latter. */
  source: 'ai' | 'premade'
  /** Has the AI check premade sentences too, whatever the answer. */
  alwaysAi: boolean
  /** How many words you haven't studied a premade sentence may have (NEW_WORDS in sentences/premade.ts), for listening too. */
  newWords: number
}

export interface ListenSettings {
  /** The sentences that come with the app, read by a voice, or the recordings on your cards. */
  source: 'premade' | 'anki'
  /** Anki search for the cards to use, or for the words that premade sentences should have. */
  window: string
  /** Premade ones are always sentences. */
  what: 'word' | 'sentence'
  /** Type what was said, or what it means in English. */
  answer: 'heard' | 'meaning'
  count: number
}

export interface BuilderSettings {
  /** What to practice (FOCUS in builder/plan.ts). */
  focus: string
  count: number
  furigana: boolean
}

export interface FormsSettings {
  /** What to practice (FOCUS in forms/forms.ts). */
  focus: string
  count: number
}

export interface SensesSettings {
  /** 'mine' (on your cards), 'all', or one word (`keyOf` in senses/senses.ts). */
  from: string
  count: number
  furigana: boolean
}

/** Styles of Japanese type (see app.css). Shapes like レ, さ and ふ differ between them. */
export type FontChoice = 'standard' | 'textbook' | 'print' | 'rounded'
export type ThemeChoice = 'system' | 'light' | 'dark'

export interface Settings {
  /** Open tab: 'today', 'sentences' or a source id. */
  sourceId: string
  /** Colour scheme; 'system' follows the OS. Applied as <html data-theme> (see index.html). */
  theme: ThemeChoice
  /** Font for Japanese. Applied as <html data-font> (see index.html). */
  font: FontChoice
  /** The tab Practice opens on: the last one used. */
  practice: string
  /** Set stories, review cards and practice sentences in columns, right to left. */
  vertical: boolean
  /** Which of the two sources under Vocabulary was used last: 'anki' or 'vocab'. */
  wordsFrom: string
  /** The kana chart shown under Kana. */
  kanaScript: 'hiragana' | 'katakana'
  /** Selected kana rows for the kana source (see lib/quiz/selection.ts). */
  selection: string[]
  vocab: VocabSettings
  /** What Vocabulary draws from: everything, or only what is written with kanji from studied Anki cards. */
  vocabFrom: 'all' | 'known'
  knownKanji: KnownKanjiSettings
  anki: AnkiSettings
  sentences: SentenceSettings
  /** `page`: one block of text; `lines`: every sentence with its tools. */
  story: { furigana: boolean; view: 'page' | 'lines' }
  listen: ListenSettings
  builder: BuilderSettings
  forms: FormsSettings
  senses: SensesSettings
  /** Show readings in duel questions before they're answered. */
  mixups: { furigana: boolean }
  /** Fallback mode for sources without their own choice yet (also the pre-per-source setting). */
  modeId: string
  /** Chosen mode per source id. */
  modeBySource: Record<string, string>
  showScriptLabel: boolean
  /** Update the study history (spaced repetition) with each finished round. */
  trackProgress: boolean
  /** Read words aloud (browser text-to-speech) after answering. */
  speak: boolean
  /** Play a card's recordings when its answer is shown. */
  reviewAudio: boolean
  /** How many more new cards were asked for last, after the day's reviews. */
  moreNew: number
  /** Per-mode option values, keyed by mode id then option key. */
  modeOptions: Record<string, Record<string, boolean>>
}

const allHiragana = SCRIPTS[0].groups.flatMap((g) => g.rows.map((r) => rowKey('hiragana', g.id, r.id)))

export const DEFAULTS: Settings = {
  sourceId: 'today',
  theme: 'system',
  font: 'standard',
  practice: 'kana',
  wordsFrom: 'vocab',
  kanaScript: 'hiragana',
  vertical: false,
  selection: ['hiragana:main:a'],
  vocab: {
    selection: allHiragana,
    kinds: { word: true, expression: false, phrase: true, sentence: false },
    includeKanji: true,
    showFurigana: true,
    allowSpecial: true,
    topN: 2500,
    minLength: 0,
    maxLength: 0,
    count: 20,
    kanaFilter: true,
    jlpt: 0,
    order: 'smart',
  },
  vocabFrom: 'all',
  knownKanji: {
    selection: allHiragana,
    kinds: { word: true, expression: true, phrase: true, sentence: true },
    includeKanji: true,
    showFurigana: false,
    allowSpecial: true,
    topN: 10000,
    minLength: 0,
    maxLength: 0,
    count: 20,
    kanaFilter: false,
    jlpt: 0,
    order: 'random',
    skipCards: true,
  },
  anki: {
    url: DEFAULT_ANKI_URL,
    deck: '',
    scope: 'studied',
    query: '',
    kinds: { word: true, sentence: false },
    showFurigana: true,
    count: 20,
    order: 'smart',
    fields: {},
  },
  sentences: { window: 'rated:7', direction: 'ja-en', count: 5, furigana: false, source: 'ai', alwaysAi: false, newWords: 0 },
  story: { furigana: true, view: 'page' },
  listen: { source: 'premade', window: 'rated:7', what: 'sentence', answer: 'meaning', count: 10 },
  builder: { focus: 'next', count: 10, furigana: true },
  forms: { focus: 'next', count: 20 },
  senses: { from: 'mine', count: 10, furigana: true },
  mixups: { furigana: false },
  modeId: 'single',
  modeBySource: {},
  showScriptLabel: false,
  trackProgress: true,
  speak: true,
  reviewAudio: true,
  moreNew: 5,
  modeOptions: {},
}

export const settings = persisted<Settings>('kana-quiz:settings:v1', structuredClone(DEFAULTS))

/** Mode chosen for the current source. Reactive when read inside $derived / templates. */
export function currentModeId(): string {
  return settings.modeBySource[settings.sourceId] ?? settings.modeId
}

export function setCurrentModeId(id: string): void {
  settings.modeBySource[settings.sourceId] = id
}
