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

/** Every way to say one of the meanings: brackets may be left out or, like the "not" of "(not) very", said. */
function phrasings(meaning: string | undefined): string[] {
  const raw = (meaning ?? '').split(/[,;](?![^(]*\))/)
  return raw.flatMap((g) => {
    const full = g.replace(/[()]/g, ' ')
    // Without its "(not)" it would say the opposite.
    return /\((not|no|never)\)/i.test(g) ? [full] : [full, ...glosses(g)]
  })
}

/** What's left of an answer when only its content matters: "To talk!" → "talk". */
const bare = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9' ]/g, ' ')
    .replace(/\b(to|the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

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

/** 'typo' counts as right. Short words get no leeway: "hear" and "here" are different answers. */
export function gradeMeaning(meaning: string | undefined, given: string): 'right' | 'typo' | 'wrong' {
  const answer = bare(given)
  if (!answer) return 'wrong'
  // Several meanings may be given at once; each has to fit.
  const accepted = phrasings(meaning).flatMap((g) => [g, ...g.split('/')]).map(bare).filter(Boolean)
  const all = given.split(/[,;/]/).map(bare).filter(Boolean)
  if (accepted.includes(answer) || all.every((p) => accepted.includes(p))) return 'right'
  const near = (p: string) => accepted.some((a) => a === p || (a.length > 4 && oneOff(a, p)))
  return all.every(near) ? 'typo' : 'wrong'
}
