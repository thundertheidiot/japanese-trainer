import type { VocabEntry } from '../data/vocab/types'
import { findNotes } from '../lib/anki'
import { history } from '../lib/history.svelte'
import type { QuizItem } from '../lib/quiz/types'
import { shuffle } from '../lib/quiz/shuffle'
import { SCRIPTS } from '../data/kana'
import { rowKey } from '../lib/quiz/selection'
import { cleanField } from '../sources/anki/notes'
import { findWords } from '../sources/anki/words'
import { buildKanaPool } from '../sources/kana/pool'
import { toQuizItem } from '../sources/vocab/items'
import { loadVocab } from '../sources/vocab/load'

const HOUR = 60 * 60 * 1000
export const DRILL_SIZE = 15

/** Study day, changing at 4am like Anki's default. */
export function studyDay(now = Date.now()): string {
  return new Date(now - 4 * HOUR).toLocaleDateString('sv')
}

/** Ids missed in the trainer that are due again, most missed first. */
export function troubleIds(stats: typeof history, now = Date.now()): string[] {
  return Object.entries(stats)
    .filter(([, s]) => s.misses > 0 && s.due <= now)
    .sort(([, a], [, b]) => b.misses - a.misses)
    .map(([id]) => id)
}

export interface Drill {
  items: QuizItem[]
  /** Where they come from, for the page to say so. */
  failed: number
  trouble: number
}

const item = (e: VocabEntry) => toQuizItem(e, { showFurigana: false })

/** Words failed in Anki since yesterday, then trainer misses, then (only if there are neither) this week's words. */
export async function buildDrill(url: string | null): Promise<Drill> {
  const failed = url ? (await findWords(url, 'rated:2:1')).slice(0, DRILL_SIZE).map(item).filter((i) => !!i) : []
  const have = new Set(failed.map((i) => i.id))
  const ids = troubleIds(history).filter((id) => !have.has(id))
  const trouble = (await itemsById(ids, url)).slice(0, DRILL_SIZE - failed.length)
  let items = [...failed, ...trouble]
  if (!items.length && url) items = shuffle(await findWords(url, 'rated:7')).slice(0, 10).map(item).filter((i) => !!i)
  return { items, failed: failed.length, trouble: trouble.length }
}

/** Quiz items for history ids, in the same order. Ids that no longer exist are left out. */
async function itemsById(ids: string[], url: string | null): Promise<QuizItem[]> {
  const wanted = new Set(ids)
  const found = new Map<string, QuizItem>()
  const allRows = SCRIPTS.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => rowKey(s.id, g.id, r.id))))
  for (const k of buildKanaPool(allRows)) if (wanted.has(k.id)) found.set(k.id, k)
  const add = (entries: VocabEntry[]) => {
    for (const e of entries) {
      const i = wanted.has(e.id) && item(e)
      if (i) found.set(e.id, i)
    }
  }
  if (ids.some((id) => /^(vocab|phrase):/.test(id))) add(await loadVocab())
  const notes = ids.map((id) => /^anki:(\d+)$/.exec(id)?.[1]).filter(Boolean).slice(0, 100)
  if (url && notes.length) add(await findWords(url, `nid:${notes.join(',')}`))
  return ids.map((id) => found.get(id)).filter((i) => !!i)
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
