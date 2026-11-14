import type { VocabEntry } from '../../data/vocab/types'
import { CHOON, SOKUON } from '../../lib/japanese/romaji'
import type { VocabSettings } from '../../lib/settings.svelte'
import { buildKanaPool } from '../kana/pool'

/** Entries whose reading only uses the selected kana and that pass the other filters. */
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
      (f.includeKanji || !e.segments) &&
      (!f.minLength || e.units.length >= f.minLength) &&
      (!f.maxLength || e.units.length <= f.maxLength) &&
      e.units.every((u) => allowed.has(u)),
  )
}
