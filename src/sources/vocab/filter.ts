import { skillId, type Skill } from '../../../server/schedule'
import { history } from '../../lib/history.svelte'
import type { VocabEntry } from '../../data/vocab/types'
import { CHOON, SOKUON } from '../../lib/japanese/romaji'
import type { VocabSettings } from '../../lib/settings.svelte'
import { buildKanaPool } from '../kana/pool'

/** Entries that pass the filters (incl. reading only the selected kana, when that's on). */
export function filterVocab(entries: VocabEntry[], f: VocabSettings): VocabEntry[] {
  const allowed = new Set(buildKanaPool(f.selection).map((i) => i.prompt))
  if (f.allowSpecial) {
    for (const s of SOKUON) allowed.add(s)
    allowed.add(CHOON)
  }
  return entries.filter(
    (e) =>
      f.kinds[e.kind] &&
      (!f.topN || e.rank < f.topN) &&
      // Curated phrases are beginner material, so the JLPT filter keeps them. A sentence's level is
      // that of its hardest word.
      (!f.jlpt || e.kind === 'phrase' || e.jlpt >= f.jlpt) &&
      (f.includeKanji || !e.segments) &&
      (!f.minLength || e.units.length >= f.minLength) &&
      (!f.maxLength || e.units.length <= f.maxLength) &&
      (!f.kanaFilter || e.units.every((u) => allowed.has(u))),
  )
}

/** JLPT words easiest-first, then everything else; ties keep frequency order. */
function newWordRank(e: VocabEntry): number {
  return e.jlpt ? 6 - e.jlpt : 6
}

/** One phrase per this many new items, so rounds aren't all greetings or all single words. */
const PHRASE_EVERY = 4

/** New words easiest first, with curated phrases spread evenly through them. */
function orderNew(fresh: VocabEntry[]): VocabEntry[] {
  const phrases = fresh.filter((e) => e.kind === 'phrase')
  const words = fresh.filter((e) => e.kind !== 'phrase').sort((a, b) => newWordRank(a) - newWordRank(b))
  const out: VocabEntry[] = []
  while (phrases.length || words.length) {
    const takePhrase = !words.length || (phrases.length && out.length % PHRASE_EVERY === PHRASE_EVERY - 1)
    out.push((takePhrase ? phrases : words).shift()!)
  }
  return out
}

/**
 * Words for a round, using the study history of the skill it tests: due reviews (most overdue first), then new words
 * (easiest first, phrases mixed in), then not-yet-due words whose review is soonest.
 */
export function pickSmart(entries: VocabEntry[], n: number, now = Date.now(), skill: Skill = 'reading'): VocabEntry[] {
  const statOf = (e: VocabEntry) => history[skillId(e.id, skill)]
  const due: VocabEntry[] = []
  const fresh: VocabEntry[] = []
  const ahead: VocabEntry[] = []
  for (const e of entries) {
    const s = statOf(e)
    if (!s) fresh.push(e)
    else if (s.due <= now) due.push(e)
    else ahead.push(e)
  }
  const dueAt = (e: VocabEntry) => statOf(e)!.due
  due.sort((a, b) => dueAt(a) - dueAt(b))
  ahead.sort((a, b) => dueAt(a) - dueAt(b))
  return [...due, ...orderNew(fresh), ...ahead].slice(0, n)
}
