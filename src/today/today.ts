import { splitSkill, type Skill } from '../../server/schedule'
import type { VocabEntry } from '../data/vocab/types'
import { findNotes } from '../lib/anki'
import { history } from '../lib/history.svelte'
import { hasMeaning } from '../lib/quiz/meaning'
import type { QuizItem } from '../lib/quiz/types'
import { shuffle } from '../lib/quiz/shuffle'
import { SCRIPTS } from '../data/kana'
import { rowKey } from '../lib/quiz/selection'
import { cleanField } from '../sources/anki/notes'
import { findWords } from '../sources/anki/words'
import { buildKanaPool } from '../sources/kana/pool'
import { sharedSpellings, toQuizItem } from '../sources/vocab/items'
import { loadVocab } from '../sources/vocab/load'

const HOUR = 60 * 60 * 1000
export const DRILL_SIZE = 15
export { studyDay } from '../../server/schedule'

/** Ids (without the skill) missed in the trainer that are due again for this skill, most missed first. */
export function troubleIds(stats: typeof history, now = Date.now(), skill: Skill = 'reading'): string[] {
  return Object.entries(stats)
    .map(([key, s]) => ({ s, ...splitSkill(key) }))
    // Grammar questions belong to the story; there is nothing to drill them with.
    .filter((x) => x.skill === skill && x.s.misses > 0 && x.s.due <= now && !x.id.startsWith('grammar:'))
    .sort((a, b) => b.s.misses - a.s.misses)
    .map((x) => x.id)
}

export interface Drill {
  /** Words whose meaning to recall. */
  meaning: QuizItem[]
  /** Kana and words to read: failing a card in Anki is mostly forgetting what it means, if it has a meaning. */
  reading: QuizItem[]
  /** Where the words in `meaning` come from, for the page to say so. */
  failed: number
  trouble: number
}

/**
 * Meaning: words failed in Anki since yesterday, then meanings missed here, then (only if there are
 * neither) this week's words. Reading: what was misread here, and failed cards without English, such as kana.
 */
export async function buildDrill(url: string | null): Promise<Drill> {
  const all = url ? await findWords(url, 'rated:2:1') : []
  const failed = all.filter((e) => hasMeaning(e.meaning)).slice(0, DRILL_SIZE)
  const unread = all.filter((e) => !hasMeaning(e.meaning))
  const have = new Set(all.map((e) => e.id))
  const missed = (skill: Skill) => troubleIds(history, Date.now(), skill).filter((id) => !have.has(id))
  const ids = { meaning: missed('meaning'), reading: missed('reading') }
  const [forMeaning, forReading] = await Promise.all([entriesById(ids.meaning, url), entriesById(ids.reading, url)])

  const trouble = ids.meaning.map((id) => forMeaning.get(id)).filter((e) => !!e && hasMeaning(e.meaning)).slice(0, DRILL_SIZE - failed.length) as VocabEntry[]
  let meaning = [...failed, ...trouble]
  if (!meaning.length && url) meaning = shuffle((await findWords(url, 'rated:7')).filter((e) => hasMeaning(e.meaning))).slice(0, 10)

  const kana = new Map(buildKanaPool(ALL_KANA).map((k) => [k.id, k]))
  const reading = [...unread, ...ids.reading.map((id) => kana.get(id) ?? forReading.get(id)).filter((e) => !!e)].slice(0, DRILL_SIZE)

  const shared = await sharedAmong([...meaning, ...reading.filter((e) => 'text' in e)], url)
  const item = (e: VocabEntry | QuizItem) => ('text' in e ? toQuizItem(e, { showFurigana: false, shared }) : e)
  return {
    meaning: meaning.map(item).filter((i) => !!i), reading: reading.map(item).filter((i) => !!i),
    failed: failed.length, trouble: trouble.length,
  }
}

/** Items to drill, by id and in this order. Ids that no longer exist are left out. */
export async function itemsFor(ids: string[], url: string | null): Promise<QuizItem[]> {
  const kana = new Map(buildKanaPool(ALL_KANA).map((k) => [k.id, k]))
  const entries = await entriesById(ids, url)
  const shared = await sharedAmong([...entries.values()], url)
  return ids.map((id) => kana.get(id) ?? (entries.has(id) ? toQuizItem(entries.get(id)!, { showFurigana: false, shared }) : null)).filter((i) => !!i)
}

const ALL_KANA = SCRIPTS.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => rowKey(s.id, g.id, r.id))))

/** The words behind history ids. Ids that no longer exist are left out. */
async function entriesById(ids: string[], url: string | null): Promise<Map<string, VocabEntry>> {
  const wanted = new Set(ids)
  const entries: VocabEntry[] = []
  if (ids.some(isVocab)) entries.push(...(await loadVocab()))
  const notes = [...wanted].map((id) => /^anki:(\d+)$/.exec(id)?.[1]).filter(Boolean).slice(0, 100)
  if (url && notes.length) entries.push(...(await findWords(url, `nid:${notes.join(',')}`)))
  return new Map(entries.filter((e) => wanted.has(e.id)).map((e) => [e.id, e]))
}

const isVocab = (id: string) => /^(vocab|phrase):/.test(id)

/** Which of these words are written like another word you study, or like another one in the dictionary. */
async function sharedAmong(entries: VocabEntry[], url: string | null): Promise<Set<string>> {
  const all = [...entries]
  if (entries.some((e) => isVocab(e.id))) all.push(...(await loadVocab()))
  const cards = entries.filter((e) => e.id.startsWith('anki:')).map((e) => `"${e.text.replace(/["\\*_:]/g, '\\$&')}"`)
  // Also finds cards that only mention the word, which are ignored.
  if (url && cards.length) all.push(...(await findWords(url, `-is:new (${cards.join(' OR ')})`)))
  return sharedSpellings(all)
}

export interface GrammarPoint {
  question: string
  answer: string
}

/** One studied grammar card per day: the first two fields of a card from a deck with "grammar" in its name. */
export async function grammarOfTheDay(url: string, day: string): Promise<GrammarPoint | null> {
  let notes = await findNotes(url, 'deck:*grammar*rule* -is:new -is:suspended')
  if (!notes.length) notes = await findNotes(url, 'deck:*grammar* -is:new -is:suspended')
  if (!notes.length) return null
  const n = notes[Math.floor(Date.parse(day) / (24 * HOUR)) % notes.length]
  const [question, answer] = Object.values(n.fields)
    .sort((a, b) => a.order - b.order)
    .map((f) => cleanField(f.value))
  return question && answer ? { question, answer } : null
}
