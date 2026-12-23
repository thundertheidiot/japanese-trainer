/** Shapes shared by the server and the web app. Types only. */

/** See src/lib/history.svelte.ts for what the fields mean. */
export interface ItemStat {
  box: number
  due: number
  seen: number
  misses: number
  last: number
}

/** One answered item in a finished round. */
export interface StudyEvent {
  /** Made by the client, so sending an event twice stores it once. */
  uid: string
  at: number
  itemId: string
  prompt: string
  reading?: string
  meaning?: string
  mode: string
  correct: boolean
  /** Wrong answers given, in order. */
  wrong: string[]
}

/** An item's schedule, or null when its progress was reset at `last`. */
export interface HistoryRow {
  last: number
  stat: ItemStat | null
}

export interface SyncRequest {
  rows: Record<string, HistoryRow>
  events: StudyEvent[]
}
export interface SyncResponse {
  rows: Record<string, HistoryRow>
}

export interface ServerConfig {
  app: 'japanese-trainer'
  /** Model name, or null when AI isn't set up. */
  ai: string | null
}

export interface StudyWord {
  id: string
  text: string
  reading: string
  meaning: string
}

export type Direction = 'ja-en' | 'en-ja'

export interface GenerateRequest {
  words: StudyWord[]
  count: number
  direction: Direction
  /** Grammar point to practise, in the learner's or the card's words. */
  grammar?: string
}

export interface PracticeSentence {
  /** Japanese with 漢字[かんじ] furigana markup. */
  ja: string
  en: string
  /** Ids of the studied words it uses. */
  wordIds: string[]
}

export interface CheckRequest {
  sentence: PracticeSentence
  words: StudyWord[]
  direction: Direction
  answer: string
  grammar?: string
}

export interface CheckResult {
  verdict: 'correct' | 'close' | 'wrong'
  feedback: string
  /** Studied words the answer got wrong. */
  missedIds: string[]
}
