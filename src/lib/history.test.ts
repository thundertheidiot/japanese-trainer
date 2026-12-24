import { beforeEach, describe, expect, it } from 'vitest'
import type { VocabEntry } from '../data/vocab/types'
import { pickSmart } from '../sources/vocab/filter'
import { outbox } from './outbox.svelte'
import { ResultTracker } from './quiz/tracker.svelte'
import { history, recordRun, resetHistory, statusOf } from './history.svelte'
import type { QuizItem } from './quiz/types'

const DAY = 24 * 60 * 60 * 1000
const item = (id: string) => ({ id, prompt: id, answers: [id], script: 'hiragana' }) as QuizItem
const run = (id: string, firstTry: boolean, now: number) =>
  recordRun({ items: [{ item: item(id), attempts: ['x'], wrong: [], firstTry }] }, now)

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
    recordRun({ items: [{ item: item('a'), attempts: [], wrong: [], firstTry: false }] })
    expect(history.a).toBeUndefined()
  })
})

describe('skills', () => {
  it('have schedules of their own', () => {
    const items = [{ item: item('a'), attempts: ['x'], wrong: ['x'], firstTry: false }]
    recordRun({ items }, 5, 'meaning', 'meaning')
    expect(history['a#meaning']).toMatchObject({ misses: 1 })
    expect(history.a).toBeUndefined()
    expect(outbox.events.at(-1)).toMatchObject({ itemId: 'a#meaning', prompt: 'a', mode: 'meaning', wrong: ['x'] })
    run('a', true, 5)
    expect(history['a#meaning'].seen).toBe(1)
  })

  it('decide which words are due', () => {
    const pool = ['a', 'b'].map((id) => ({ id, kind: 'word', jlpt: 5 }) as VocabEntry)
    recordRun({ items: [{ item: item('b'), attempts: ['x'], wrong: ['x'], firstTry: false }] }, 0, 'meaning', 'meaning')
    expect(pickSmart(pool, 1, 1000, 'meaning')[0].id).toBe('b')
    expect(pickSmart(pool, 1, 1000)[0].id).toBe('a')
  })
})

describe('ResultTracker', () => {
  it('takes a miss back without a trace', () => {
    const a = item('a')
    const t = new ResultTracker([a])
    t.record(a, 'fair answer', false)
    t.takeBack(a)
    expect([t.misses, t.firstTryCorrect]).toEqual([0, 1])
    expect(t.result().items[0]).toMatchObject({ attempts: ['fair answer'], wrong: [], firstTry: true })
  })

  it('keeps an earlier miss when a later one is taken back', () => {
    const a = item('a')
    const t = new ResultTracker([a])
    t.record(a, '', false)
    t.record(a, 'fair', false)
    t.takeBack(a)
    expect(t.misses).toBe(1)
    expect(t.result().items[0]).toMatchObject({ wrong: [], firstTry: false })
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

it('forgets an item in every skill, also those only another device knows of', () => {
  run('vocab:犬|いぬ', true, 5)
  resetHistory(['vocab:犬|いぬ', 'vocab:never|seen'])
  expect(Object.keys(outbox.resets)).toEqual(expect.arrayContaining(['vocab:犬|いぬ', 'vocab:犬|いぬ#meaning', 'vocab:犬|いぬ#listening']))
  expect(Object.keys(outbox.resets).some((id) => id.includes('never'))).toBe(false)
})
