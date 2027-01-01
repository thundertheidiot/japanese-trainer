import { expect, it } from 'vitest'
import { minutesFor, MOST, planSession, stepName } from './session'

const plenty = { review: 59, drill: 15, duel: 1, readings: 15, production: 9, forms: Infinity, builder: Infinity, listen: 30, sentences: Infinity }

it('takes some of everything, within a quarter of an hour', () => {
  const plan = planSession(plenty, () => false)
  expect(Object.fromEntries(plan.map((p) => [p.step, p.count]))).toEqual(MOST)
  expect(plan.map(stepName).slice(0, 3)).toEqual(['15 reviews', '10 trouble words', '1 duel'])
  expect(minutesFor(plan)).toBeGreaterThanOrEqual(10)
  expect(minutesFor(plan)).toBeLessThanOrEqual(15)
})

it('leaves out what is done or not there', () => {
  expect(planSession({ ...plenty, readings: 0, sentences: 0, duel: 0, production: 0, forms: 0, builder: 0, review: 1 }, (s) => s === 'drill').map(stepName)).toEqual(['1 review', '3 recordings'])
  expect(planSession(plenty, () => true)).toEqual([])
})

it("doesn't go back to a step before the one it goes on from, such as a skipped one", () => {
  expect(planSession(plenty, () => false, 'drill').map((p) => p.step)).toEqual(['duel', 'readings', 'production', 'forms', 'builder', 'listen', 'sentences'])
})
