/** The day's session: a bit of everything, the harder kinds of practice included, in one go. */
export type SessionStep = 'review' | 'drill' | 'readings' | 'listen' | 'sentences'

/** At most this many of each, which makes about a quarter of an hour. The beds in the garden have the rest. */
const MOST: Record<SessionStep, number> = { review: 20, drill: 10, readings: 5, listen: 3, sentences: 2 }
/** What one takes, feedback included. */
const SECONDS: Record<SessionStep, number> = { review: 17, drill: 10, readings: 10, listen: 30, sentences: 75 }
const NAMES: Record<SessionStep, [one: string, more: string]> = {
  review: ['review', 'reviews'], drill: ['trouble word', 'trouble words'], readings: ['reading', 'readings'],
  listen: ['recording', 'recordings'], sentences: ['sentence', 'sentences'],
}

export interface Planned {
  step: SessionStep
  count: number
}

/** `there`: how much of each there is to do now. Steps finished today are left out. */
export function planSession(there: Record<SessionStep, number>, done: (step: SessionStep) => boolean): Planned[] {
  return (Object.keys(MOST) as SessionStep[]).map((step) => ({ step, count: Math.min(there[step], MOST[step]) })).filter((p) => p.count > 0 && !done(p.step))
}

export const stepName = ({ step, count }: Planned): string => `${count} ${NAMES[step][count === 1 ? 0 : 1]}`
export const minutesFor = (plan: Planned[]): number => Math.max(1, Math.round(plan.reduce((n, p) => n + p.count * SECONDS[p.step], 0) / 60))
