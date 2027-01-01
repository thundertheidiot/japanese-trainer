/**
 * Grammar for the story: the syllabus, finding its points in tokenized Japanese, picking what to
 * teach next, and asking about it. This is the one file to import; it works in Node and the browser.
 */
import { GRAMMAR, GRAMMAR_SECTIONS, type GrammarPoint } from './grammar-points.ts'
import { KNOWN_BOX } from './schedule.ts'
import type { ItemStat } from './types.ts'

export { FORM_POINTS, GRAMMAR, PARTICLE_POINTS, type GrammarPoint } from './grammar-points.ts'
export { findGrammar, type Token } from './grammar-find.ts'
export { grammarQuestions, type GrammarQuestion } from './grammar-questions.ts'

/** A point's id in the study history. It has one schedule, the plain (reading) one. */
export const grammarItemId = (id: string): string => `grammar:${id}`

/** The syllabus under its headings, in teaching order. */
export function grammarSections(): { title: string; points: GrammarPoint[] }[] {
  const starts = GRAMMAR_SECTIONS.map((s) => GRAMMAR.findIndex((g) => g.id === s.from))
  return GRAMMAR_SECTIONS.map(({ title }, i) => ({ title, points: GRAMMAR.slice(starts[i], starts[i + 1]) }))
}

const DAY = 24 * 60 * 60 * 1000
/** Points marked together are checked over this many days, starting after the first wait of a known one. */
const CHECK_SPREAD = 28

/**
 * The schedule of a point you say you know: a known one's, so it doesn't hold up new grammar. It still gets checked,
 * a week or more later. The app and the server both work it out, so it goes by nothing but the id and the time.
 */
export function afterMarkedKnown(before: ItemStat | null | undefined, itemId: string, at: number): ItemStat {
  const index = Math.max(0, GRAMMAR.findIndex((g) => grammarItemId(g.id) === itemId))
  return {
    seen: 1,
    misses: 0,
    ...before,
    box: Math.max(before?.box ?? 0, KNOWN_BOX),
    due: at + (8 + (index % CHECK_SPREAD)) * DAY,
    last: at,
  }
}

/** The points answered or marked as known so far. */
export const metGrammar = (stats: Record<string, ItemStat | undefined>): GrammarPoint[] => GRAMMAR.filter((g) => stats[grammarItemId(g.id)]?.seen)

/** Below this box (right on two different days) a point is still shaky. */
const STEADY_BOX = 2
/** No new points while this many are shaky. */
const MAX_SHAKY = 3
const MAX_PRACTISE = 4

/**
 * What the next story should teach. `practise` has the points that are due, missed ones first, and
 * then ones that are still shaky; well-known points that aren't due are left alone.
 */
export function chooseGrammar(
  stats: Record<string, ItemStat | undefined>,
  now = Date.now(),
): { introduce: GrammarPoint | null; practise: GrammarPoint[] } {
  const stat = (id: string) => stats[grammarItemId(id)]
  const met = GRAMMAR.flatMap((point) => {
    const s = stat(point.id)
    return s?.seen ? [{ point, s, due: s.due <= now, shaky: s.box < STEADY_BOX }] : []
  })
  const introduce =
    met.filter((m) => m.shaky).length >= MAX_SHAKY
      ? null
      : (GRAMMAR.find((p) => !stat(p.id)?.seen && (p.needs ?? []).every((id) => (stat(id)?.box ?? 0) > 0)) ?? null)
  const practise = met
    .filter((m) => m.due || m.shaky)
    .sort(
      (a, b) =>
        Number(b.due) - Number(a.due) ||
        // Due the moment it was last answered means that answer was wrong.
        Number(b.s.due <= b.s.last) - Number(a.s.due <= a.s.last) ||
        a.s.box - b.s.box ||
        a.s.due - b.s.due,
    )
    .slice(0, MAX_PRACTISE)
    .map((m) => m.point)
  return { introduce, practise }
}
