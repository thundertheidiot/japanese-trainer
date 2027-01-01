import { skillId, splitSkill, type Skill } from '../../server/schedule'
import type { VocabEntry } from '../data/vocab/types'
import { history } from '../lib/history.svelte'
import { waitingIds } from '../lib/lookups.svelte'
import { hasMeaning } from '../lib/quiz/meaning'
import type { QuizItem } from '../lib/quiz/types'
import { hasLength, isLength, slipsIn } from '../lib/quiz/slip'
import { shuffle } from '../lib/quiz/shuffle'
import { kanaToRomaji } from '../lib/japanese/romaji'
import { server, stuckCards } from '../lib/server.svelte'
import { wrongAnswers } from '../mixups/answers.svelte'
import { own, syncOwn } from '../mixups/own.svelte'
import { openPair, ownPairs, tally, typedJapanese, type Pair } from '../mixups/pairs'
import { known, knowWords } from '../mixups/studied.svelte'
import { WordIndex } from '../mixups/words'
import { SCRIPTS } from '../data/kana'
import { rowKey } from '../lib/quiz/selection'
import { findWords } from '../sources/anki/words'
import { buildKanaPool } from '../sources/kana/pool'
import { sharedSpellings, toQuizItem } from '../sources/vocab/items'
import { loadVocab } from '../sources/vocab/load'

const DAY = 24 * 60 * 60 * 1000
export const DRILL_SIZE = 15
export { studyDay } from '../../server/schedule'

/** Grammar belongs to the story and the Build tab, and the meanings a word can have to Word meanings; these drills are for words. */
const isItem = (id: string) => !/^(grammar|sense):/.test(id)

/** Ids (without the skill) missed in the trainer that are due again for this skill, most missed first. */
export function troubleIds(stats: typeof history, now = Date.now(), skill: Skill = 'reading'): string[] {
  return Object.entries(stats)
    .map(([key, s]) => ({ s, ...splitSkill(key) }))
    .filter((x) => x.skill === skill && x.s.misses > 0 && x.s.due <= now && isItem(x.id))
    .sort((a, b) => b.s.misses - a.s.misses)
    .map((x) => x.id)
}

/** Ids (without the skill) due for a skill, whether missed before or not, most overdue first. */
export function dueIds(stats: typeof history, skill: Skill, now = Date.now()): string[] {
  return Object.entries(stats)
    .map(([key, s]) => ({ s, ...splitSkill(key) }))
    .filter((x) => x.skill === skill && x.s.due <= now && isItem(x.id))
    .sort((a, b) => a.s.due - b.s.due)
    .map((x) => x.id)
}

/** Without any due, this many words are asked from English for the first time. */
const NEW_TO_RECALL = 5
/** Anki shows both how a word is read and what it means, so a week between reviews says you know it. */
const KNOWN_IN_ANKI = 'prop:ivl>=7 -is:suspended'

/** Words never asked from English before, whose meaning you got right here, best known first, or else have known in Anki for a while. */
async function newToRecall(url: string | null, max: number, skip: Set<string>): Promise<VocabEntry[]> {
  if (max <= 0) return []
  const fresh = (id: string) => !skip.has(id) && !history[skillId(id, 'production')]
  const ids = Object.entries(history)
    .map(([key, s]) => ({ s, ...splitSkill(key) }))
    // A miss takes the first steps back to 0.
    .filter((x) => x.skill === 'meaning' && x.s.box > 0 && isItem(x.id) && fresh(x.id))
    .sort((a, b) => b.s.box - a.s.box || a.s.misses - b.s.misses || b.s.last - a.s.last)
    .map((x) => x.id)
    .slice(0, 4 * max)
  const entries = await entriesById(ids, url)
  const usable = (e: VocabEntry | undefined): e is VocabEntry => !!e && e.kind === 'word' && hasMeaning(e.meaning)
  const out = ids.map((id) => entries.get(id)).filter(usable).slice(0, max)
  if (out.length >= max || !url) return out
  const have = new Set(out.map((e) => e.id))
  const more = (await findWords(url, KNOWN_IN_ANKI).catch(() => [])).filter((e) => usable(e) && fresh(e.id) && !have.has(e.id))
  return [...out, ...shuffle(more)].slice(0, max)
}

/** Older mix-ups are left to the Mix-ups tab: going through months of answers takes a while. */
const DUEL_DAYS = 30

/** Two words worth telling apart today, if there are any. */
export async function findDuel(): Promise<Pair | null> {
  const [{ answers }] = await Promise.all([wrongAnswers(), knowWords(), syncOwn().catch(() => {})])
  const recent = answers.filter((e) => e.at > Date.now() - DUEL_DAYS * DAY)
  const index = new WordIndex(known.words, recent, own.pairs.flatMap((p) => [p.a, p.b]))
  const tallies = tally(recent, index)
  return openPair(tallies, ownPairs(own.pairs, index, tallies))
}

export interface Drill {
  /** Words whose meaning to recall. */
  meaning: QuizItem[]
  /** Kana and words to read: failing a card in Anki is mostly forgetting what it means, if it has a meaning. */
  reading: QuizItem[]
  /** Words to come up with from the English: due ones, missed ones first, then new ones whose meaning you know. */
  production: QuizItem[]
  /** How many of them are due. */
  again: number
  /** Where the words in `meaning` come from, for the page to say so. */
  stuck: number
  failed: number
  looked: number
  trouble: number
}

/** Most words in a drill that are there because they keep failing: they come every day, and should leave room for others. */
const MAX_STUCK = 5
/** Words looked up in the story that have a place however much was failed, right after the first few of that: the day's session takes only the top of the list. */
const MIN_LOOKED = 5

/** Words on cards that have kept failing in Anki for weeks, worst first. Only the server has Anki's log. */
export async function stuckWords(url: string | null, max = Infinity): Promise<VocabEntry[]> {
  if (!url || !server.online) return []
  const cards = await stuckCards()
  const out: VocabEntry[] = []
  // A search says nothing about which card a word is from, so the worst are asked for first.
  for (let i = 0; i < cards.length && out.length < max; i += MAX_STUCK) out.push(...(await findWords(url, `cid:${cards.slice(i, i + MAX_STUCK).join(',')}`)))
  return out.slice(0, max)
}

/**
 * Meaning: words that keep failing in Anki, then ones failed there since yesterday, then meanings looked up in the story or missed here, then (only if
 * there are none of these) this week's words. Reading: what was misread here, and failed cards without English, such as kana.
 */
export async function buildDrill(url: string | null): Promise<Drill> {
  // An extra: without it the rest still works.
  const [keep, lately] = await Promise.all([stuckWords(url, MAX_STUCK).catch(() => []), url ? findWords(url, 'rated:2:1') : []])
  const kept = new Set(keep.map((e) => e.id))
  const all = [...keep, ...lately.filter((e) => !kept.has(e.id))]
  const unread = all.filter((e) => !hasMeaning(e.meaning))
  const have = new Set(all.map((e) => e.id))
  const missed = (skill: Skill) => troubleIds(history, Date.now(), skill)
  const due = [...missed('production'), ...dueIds(history, 'production')]
  // The meaning of a failed card is asked for anyway. Its reading, or the word itself, may be another problem.
  const waiting = waitingIds(history).filter((id) => !have.has(id))
  const ids = { waiting, meaning: missed('meaning').filter((id) => !have.has(id) && !waiting.includes(id)), reading: missed('reading'), production: [...new Set(due)] }
  const [forWaiting, forMeaning, forReading, forProduction] = await Promise.all([ids.waiting, ids.meaning, ids.reading, ids.production].map((some) => entriesById(some, url)))

  const askable = (some: string[], from: Map<string, VocabEntry>) => some.map((id) => from.get(id)).filter((e) => !!e && hasMeaning(e.meaning)) as VocabEntry[]
  const looked = askable(ids.waiting, forWaiting)
  const first = looked.slice(0, MIN_LOOKED)
  const failed = all.filter((e) => hasMeaning(e.meaning)).slice(0, DRILL_SIZE - first.length)
  const trouble = askable(ids.meaning, forMeaning).slice(0, DRILL_SIZE - failed.length - first.length)
  const more = looked.slice(MIN_LOOKED).slice(0, DRILL_SIZE - failed.length - first.length - trouble.length)
  let meaning = [...failed.slice(0, MAX_STUCK), ...first, ...failed.slice(MAX_STUCK), ...trouble, ...more]
  if (!meaning.length && url) meaning = shuffle((await findWords(url, 'rated:7')).filter((e) => hasMeaning(e.meaning))).slice(0, 10)

  const kana = new Map(buildKanaPool(ALL_KANA).map((k) => [k.id, k]))
  const without = new Set(unread.map((e) => e.id))
  const reading = [...unread, ...ids.reading.filter((id) => !without.has(id)).map((id) => kana.get(id) ?? forReading.get(id)).filter((e) => !!e)].slice(0, DRILL_SIZE)
  const again = ids.production.map((id) => forProduction.get(id)).filter((e) => !!e && hasMeaning(e.meaning)).slice(0, DRILL_SIZE) as VocabEntry[]
  // A word whose meaning is still being drilled comes later.
  const skip = new Set([...meaning, ...again].map((e) => e.id))
  const production = [...again, ...(await newToRecall(url, NEW_TO_RECALL - again.length, skip))]

  const shared = await sharedAmong([...meaning, ...reading.filter((e) => 'text' in e), ...production], url)
  const item = (e: VocabEntry | QuizItem) => ('text' in e ? toQuizItem(e, { showFurigana: false, shared }) : e)
  const items = (some: (VocabEntry | QuizItem)[]) => some.map(item).filter((i) => !!i)
  const stuck = failed.filter((e) => kept.has(e.id)).length
  return { meaning: items(meaning), reading: items(reading), production: items(production), again: again.length, stuck, failed: failed.length - stuck, looked: first.length + more.length, trouble: trouble.length }
}

const LENGTH_SIZE = 10

/** Words with a long vowel or っ to read: first `slipped`, then earlier ones where that went wrong, then others you study, or else easy ones. */
export async function lengthDrill(url: string | null, slipped: QuizItem[] = []): Promise<QuizItem[]> {
  const plain = (e: VocabEntry) => toQuizItem(e, { showFurigana: false })
  // Written in kana, a word would only have to be copied.
  const usable = (entries: VocabEntry[]) => entries.filter((e) => e.kind === 'word' && e.segments && hasLength(plain(e)!))
  const [{ answers }, studied] = await Promise.all([wrongAnswers(), url ? findWords(url, '-is:new').catch(() => []) : []])

  const typed = answers.filter((a) => !a.correct && a.wrong.length && typedJapanese(a)).sort((a, b) => b.at - a.at)
  const cards = new Map(studied.map((e) => [e.id, e]))
  // Words from the dictionary may be on no card.
  const others = await entriesById([...new Set(typed.map((a) => splitSkill(a.itemId).id).filter((id) => !cards.has(id) && isVocab(id)))], null)
  const wentWrong = typed.flatMap((a) => {
    const { id } = splitSkill(a.itemId)
    const word = cards.get(id) ?? others.get(id)
    // A sentence that was heard is stored on its word, but isn't about how that is read.
    return word && a.prompt === word.text && a.wrong.some((w) => isLength(slipsIn(plain(word)!, kanaToRomaji(w)))) ? [word] : []
  })

  const first = new Set(slipped.map((i) => i.id))
  const words = new Map(wentWrong.filter((e) => !first.has(e.id)).map((e) => [e.id, e]))
  const room = LENGTH_SIZE - first.size
  const fill = (some: VocabEntry[]) => {
    for (const e of shuffle(usable(some))) if (words.size < room && !first.has(e.id)) words.set(e.id, e)
  }
  fill(studied)
  if (words.size < room) fill((await loadVocab()).filter((e) => e.jlpt === 5))
  const picked = [...words.values()].slice(0, Math.max(0, room))
  const shared = await sharedAmong(picked, url)
  return [...slipped.map((i) => ({ ...i, segments: undefined })), ...picked.map((e) => toQuizItem(e, { showFurigana: false, shared })!)].slice(0, LENGTH_SIZE)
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
