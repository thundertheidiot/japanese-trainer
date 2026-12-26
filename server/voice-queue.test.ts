import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Abandoned, VoiceQueue, type Urgency } from './voice-queue.ts'

const QUIET = 2000
const TAKES = 1000
let queue: VoiceQueue<string>
let made: string[]

beforeEach(() => {
  vi.useFakeTimers()
  queue = new VoiceQueue(QUIET)
  made = []
})
afterEach(() => vi.useRealTimers())

const ask = (key: string, who = 'me', urgency: Urgency = 'now') =>
  queue.ask(key, who, urgency, async () => {
    made.push(key)
    await new Promise((r) => setTimeout(r, TAKES))
    return key
  })
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

it('makes one at a time, and what somebody waits for before what is only probably next', async () => {
  ask('first')
  ask('ahead 1', 'me', 'soon')
  ask('ahead 2', 'me', 'soon')
  ask('tapped')
  expect(made).toEqual(['first'])
  await pass(4 * TAKES)
  expect(made).toEqual(['first', 'tapped', 'ahead 1', 'ahead 2'])
})

it('lets people take turns', async () => {
  for (let i = 1; i <= 4; i++) ask(`a${i}`, 'a')
  ask('b1', 'b')
  ask('c1', 'c')
  ask('b2', 'b')
  await pass(7 * TAKES)
  expect(made).toEqual(['a1', 'b1', 'c1', 'a2', 'b2', 'a3', 'a4'])
})

it('brings forward what was asked for in advance, for whoever asked', async () => {
  ask('first')
  for (const i of [1, 2, 3]) ask(`ahead ${i}`, 'me', 'soon')
  queue.hurry('ahead 3', 'somebody else')
  queue.hurry('ahead 2', 'me')
  queue.hurry('unknown', 'me')
  await pass(4 * TAKES)
  expect(made).toEqual(['first', 'ahead 2', 'ahead 1', 'ahead 3'])
})

it('makes things for later only once it has been quiet, and stops for whoever comes', async () => {
  for (const i of [1, 2, 3]) ask(`later ${i}`, 'me', 'later')
  // Nothing was asked for yet, so it can start.
  expect(made).toEqual(['later 1'])
  ask('tapped', 'you')
  await pass(2 * TAKES)
  expect(made).toEqual(['later 1', 'tapped'])
  await pass(QUIET - 1)
  expect(made).toHaveLength(2)
  await pass(1)
  expect(made).toEqual(['later 1', 'tapped', 'later 2'])
  await pass(TAKES)
  expect(made).toHaveLength(4)
})

it('makes the same thing once, as soon as the one in a hurry needs it', async () => {
  ask('first')
  ask('other')
  const a = ask('same', 'a', 'later')
  const b = ask('same', 'b', 'now')
  await pass(5 * TAKES + QUIET)
  expect(made).toEqual(['first', 'same', 'other'])
  expect(await Promise.all([a.done, b.done])).toEqual(['same', 'same'])
})

it('leaves out what nobody needs any more, but not what somebody else still does', async () => {
  ask('first')
  const gone = ask('gone')
  const [mine] = [ask('shared', 'a'), ask('shared', 'b')]
  gone.leave()
  mine.leave()
  await expect(gone.done).rejects.toThrow(Abandoned)
  await pass(3 * TAKES)
  expect(made).toEqual(['first', 'shared'])
})

it('drops what was for later, and nothing else', async () => {
  ask('first')
  ask('later', 'me', 'later')
  ask('soon', 'me', 'soon')
  expect([queue.waiting('me'), queue.waiting('me', 'later')]).toEqual([2, 1])
  queue.dropLater()
  await pass(9 * TAKES)
  expect(made).toEqual(['first', 'soon'])
})

it('goes on after a failure', async () => {
  const bad = queue.ask('bad', 'me', 'now', () => Promise.reject(new Error('broken')))
  const good = ask('good')
  await expect(bad.done).rejects.toThrow('broken')
  await pass(TAKES)
  expect(await good.done).toBe('good')
})
