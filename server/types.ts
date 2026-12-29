/** Shapes shared by the server and the web app. Types only. */
import type { Token } from './grammar.ts'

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
  /** Duels only: the item this one was pitted against. */
  against?: string
}

/** One finished round of drills. */
export interface StudyRound {
  uid: string
  at: number
  mode: string
  /** Tab it was started from. */
  source: string
  items: number
  correct: number
  seconds: number
  /** Speed typing only. */
  wpm?: number
  accuracy?: number
}

/** An item's schedule, or null when its progress was reset at `last`. */
export interface HistoryRow {
  last: number
  stat: ItemStat | null
}

/** A word whose meaning was looked up while reading an episode. Once for each word of an episode, and never an answer. */
export interface StoryLookup {
  /** The episode's, or `story:` and the id of a premade story. */
  day: string
  /** Item id without the skill, or `word:…` for a word that is on no card and not in the dictionary. */
  id: string
  at: number
  text: string
  reading: string
  meaning: string
  /** When the episode was finished, which makes it a trouble word. */
  joined?: number
}

export interface SyncRequest {
  /** Items whose progress was reset, with when. */
  resets: Record<string, number>
  /** The device's own idea of changed items; only used for what the server doesn't know from events. */
  rows: Record<string, HistoryRow>
  /** Items marked as known without an answer, with when. Only counts for items without progress. */
  known?: Record<string, number>
  events: StudyEvent[]
  rounds?: StudyRound[]
  /** New ones, and ones whose episode was finished. */
  lookups?: StoryLookup[]
  /** `cursor` of the last reply, to get only what changed since. Without it, or when the server no longer knows it, everything comes. */
  since?: string
  /** Whose they are, as somebody else may have logged in since in another tab. */
  account?: string
}
export interface SyncResponse {
  /** Changed since `since`, and every item the request was about. */
  rows: Record<string, HistoryRow>
  /** All that still matter, or nothing when they are the same as at `since`. */
  lookups?: StoryLookup[]
  cursor: string
}

export interface ServerConfig {
  app: 'japanese-trainer'
  /** Model name, or null when AI isn't set up or not part of your account. */
  ai: string | null
  /** Whether there is a tutor to ask about the story. */
  tutor: boolean
  /** Whether there is a VOICEVOX engine to speak with. */
  voice: boolean
  /** Deck that reviews are from, or null before you have any cards. */
  reviewDeck: string | null
  /** Null when the server has no login; `user` is null until you've logged in. */
  login: { user: string | null; account: string | null; tier: 'owner' | 'member' | null } | null
}

/** What the AI does. Each can have a model of its own. */
export type AiTask = 'story' | 'sentences' | 'tutor'

export interface AiModels {
  /** Every model the AI service has; empty when it can't say, with the reason in `error`. */
  models: string[]
  error: string
  /** Used for tasks without a model of their own. */
  standard: string
  chosen: Partial<Record<AiTask, string>>
  /** The learner's own instructions, by task. New conversations start with them. */
  instructions: Partial<Record<AiTask, string>>
}

export type { Member } from './accounts.ts'

/** The conversation that sentences and answers go on with. */
export interface PracticeConversation {
  /** Requests so far. */
  turns: number
  /** Its size, which the next request sends along; 0 when unknown. */
  tokens: number
  /** How much of the last request came from the provider's cache. */
  cached: number
  /** Milliseconds since the last request. */
  age: number
  /** Milliseconds until the cache runs out, 0 when it has, or null when that isn't known for this model. */
  cacheLeft: number | null
}

export interface ReviewCounts {
  new: number
  learning: number
  review: number
}

export interface ReviewCard {
  cardId: number
  /** Note fields as stored (HTML), in order. */
  fields: { name: string; value: string }[]
  /** When it comes back after each grade, for grades 1 (Again) to 4 (Easy). */
  intervals: string[]
}

/** A review session as the client sees it. */
export interface ReviewState {
  session: string
  /** Number of the card being shown; every answer names it, so none counts twice. */
  turn: number
  /** Null when nothing is left for now. */
  card: ReviewCard | null
  counts: ReviewCounts
  canUndo: boolean
}

export interface ReviewStatus {
  /** The deck they are from. It may have been renamed in one of Anki's apps. */
  deck: string | null
  counts: ReviewCounts
  /** Why the cards aren't the same as on the sync server, if there is one and they should be. */
  syncError: string | null
}

export interface ReviewEnd extends ReviewStatus {
  /** New cards the deck still has, on any day. */
  newLeft: number
}

export interface CardDeck {
  /** Stays the same when it's renamed. */
  id: number
  name: string
  /** With those in the decks below it. */
  cards: number
  /** Reviews in the month before the newest one, also with those below it. */
  recent: number
  /** New cards a day; null for a filtered deck, which has no limit. */
  newPerDay: number | null
}

export interface CardsState {
  decks: CardDeck[]
  /** The one reviews are from. */
  reviewDeck: string | null
  sync: SyncState
}

/** Syncing with a server for Anki, so that Anki's apps have the same cards. */
export interface SyncState {
  /** Before you've connected, the one suggested; '' for none. */
  server: string
  /** Null until you've connected. */
  username: string | null
  /** When it last worked, 0 for never. */
  last: number
  error: string
  /** The copies have nothing in common any more, and you have to say which one to keep. */
  choose: boolean
  /** Recordings and pictures are still on their way. */
  media: boolean
}

/** What an import did, in notes. */
export interface CardImport {
  found: number
  added: number
  updated: number
}

/** A deck that the server gets from a link by itself. */
export interface CardDownload {
  /** Of the file, or of the server until that is known. */
  name: string
  /** Bytes. */
  got: number
  /** Null when the other server doesn't say. */
  total: number | null
  /** It has arrived, and Anki is taking it in. */
  adding: boolean
  /** When it was over, 0 before. */
  ended: number
  /** Why it failed, or ''. */
  error: string
  /** Null until it worked. */
  done: CardImport | null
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

export interface DuelSentencesRequest {
  /** The two words of a duel. */
  words: StudyWord[]
  /** Sentences wanted for each. */
  count: number
}

export interface DuelSentence {
  wordId: string
  /** Japanese with 漢字[かんじ] furigana markup, the word between <b> and </b>. */
  ja: string
  en: string
}

export interface CheckRequest {
  sentence: PracticeSentence
  words: StudyWord[]
  direction: Direction
  answer: string
  grammar?: string
  /** The Japanese was played, not shown. */
  heard?: boolean
}

/** A translation the learner marked, or that was one of the known answers. */
export type MarkedAnswer = Omit<CheckRequest, 'heard'> & { verdict: 'correct' | 'wrong' }

export interface CheckResult {
  verdict: 'correct' | 'close' | 'wrong'
  feedback: string
  /** Studied words the answer got wrong. */
  missedIds: string[]
}

/** A sentence to translate again, with the most recent attempt to show after answering. */
export interface FailedSentence {
  sentence: PracticeSentence
  words: StudyWord[]
  direction: Direction
  grammar?: string
  previous: Pick<CheckResult, 'feedback'> & { answer: string; verdict: 'close' | 'wrong' }
}

/** Someone in the story. Names are in katakana, so they are easy to read and to tell from words. */
export interface StoryPerson {
  name: string
  about: string
}

/** A word, ending or punctuation mark of a story line. */
export interface StoryPiece {
  segments: { text: string; ruby?: string }[]
  /** 'new' words are on none of the studied cards. Grammar is everything that isn't looked up as a word. */
  kind: 'known' | 'new' | 'grammar' | 'name'
  /** Dictionary form and its reading. */
  base: string
  reading: string
  /** Ids of the learner's cards for it, in `StoryEpisode.words`. */
  cards: string[]
  /** The tokens it's made of, `to` exclusive. */
  from: number
  to: number
}

export interface StoryLine {
  /** Empty for the narrator. */
  speaker: string
  /** Japanese with 漢字[かんじ] furigana markup. */
  ja: string
  en: string
  pieces: StoryPiece[]
  tokens: Token[]
  /** Grammar points in it, as token ranges. */
  grammar: { id: string; from: number; to: number }[]
  /** Different words in it that are new. One is the limit, but the AI doesn't always keep to it. */
  newWords: number
}

export interface StoryEpisode {
  /** Study day it was written for, YYYY-MM-DD. Premade stories have `story:` and their id, and 0 as `number`. */
  day: string
  number: number
  title: string
  /** Who is where and what they want, in English, to read first. Older episodes have none. */
  scene?: string
  lines: StoryLine[]
  /** For the AI, when it writes the next one. */
  summary: string
  /** The whole story up to and including this episode, in short. Missing in older episodes. */
  soFar?: string
  /** Everybody met so far. */
  cast: StoryPerson[]
  /** Studied and upcoming cards whose words are in it. */
  words: StudyWord[]
  /** Grammar point ids. `missing` was meant to be introduced, but the AI didn't use it. Of the `planned` reviews, `practised` are in the story. */
  grammar: { introduced: string | null; missing: string | null; practised: string[]; planned?: string[] }
  /** About what happens. Older episodes have none. */
  questions?: StoryQuestion[]
  /** What someone in the story asks the reader at the end. */
  ask?: StoryLine
  /** What the learner wrote back, oldest first. */
  replies?: StoryReply[]
}

/** A story written beforehand (server/stories), the same for everybody and complete in itself. */
export interface PremadeStory {
  id: string
  title: string
  scene: string
  cast: StoryPerson[]
  lines: Pick<StoryLine, 'speaker' | 'ja' | 'en'>[]
  /** The right answer comes first. `line` counts from 1. */
  questions: { question: string; options: string[]; line: number }[]
}

export interface PremadeState {
  stories: { id: string; title: string; read: boolean }[]
}
/** Opens a story, with the words on the learner's cards. */
export interface PremadeRequest {
  id: string
  words: StudyWord[]
  upcoming: StudyWord[]
}

export interface StoryQuestion {
  /** In English, as are the options. */
  question: string
  options: string[]
  answer: string
  /** The line that says so, counting from 0. */
  line: number
}

/** Something the learner wrote to a person in the story, with the correction and that person's answer. */
export interface StoryReply {
  at: number
  text: string
  verdict: CheckResult['verdict']
  /** How it's said, with 漢字[かんじ] furigana markup; empty when there is nothing to correct. */
  corrected: string
  feedback: string
  answer: { ja: string; en: string }
}

export interface StoryRequest {
  /** Everything studied. */
  words: StudyWord[]
  /** Next new cards in the deck, soonest first. */
  upcoming: StudyWord[]
  /** Ids of words answered wrong in Anki lately. */
  missed?: string[]
}

/** What the learner wants from the story. */
export interface StorySteer {
  text: string
  /** Goes for every episode; otherwise only for the next one. */
  keep: boolean
}

export interface StoryState {
  /** The server's study day. */
  today: string
  writing: boolean
  /** Which one of how many, while episodes are written again. */
  rewriting: { at: number; of: number } | null
  /** Why today's episode couldn't be written, if so. */
  error: string
  steer: StorySteer
  /** Newest first. */
  episodes: Pick<StoryEpisode, 'day' | 'number' | 'title'>[]
}

/** A part of an episode. Lines count from 0, `to` inclusive. */
export interface TutorQuote {
  from: number
  to: number
  /** Without furigana. */
  text: string
}
export interface TutorQuestion {
  question: string
  about: TutorQuote | null
}
export interface TutorMessage {
  id: string
  from: 'learner' | 'tutor'
  text: string
  about: TutorQuote | null
}
/** The chat about an episode. */
export interface TutorChat {
  messages: TutorMessage[]
  /** What the tutor is writing, before it's in `messages`. */
  live: { id: string; text: string }[]
  busy: boolean
  /** Why the latest question got no answer, or empty. */
  error: string
}
/** What `GET /api/story/chat` sends: first the whole chat, then more text for one of `live`, or the whole again. */
export type TutorEvent = { chat: TutorChat } | { id: string; text: string }

/** A piece of text to say; `ruby` is how it's read, when that isn't plain. */
export interface VoicePart {
  text: string
  ruby?: string
}

/** How a voice speaks. 1 is normal, except for pitch, where that's 0. */
export interface VoiceTone {
  speed: number
  pitch: number
  intonation: number
  /** Length of pauses. */
  pause: number
}

export interface VoiceSettings extends VoiceTone {
  /** Style ids. `main` reads everything but the story. */
  main: number
  narrator: number
  /** By the name of the person in the story; the others get one by themselves. */
  cast: Record<string, number>
}

/** Some settings to change; `cast` adds to the others, and null gives everybody their first voice back. */
export type VoiceChange = Partial<Omit<VoiceSettings, 'cast'>> & { cast?: Record<string, number> | null }

export interface VoiceCharacter {
  name: string
  styles: { id: number; name: string }[]
}

export interface VoiceState {
  voices: VoiceCharacter[]
  settings: VoiceSettings
  /** Who is in the story so far. */
  cast: string[]
}

export interface VoiceRequest extends VoiceTone {
  parts: VoicePart[]
  style: number
  /** Probably needed soon, but nobody waits for it yet. */
  ahead?: boolean
}

export interface Quest {
  id: string
  text: string
  done: number
  goal: number
  xp: number
  /** Where to do it. */
  go: 'review' | 'drill' | 'listen' | 'story' | 'sentences' | 'mixups' | 'anki'
}

export interface Badge {
  id: string
  name: string
  about: string
  /** Study day it was earned, or null. */
  earned: string | null
  done: number
  goal: number
}

/** A word in the garden. */
export interface Plant {
  /** Item id without the skill. */
  id: string
  prompt: string
  reading: string | null
  meaning: string | null
  /** 0 seed, 1 sprout, 2 leaves, 3 bud, 4 in bloom. */
  stage: number
  /** Skills that are due. */
  thirsty: ('reading' | 'meaning' | 'listening' | 'production')[]
}

export interface ProgressState {
  xp: number
  level: number
  /** XP into this level, and what the whole level takes. */
  into: number
  size: number
  rank: { ja: string; en: string }
  today: { day: string; xp: number; goal: number }
  streak: { days: number; charms: number; safe: boolean }
  quests: Quest[]
  badges: Badge[]
  /** The last 14 study days, oldest first. */
  days: { day: string; xp: number }[]
  garden: Plant[]
}

/** Steps of the day finished on a study day, by any device. */
export interface DayDone {
  day: string
  done: string[]
}

/** A word or kana in a pair the learner made, with enough to show it when its card or the dictionary isn't there. */
export interface PairWord {
  id: string
  prompt: string
  reading?: string
  meaning?: string
}
/** Two things the learner wants to tell apart, mixed up so far or not. */
export interface OwnPair {
  a: PairWord
  b: PairWord
}
/** Made by a device; its uid tells it which ones have arrived. Making one twice changes nothing. */
export type PairChange = { uid: string } & ({ add: OwnPair } | { remove: OwnPair })

/** An entry of Jisho's dictionary. */
export interface JishoWord {
  slug: string
  common: boolean
  /** 5 to 1, or 0 when it's on no list. */
  jlpt: number
  /** Ways to write it, the usual one first. `reading` only where the text doesn't say it. */
  forms: { text: string; reading?: string }[]
  senses: {
    meaning: string
    kind: string
    notes: string[]
    /** Other words, to search for. */
    see: string[]
  }[]
}
export interface JishoPage {
  words: JishoWord[]
  /** There may be another page. */
  more: boolean
}
