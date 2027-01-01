/** The day's session: a bit of everything, the harder kinds of practice included, in one go. */
export type SessionStep = 'review' | 'drill' | 'duel' | 'readings' | 'production' | 'forms' | 'builder' | 'listen' | 'sentences'

/** At most this many of each, in this order, which makes about a quarter of an hour. The beds in the garden have the rest. */
export const MOST: Record<SessionStep, number> = { review: 15, drill: 10, duel: 1, readings: 5, production: 5, forms: 5, builder: 3, listen: 3, sentences: 2 }
/** What one takes, feedback included. */
const SECONDS: Record<SessionStep, number> = { review: 17, drill: 10, duel: 50, readings: 10, production: 12, forms: 12, builder: 30, listen: 30, sentences: 75 }
const NAMES: Record<SessionStep, [one: string, more: string]> = {
  review: ['review', 'reviews'], drill: ['trouble word', 'trouble words'], duel: ['duel', 'duels'], readings: ['reading', 'readings'],
  production: ['word from English', 'words from English'], forms: ['verb form', 'verb forms'], builder: ['sentence to build', 'sentences to build'],
  listen: ['recording', 'recordings'], sentences: ['sentence', 'sentences'],
}
const STEPS = Object.keys(MOST) as SessionStep[]
/** These bring up new trouble words and mix-ups, so what follows them is picked again. */
export const REPLANS: SessionStep[] = ['review', 'drill']

export interface Planned {
  step: SessionStep
  count: number
}
/** How much of each there is to do now. */
export type There = Record<SessionStep, number>

/** Steps finished today are left out, and with `after`, those up to that one. */
export function planSession(there: There, done: (step: SessionStep) => boolean, after?: SessionStep): Planned[] {
  return STEPS.slice(after ? STEPS.indexOf(after) + 1 : 0)
    .map((step) => ({ step, count: Math.min(there[step], MOST[step]) }))
    .filter((p) => p.count > 0 && !done(p.step))
}

export const stepName = ({ step, count }: Planned): string => `${count} ${NAMES[step][count === 1 ? 0 : 1]}`
export const minutesFor = (plan: Planned[]): number => Math.max(1, Math.round(plan.reduce((n, p) => n + p.count * SECONDS[p.step], 0) / 60))
