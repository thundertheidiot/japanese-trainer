import { FORM_POINTS, GRAMMAR, grammarItemId, PARTICLE_POINTS, type GrammarPoint } from '../../server/grammar'
import { skillId } from '../../server/schedule'
import type { ItemStat } from '../../server/types'
import { ALWAYS } from '../builder/make'
import { openPoints } from '../builder/plan'
import { openForms } from '../forms/forms'
import { history, recordAnswer } from '../lib/history.svelte'
import { isKnown } from '../story/known'
import { weakest } from './weakest'

/** Particles and verb forms as you use them yourself. That is more than recognising them in the story, so it has a schedule of its own. */
export const producedId = (point: string): string => skillId(grammarItemId(point), 'production')
export const producedStat = (point: string): ItemStat | undefined => history[producedId(point)]
export const pointOf = (id: string): GrammarPoint => GRAMMAR.find((g) => g.id === id)!

/** In a round of the day's session, which asks about each at least once and has room left for what goes wrong. */
const FORMS_AT_ONCE = 3
const PARTICLES_AT_ONCE = 2

export const formsDue = (now = Date.now()): string[] => weakest(openForms(producedStat, isKnown), producedStat, FORMS_AT_ONCE, now)
/** は comes along in most sentences for the others, so there are only some for itself when nothing else is due. */
export function particlesDue(now = Date.now()): string[] {
  const others = weakest(openPoints(producedStat).filter((p) => p !== ALWAYS), producedStat, PARTICLES_AT_ONCE, now)
  return others.length ? others : weakest([ALWAYS], producedStat, 1, now)
}

/** Brings back what went wrong in a sentence of your own. Points you haven't met yet wait for their turn. */
export function recordMissed(points: string[], answer: string, now = Date.now()): void {
  for (const id of metOf(points)) recordAnswer({ id: producedId(id), prompt: pointOf(id).name, meaning: pointOf(id).short }, false, { now, mode: 'sentences', wrong: [answer] })
}
export const metOf = (points = [...PARTICLE_POINTS, ...FORM_POINTS]): string[] => points.filter((id) => producedStat(id)?.seen || history[grammarItemId(id)]?.seen)
