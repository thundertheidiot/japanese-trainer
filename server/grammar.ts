/**
 * Grammar for the story: the syllabus, finding its points in tokenized Japanese, picking what to
 * teach next, and asking about it. This is the one file to import; it works in Node and the browser.
 */
import { GRAMMAR, type GrammarPoint } from './grammar-points.ts'
import type { ItemStat } from './types.ts'

export { GRAMMAR, type GrammarPoint } from './grammar-points.ts'
export { findGrammar, type Token } from './grammar-find.ts'
export { grammarQuestions, type GrammarQuestion } from './grammar-questions.ts'

/** A point's id in the study history. It has one schedule, the plain (reading) one. */
export const grammarItemId = (id: string): string => `grammar:${id}`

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
