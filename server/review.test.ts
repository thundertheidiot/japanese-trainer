import { beforeEach, expect, it } from 'vitest'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { CardConflict } from './cards.ts'
import { mediaIn, Reviews } from './review.ts'

/** Cards in a queue, answered from the front; `log` is every review recorded. */
let queue: number[]
let log: { id: number; card: number; grade: number }[]
let logged: number
/** The next reply gets lost after it took effect. */
let lose: boolean

const last = (card: number) => log.findLast((r) => r.card === card)?.id ?? 0
const show = () => ({
  card: queue.length ? { cardId: queue[0], log: last(queue[0]), fields: [{ name: 'Word', value: `w${queue[0]} [sound:a.mp3]` }], intervals: ['<1m'] } : null,
  counts: { new: queue.length, learning: 0, review: 0 },
})
const cards = (async (action: string, p: Record<string, unknown>) => {
  const run = () => {
    if (p.deck !== 'K') throw new AnkiCallError('There is no deck called that.')
    if (action === 'queue') return show()
    if (action === 'newLeft') return 0
    if (action === 'answer') {
      if (queue[0] !== p.cardId || last(queue[0]) !== p.log) throw new CardConflict('Another card has come first since, so your answer was not counted.')
      log.push({ id: ++logged, card: queue.shift()!, grade: p.grade as number })
      return { ...show(), answered: logged }
    }
    if (log.at(-1)?.id !== p.log) throw new CardConflict("This answer can't be undone any more.")
    queue.unshift(log.pop()!.card)
    return show()
  }
  const result = run()
  if (!lose) return result
  lose = false
  throw new AnkiCallError('lost')
}) as AnkiCall

let r: Reviews
beforeEach(() => {
  queue = [1, 2, 3]
  log = []
  logged = 0
  lose = false
  r = new Reviews(cards)
})

it('goes through the deck', async () => {
  let s = await r.start('K')
  expect(s).toMatchObject({ turn: 1, canUndo: false, card: { cardId: 1, fields: [{ name: 'Word', value: 'w1 [sound:a.mp3]' }], intervals: ['<1m'] } })
  for (const grade of [3, 1, 4]) s = await r.answer(s.session, s.turn, grade)
  expect(s.card).toBeNull()
  expect(log.map((l) => l.grade)).toEqual([3, 1, 4])
  await r.finish(s.session)
  await expect(r.undo(s.session, s.turn)).rejects.toThrow('has ended')
})

it('counts an answer once, however often it is sent', async () => {
  const s = await r.start('K')
  const [a, b] = await Promise.all([r.answer(s.session, s.turn, 3), r.answer(s.session, s.turn, 3)])
  expect(a).toEqual(b)
  expect(log).toHaveLength(1)
})

it('ends the session when it is not certain what was saved, and starts again where the cards are', async () => {
  const s = await r.start('K')
  lose = true
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('not certain')
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('has ended')
  expect(log).toHaveLength(1)
  expect((await r.start('K')).card?.cardId).toBe(2)
})

it('never grades a card that was not on screen', async () => {
  const s = await r.start('K')
  queue.shift()
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('not counted')
  expect(log).toHaveLength(0)
})

it('does not take a grade for a repeated undo, or another grade for a repeated answer', async () => {
  const s = await r.start('K')
  const two = await r.answer(s.session, s.turn, 4)
  await expect(r.answer(s.session, s.turn, 1)).rejects.toThrow('behind')
  await r.undo(two.session, two.turn)
  await expect(r.answer(two.session, two.turn, 3)).rejects.toThrow('behind')
  expect(log).toHaveLength(0)
})

it('hands over to the device that starts last', async () => {
  const phone = await r.start('K')
  const laptop = await r.start('K')
  await expect(r.answer(phone.session, phone.turn, 3)).rejects.toThrow('somewhere else')
  await r.answer(laptop.session, laptop.turn, 3)
  expect(log).toHaveLength(1)
})

it('takes back answers, one after the other', async () => {
  let s = await r.start('K')
  for (const grade of [1, 3]) s = await r.answer(s.session, s.turn, grade)
  s = await r.undo(s.session, s.turn)
  expect(s).toMatchObject({ card: { cardId: 2 }, canUndo: true })
  s = await r.undo(s.session, s.turn)
  expect(s).toMatchObject({ card: { cardId: 1 }, canUndo: false })
  expect(log).toHaveLength(0)
  await expect(r.undo(s.session, s.turn)).rejects.toThrow('nothing to undo')
})

it('serves only files of the card on screen', async () => {
  expect(r.uses('a.mp3')).toBe(false)
  await r.start('K')
  expect([r.uses('a.mp3'), r.uses('secret.mp3')]).toEqual([true, false])
  expect(mediaIn(`<img src="a b.webp"><img class=x src='c.png'>[sound:d.mp3]`)).toEqual(['d.mp3', 'a b.webp', 'c.png'])
})
