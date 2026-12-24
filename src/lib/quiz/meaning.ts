/** Grading English answers against dictionary glosses, without an AI. */

/** Separate meanings in a gloss: "to talk, to speak (casual)" → ["to talk", "to speak"]. */
export function glosses(meaning: string | undefined): string[] {
  return (meaning ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .split(/[,;]/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

const NEGATIVE = /\((not|no|never|none|nothing|nobody|cannot|can't|hardly|without)\)/gi
/** "north, south, east and west" and "library, museum, etc." say one thing, not several. */
const isList = (parts: string[]) => parts.slice(1).some((p) => /\betc\b|\S (and|or) \S|^\s*(and|or) \S/i.test(p))

/** Every way to say one of the meanings: brackets may be left out or, like the "not" of "(not) very", said. */
function phrasings(meaning: string | undefined): string[] {
  // Long glosses are cut off, sometimes inside a remark.
  const senses = (meaning ?? '').replace(/\([^)]*$/, '').split(/;(?![^(]*\))/).flatMap((s) => {
    const parts = s.split(/,(?![^(]*\))/)
    return isList(parts) ? [s] : parts
  })
  return senses.flatMap((g) => {
    const full = g.replace(/[()]/g, ' ')
    // Without its "(not)" it would say the opposite.
    return g.search(NEGATIVE) >= 0 ? [full] : [full, g.replace(/\([^)]*\)/g, ' ')]
  })
}

/** "to hear" and "hear" are one answer, and so are "(not) very" and "not very". Other remarks may tell words apart. */
function plain(gloss: string): string {
  const g = gloss.replace(/\((not|no|never|none|nothing|nobody|cannot|can't|hardly|without)\)/g, '$1').replace(/\s+/g, ' ').trim()
  return g.replace(/\b(to|a|an|the) (?=[^()]*(\(|$))/g, '').trim() || g
}

/** Glosses with their remarks kept, as in "to give (to me)", since that may be all that tells two words apart. */
export const fullGlosses = (meaning = '') =>
  (meaning.toLowerCase().match(/(?:\([^)]*\)|[^,;])+/g) ?? []).map(plain).filter(Boolean)

/** What's left of an answer when only its content matters: "To talk!" → "talk". */
function bare(s: string): string {
  const words = s.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim()
  // Unless that is all there is: some gloss is just "to".
  return words.replace(/\b(to|the|a|an)\b/g, ' ').replace(/\s+/g, ' ').trim() || words
}

/** What counts as right for each meaning, worked out once: the mix-up map grades by the million. */
const known = new Map<string, string[]>()
function accepted(meaning = ''): string[] {
  let out = known.get(meaning)
  if (!out) known.set(meaning, (out = [...new Set(phrasings(meaning).flatMap((g) => [g, ...(/\band\/or\b/i.test(g) ? [] : g.split('/'))]).map(bare))].filter((g) => g && g !== 'etc')))
  return out
}

/** Whether there is anything to type: some cards have no English. */
export const hasMeaning = (meaning: string | undefined): boolean => accepted(meaning).length > 0

/** Is `a` one inserted, dropped, swapped or replaced letter away from `b`? */
function oneOff(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  let j = 0
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  const x = a.slice(i, a.length - j)
  const y = b.slice(i, b.length - j)
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0])
}

export type Grade = 'right' | 'typo' | 'wrong'

/** Grades one answer against many meanings. */
export function grader(given: string): (meaning: string | undefined) => Grade {
  const answer = bare(given)
  // Several meanings may be given at once; each has to fit.
  const all = given.split(/[,;/]/).map(bare).filter(Boolean)
  return (meaning) => {
    if (!answer) return 'wrong'
    const ok = accepted(meaning)
    if (ok.includes(answer) || all.every((p) => ok.includes(p))) return 'right'
    return all.every((p) => ok.some((a) => a === p || (a.length > 4 && oneOff(a, p)))) ? 'typo' : 'wrong'
  }
}

/** 'typo' counts as right. Short words get no leeway: "hear" and "here" are different answers. */
export const gradeMeaning = (meaning: string | undefined, given: string): Grade => grader(given)(meaning)
