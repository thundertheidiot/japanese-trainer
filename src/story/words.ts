import type { StoryRequest, StudyWord } from '../../server/types'
import type { VocabEntry } from '../data/vocab/types'
import { countCards } from '../lib/anki'
import { ankiUrl } from '../lib/server.svelte'
import { findWords, NOT_GRAMMAR } from '../sources/anki/words'
import { loadVocab } from '../sources/vocab/load'

const UPCOMING = 10
/** Beyond any deck; searching stops here. */
const MAX_POSITION = 1 << 20
/** Answered Again in the last two weeks. */
const MISSED = 'rated:14:1'
const NEW = 'is:new -is:suspended'

const asWord = ({ id, text, reading, altReadings = [], meaning }: VocabEntry): StudyWord => ({ id, text, reading: [reading, ...altReadings].join('、'), meaning })

/** What an episode is written from: every studied word, the next few new ones, and which were missed. Without any that's an error, except for a premade story (`anyway`). */
export async function storyWords(anyway = false): Promise<StoryRequest> {
  const url = await ankiUrl()
  const [words, upcoming, missed] = await Promise.all([findWords(url, '-is:new'), nextWords(url), findWords(url, MISSED)])
  if (!words.length && !anyway) throw new Error('No studied words found in Anki. Study a few cards first.')
  return { words: words.map(asWord), upcoming: upcoming.map(asWord), missed: missed.map((w) => w.id) }
}

/** New words in the order Anki will bring them. Searches can't sort, only limit the position, so close in on it. */
async function nextWords(url: string): Promise<VocabEntry[]> {
  const upTo = (position: number) => `${NEW} prop:pos<=${position}`
  const enough = async (position: number) => (await countCards(url, `(${upTo(position)}) ${NOT_GRAMMAR}`)) >= UPCOMING
  let high = 16
  while (high < MAX_POSITION && !(await enough(high))) high *= 4
  let low = high / 4
  while (high < MAX_POSITION && high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (await enough(middle)) high = middle
    else low = middle
  }
  return (await findWords(url, upTo(high))).slice(0, UPCOMING)
}

export type Lookup = (base: string, reading: string) => Pick<VocabEntry, 'id' | 'text' | 'reading' | 'meaning'> | undefined

let lookup: Promise<Lookup> | null = null

/** The built-in dictionary by dictionary form, for words that are on no card. */
export function dictionary(): Promise<Lookup> {
  return (lookup ??= loadVocab().then((entries) => {
    const found = new Map<string, VocabEntry>()
    const add = (key: string, e: VocabEntry) => found.has(key) || found.set(key, e)
    for (const e of entries) add(`${e.text}|${e.reading}`, e)
    for (const e of entries) add(e.text, e)
    // Kana spellings of words listed in kanji, most common first.
    for (const e of entries) add(e.reading, e)
    return (base, reading) => found.get(`${base}|${reading}`) ?? found.get(base)
  }))
}
