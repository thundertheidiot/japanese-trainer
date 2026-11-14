import { beforeEach, describe, expect, it } from 'vitest'
import type { VocabEntry } from '../data/vocab/types'
import { pickSmart } from '../sources/vocab/filter'
import { history, recordRun, resetHistory, statusOf } from './history.svelte'
import type { QuizItem } from './quiz/types'

const DAY = 24 * 60 * 60 * 1000
const item = (id: string) => ({ id, prompt: id, answers: [id], script: 'hiragana' }) as QuizItem
const run = (id: string, firstTry: boolean, now: number) =>
  recordRun({ items: [{ item: item(id), attempts: ['x'], firstTry }] }, now)

beforeEach(() => resetHistory())

describe('recordRun', () => {
  it('moves words up the schedule when answered right while due', () => {
    let now = 1_000_000
    run('a', true, now)
    expect(history.a.box).toBe(1)
    expect(statusOf('a', now)).toBe('learning')
    expect(statusOf('a', now + DAY)).toBe('due')
    for (let i = 0; i < 4; i++) {
      now = history.a.due
      run('a', true, now)
    }
    expect(history.a.box).toBe(5)
    expect(statusOf('a', now + 1)).toBe('known')
  })

  it('does not stretch the interval for early reviews', () => {
    run('a', true, 0)
    const due = history.a.due
    run('a', true, 1000)
    expect(history.a).toMatchObject({ box: 1, due, seen: 2 })
  })

  it('drops missed words back and makes them due now', () => {
    let now = 0
    for (let i = 0; i < 5; i++) run('a', true, (now = history.a?.due ?? 0))
    run('a', false, now + 5)
    expect(history.a).toMatchObject({ box: 3, misses: 1, due: now + 5 })
  })

  it('ignores items that were never answered', () => {
    recordRun({ items: [{ item: item('a'), attempts: [], firstTry: false }] })
    expect(history.a).toBeUndefined()
  })
})

describe('pickSmart', () => {
  const entry = (id: string, kind: VocabEntry['kind'], jlpt: number) => ({ id, kind, jlpt }) as VocabEntry
  const pool = [entry('n1', 'word', 1), entry('none', 'word', 0), entry('n5', 'word', 5), entry('phrase', 'phrase', 0), entry('known', 'word', 5), entry('due', 'word', 3)]

  it('puts due reviews first, then new words easiest first, then not-yet-due words', () => {
    run('known', true, 0) // due after a day
    run('due', false, 0) // due now
    expect(pickSmart(pool, 10, 1000).map((e) => e.id)).toEqual(['due', 'n5', 'n1', 'none', 'phrase', 'known'])
    expect(pickSmart(pool, 2, 1000).map((e) => e.id)).toEqual(['due', 'n5'])
  })

  it('spreads phrases through the new words', () => {
    const many = [
      ...Array.from({ length: 4 }, (_, i) => entry(`p${i}`, 'phrase', 0)),
      ...Array.from({ length: 9 }, (_, i) => entry(`w${i}`, 'word', 5)),
    ]
    expect(pickSmart(many, 13).map((e) => e.id).join(' ')).toBe('w0 w1 w2 p0 w3 w4 w5 p1 w6 w7 w8 p2 p3')
  })
})
