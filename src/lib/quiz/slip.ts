import { normalize } from './answer'
import { nearestSpelling } from './diff'
import type { QuizItem } from './types'

/** Ways to get a reading nearly right. */
export type Slip = 'long' | 'tsu' | 'n' | 'voiced'

const NAMES: Record<Slip, string> = { long: 'the long vowel', tsu: 'the small っ', n: 'ん', voiced: 'the ゛ or ゜' }

/** う after a kanji ends a verb (思う): it's no long vowel, though it's spelled like one. */
const isVerb = (item: QuizItem) => /\p{Script=Han}う$/u.test(item.prompt)

/** Rōmaji with every vowel short. */
function shortened(s: string, verb: boolean): string {
  const [body, end] = verb && s.endsWith('u') ? [s.slice(0, -1), '|u'] : [s, '']
  return body.replace(/([aiueo])-/g, '$1').replace(/([aiueo])\1+/g, '$1').replace(/ou/g, 'o').replace(/ei/g, 'e') + end
}
const undoubled = (s: string) => s.replace(/tch/g, 'ch').replace(/([bcdfghjkmpqrstvwyz])\1+/g, '$1')
const unvoiced = (s: string) => s.replace(/j(?=[aiueo])/g, 'sh').replace(/z/g, 's').replace(/g/g, 'k').replace(/d/g, 't').replace(/[bp]/g, 'h').replace(/f(?=u)/g, 'h')

/** What two spellings have in common when a kind of slip is overlooked. */
const LEVEL: Record<Slip, ((s: string, verb: boolean) => string)[]> = {
  long: [shortened],
  tsu: [undoubled],
  // Typed as a plain n where it needs nn, or left out.
  n: [(s) => s.replace(/n'|nn/g, 'n'), (s) => s.replace(/n'/g, '').replace(/nn/g, 'n').replace(/n(?![aiueoy])/g, '')],
  voiced: [unvoiced],
}

/** The one thing (or both the long vowel and っ) that keeps `typed`, in rōmaji, from being right. */
export function slipsIn(item: QuizItem, typed: string): Slip[] {
  const given = normalize(typed)
  if (!given) return []
  const right = normalize(nearestSpelling(item, given))
  if (given === right) return []
  const verb = isVerb(item)
  for (const slip of Object.keys(LEVEL) as Slip[]) if (LEVEL[slip].some((f) => f(given, verb) === f(right, verb))) return [slip]
  const both = (s: string) => undoubled(shortened(s, verb))
  return both(given) === both(right) ? ['long', 'tsu'] : []
}

/** "Right except for the long vowel", or '' when it was more than that. */
export function nameSlip(slips: Slip[]): string {
  return slips.length ? `Right except for ${slips.map((s) => NAMES[s]).join(' and ')}` : ''
}

/** Slips in how long a sound is held, which have a drill of their own. */
export const isLength = (slips: Slip[]): boolean => slips.some((s) => s === 'long' || s === 'tsu')

/** Whether there is a long vowel or っ in it to get wrong. */
export function hasLength(item: QuizItem): boolean {
  const right = normalize(item.answers[0])
  const verb = isVerb(item)
  return undoubled(right) !== right || shortened(right, verb).replace('|', '') !== right
}
