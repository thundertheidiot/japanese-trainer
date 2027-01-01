import { expect, it } from 'vitest'
import { FORM_POINTS } from '../../server/grammar'
import type { ItemStat } from '../../server/types'
import { FORMS } from '../forms/forms'
import { weakest } from './weakest'

const stat = (box: number, misses = 0, due = 0): ItemStat => ({ box, due, seen: 10, misses, last: 0 })
const of = (stats: Record<string, ItemStat>) => (id: string) => stats[id]

it('takes the shakiest of what is due, and only then what is new', () => {
  const all = { a: stat(3), b: stat(0, 2), c: stat(0, 7), d: stat(1), e: stat(0, 9, Infinity) }
  expect(weakest(['a', 'b', 'c', 'd', 'e', 'new'], of(all), 3, 1)).toEqual(['c', 'b', 'd'])
  expect(weakest(['a', 'e', 'new', 'newer', 'newest'], of(all), 3, 1)).toEqual(['a', 'new', 'newer'])
})
it('has nothing while none is due, or before you have begun', () => {
  expect(weakest(['e', 'new'], of({ e: stat(0, 9, Infinity) }), 3, 1)).toEqual([])
  expect(weakest(['new'], () => undefined, 3, 1)).toEqual([])
})
it('has the same verb forms on the server, which names them to the AI', () => {
  expect(FORMS.map((f) => f.id)).toEqual(FORM_POINTS)
})
