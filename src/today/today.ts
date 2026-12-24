import { splitSkill, type Skill } from '../../server/schedule'
import type { VocabEntry } from '../data/vocab/types'
import { history } from '../lib/history.svelte'
import { hasMeaning } from '../lib/quiz/meaning'
import type { QuizItem } from '../lib/quiz/types'
import { hasLength, isLength, slipsIn } from '../lib/quiz/slip'
import { shuffle } from '../lib/quiz/shuffle'
import { kanaToRomaji } from '../lib/japanese/romaji'
import { server, stuckCards } from '../lib/server.svelte'
import { wrongAnswers } from '../mixups/answers.svelte'
import { typedJapanese } from '../mixups/pairs'
import { SCRIPTS } from '../data/kana'
import { rowKey } from '../lib/quiz/selection'
import { findWords } from '../sources/anki/words'
import { buildKanaPool } from '../sources/kana/pool'
import { sharedSpellings, toQuizItem } from '../sources/vocab/items'
import { loadVocab } from '../sources/vocab/load'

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
  /** Words to come up with from the English, missed before and due again. */
  production: QuizItem[]
  /** Where the words in `meaning` come from, for the page to say so. */
  stuck: number
  failed: number
  trouble: number
}

/** Most words in a drill that are there because they keep failing: they come every day, and should leave room for others. */
const MAX_STUCK = 5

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
 * Meaning: words that keep failing in Anki, then ones failed there since yesterday, then meanings missed here, then (only if
 * there are none of these) this week's words. Reading: what was misread here, and failed cards without English, such as kana.
 */
export async function buildDrill(url: string | null): Promise<Drill> {
  // An extra: without it the rest still works.
  const [keep, lately] = await Promise.all([stuckWords(url, MAX_STUCK).catch(() => []), url ? findWords(url, 'rated:2:1') : []])
  const kept = new Set(keep.map((e) => e.id))
  const all = [...keep, ...lately.filter((e) => !kept.has(e.id))]
  const failed = all.filter((e) => hasMeaning(e.meaning)).slice(0, DRILL_SIZE)
  const unread = all.filter((e) => !hasMeaning(e.meaning))
  const have = new Set(all.map((e) => e.id))
  const missed = (skill: Skill) => troubleIds(history, Date.now(), skill)
  // The meaning of a failed card is asked for anyway. Its reading, or the word itself, may be another problem.
  const ids = { meaning: missed('meaning').filter((id) => !have.has(id)), reading: missed('reading'), production: missed('production') }
  const [forMeaning, forReading, forProduction] = await Promise.all([ids.meaning, ids.reading, ids.production].map((some) => entriesById(some, url)))

  const trouble = ids.meaning.map((id) => forMeaning.get(id)).filter((e) => !!e && hasMeaning(e.meaning)).slice(0, DRILL_SIZE - failed.length) as VocabEntry[]
  let meaning = [...failed, ...trouble]
  if (!meaning.length && url) meaning = shuffle((await findWords(url, 'rated:7')).filter((e) => hasMeaning(e.meaning))).slice(0, 10)

  const kana = new Map(buildKanaPool(ALL_KANA).map((k) => [k.id, k]))
  const without = new Set(unread.map((e) => e.id))
  const reading = [...unread, ...ids.reading.filter((id) => !without.has(id)).map((id) => kana.get(id) ?? forReading.get(id)).filter((e) => !!e)].slice(0, DRILL_SIZE)
  const production = ids.production.map((id) => forProduction.get(id)).filter((e) => !!e && hasMeaning(e.meaning)).slice(0, DRILL_SIZE) as VocabEntry[]

  const shared = await sharedAmong([...meaning, ...reading.filter((e) => 'text' in e), ...production], url)
  const item = (e: VocabEntry | QuizItem) => ('text' in e ? toQuizItem(e, { showFurigana: false, shared }) : e)
  const items = (some: (VocabEntry | QuizItem)[]) => some.map(item).filter((i) => !!i)
  const stuck = failed.filter((e) => kept.has(e.id)).length
  return { meaning: items(meaning), reading: items(reading), production: items(production), stuck, failed: failed.length - stuck, trouble: trouble.length }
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
