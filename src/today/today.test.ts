import { expect, it } from 'vitest'
import { studyDay, troubleIds } from './today'

const stat = (misses: number, due: number) => ({ box: 0, due, seen: 5, misses, last: 0 })

it('starts a new study day at 4am', () => {
  expect(studyDay(new Date(2026, 4, 2, 3, 59).getTime())).toBe('2026-05-01')
  expect(studyDay(new Date(2026, 4, 2, 4, 0).getTime())).toBe('2026-05-02')
})

it('drills due misses, worst first', () => {
  expect(troubleIds({ a: stat(1, 0), b: stat(3, 0), never: stat(0, 0), later: stat(9, 100) }, 50)).toEqual(['b', 'a'])
})
