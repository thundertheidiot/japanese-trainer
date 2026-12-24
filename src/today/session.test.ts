import { expect, it } from 'vitest'
import { minutesFor, planSession, stepName } from './session'

const plenty = { review: 59, drill: 15, readings: 15, listen: 3, sentences: 2 }

it('takes some of everything, within a quarter of an hour', () => {
  const plan = planSession(plenty, () => false)
  expect(plan.map(stepName)).toEqual(['20 reviews', '10 trouble words', '5 readings', '3 recordings', '2 sentences'])
  expect(minutesFor(plan)).toBeGreaterThanOrEqual(10)
  expect(minutesFor(plan)).toBeLessThanOrEqual(15)
})

it('leaves out what is done or not there', () => {
  expect(planSession({ ...plenty, readings: 0, sentences: 0, review: 1 }, (s) => s === 'drill').map(stepName)).toEqual(['1 review', '3 recordings'])
  expect(planSession(plenty, () => true)).toEqual([])
})
