import { expect, it } from 'vitest'
import type { ProgressState } from '../../server/types'
import { gainSince } from './progress.svelte'

const state = (over: object): ProgressState =>
  ({ xp: 100, level: 2, today: { day: 'mon', xp: 50, goal: 200 }, quests: [{ id: 'q', text: 'Quest', done: 1, goal: 3 }], badges: [{ id: 'b', name: 'Badge', earned: null }], ...over }) as never
const fresh = () => ({ xp: -1, level: 0, day: '', goal: false, quests: [] as string[], badges: [] as string[] })

it('tells everything new once', () => {
  const last = fresh()
  expect(gainSince(last, state({}))).toMatchObject({ xp: 0, level: 2 })
  const more = state({ xp: 260, level: 3, today: { day: 'mon', xp: 210, goal: 200 }, quests: [{ id: 'q', text: 'Quest', done: 3, goal: 3 }], badges: [{ id: 'b', name: 'Badge', earned: 'mon' }] })
  expect(gainSince(last, more)).toMatchObject({ xp: 160, level: 3, goal: true, quests: ['Quest'], badges: [{ id: 'b' }] })
  expect(gainSince(last, more)).toEqual({ xp: 0, level: null, goal: false, quests: [], badges: [] })
  // The same quest on another day is news again; a badge isn't.
  expect(gainSince(last, { ...more, today: { ...more.today, day: 'tue' } })).toMatchObject({ goal: true, quests: ['Quest'], badges: [] })
})
