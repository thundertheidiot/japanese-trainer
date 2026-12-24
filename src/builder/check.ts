import { JOBS } from './jobs'
import type { Phrase, Sentence } from './make'

/** What lies in the answer: a word of the sentence, by its id, or a particle. */
export type Placed = { word: string } | { particle: string }

export interface PhraseCheck {
  phrase: Phrase
  /** The particle after it, '' for none. */
  given: string
  state: 'right' | 'maybe' | 'wrong'
  /** Said about a `right` or `maybe` one. */
  note?: string
  /** The grammar point a right answer shows you know. */
  point?: string
}

export interface Check {
  /** Everything fits, in an order that works. */
  ok: boolean
  phrases: PhraseCheck[]
  /** What is wrong with the order of the words, if something is. */
  order: string | null
}

/**
 * Checks what was built. Japanese only fixes the verb at the end and what の or と ties together, so the
 * phrases may come in any order, and a particle counts by the word in front of it.
 */
export function check(s: Sentence, answer: Placed[]): Check {
  const at = new Map<string, { place: number; given: string }>()
  let order: string | null = null
  let place = 0
  let now: { place: number; given: string } | null = null
  for (const a of answer) {
    if ('word' in a) at.set(a.word, (now = { place: place++, given: '' }))
    else if (now) now.given += a.particle
    else order = 'A particle goes after the word it belongs to, so it can\'t come first.'
  }

  const phrases = s.phrases.map((phrase, i): PhraseCheck => {
    const mine = at.get(phrase.piece.id)
    // 本と傘を is the same as 傘と本を.
    const partner = phrase.joined === 'and' ? s.phrases[i + 1] : i && s.phrases[i - 1].joined === 'and' ? s.phrases[i - 1] : null
    const other = partner && at.get(partner.piece.id)
    const swapped = !!mine && !!other && (phrase.joined === 'and' ? mine.place > other.place : mine.place < other.place)
    return judge(swapped ? partner!.job : phrase.job, swapped ? partner!.maybe : phrase.maybe, phrase, mine?.given ?? '')
  })

  const placeOf = (id: string) => at.get(id)?.place ?? -1
  if (at.size < s.phrases.length + 1) order ??= 'Some words are still missing.'
  else if (placeOf(s.end.id) !== s.phrases.length) order ??= 'The verb comes last.'
  else if (at.get(s.end.id)!.given) order ??= 'Nothing comes after the verb here.'
  s.phrases.forEach((p, i) => {
    if (!p.joined || order) return
    const [a, b] = [placeOf(p.piece.id), placeOf(s.phrases[i + 1].piece.id)]
    if (p.joined === 'owner' && b !== a + 1) order = `Whose it is comes right before the thing: ${p.piece.text}, then ${s.phrases[i + 1].piece.text}.`
    if (p.joined === 'and' && Math.abs(a - b) !== 1) order = `${p.piece.text} and ${s.phrases[i + 1].piece.text} are listed together, so they go side by side.`
  })
  return { ok: !order && phrases.every((p) => p.state === 'right'), phrases, order }
}

function judge(id: Phrase['job'], maybe: Record<string, string>, phrase: Phrase, given: string): PhraseCheck {
  const job = JOBS[id]
  if (given === job.particle) return { phrase, given, state: 'right', point: given ? job.point : undefined }
  const also = job.also?.find((a) => a.particle === given)
  if (also) return { phrase, given, state: 'right', note: also.note, point: also.point }
  const note = maybe[given]
  if (note) return { phrase, given, state: 'maybe', note }
  // 学校には, 家では: right, with a topic on top.
  if (given === `${job.particle}は` && job.particle && !/^[はがをものと]$/.test(job.particle)) return { phrase, given, state: 'right', point: job.point, note: `${given} is fine: は on top makes it the topic.` }
  return { phrase, given, state: 'wrong' }
}
