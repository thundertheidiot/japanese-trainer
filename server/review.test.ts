import { beforeEach, expect, it } from 'vitest'
import { AnkiCallError, type AnkiCall } from './anki.ts'
import { mediaIn, Reviews } from './review.ts'

/** Anki with a queue of cards; `log` is every review recorded. */
let queue: number[]
let log: { id: number; card: number; ease: number }[]
let shown: boolean
let syncFails: string | null
let syncs: number
/** Actions whose reply gets lost after they took effect. */
let lose: Set<string>

const anki = (async (action: string, p: Record<string, unknown> = {}) => {
  const run = () => {
    switch (action) {
      case 'deckNames': return ['K']
      case 'sync':
        syncs++
        if (syncFails) throw new AnkiCallError(syncFails)
        return null
      case 'guiDeckReview': return true
      case 'guiDeckBrowser': return null
      case 'guiCurrentCard':
        if (!queue.length) throw new AnkiCallError('Gui review is not currently active.')
        return { cardId: queue[0], fields: { Word: { value: `w${queue[0]} [sound:a.mp3]`, order: 0 } }, nextReviews: ['<\u20681\u2069m'] }
      case 'guiShowAnswer': return (shown = true)
      case 'guiAnswerCard':
        if (!shown) return false
        shown = false
        log.push({ id: log.length + 1, card: queue.shift()!, ease: p.ease as number })
        return true
      case 'guiUndo': queue.unshift(log.pop()!.card); return true
      case 'getReviewsOfCards': return { [(p.cards as number[])[0]]: log.filter((r) => r.card === (p.cards as number[])[0]) }
      case 'getDeckStats': return { 1: { new_count: queue.length, learn_count: 0, review_count: 0 } }
    }
    throw new Error(action)
  }
  const result = run()
  if (lose.delete(action)) throw new AnkiCallError('lost')
  return result
}) as AnkiCall

let r: Reviews
beforeEach(() => {
  queue = [1, 2, 3]
  log = []
  shown = false
  syncFails = null
  syncs = 0
  lose = new Set()
  r = new Reviews(anki, 'K')
  return () => r.close()
})

it('goes through the deck, then syncs', async () => {
  let s = await r.start()
  expect(s.card).toEqual({ cardId: 1, fields: [{ name: 'Word', value: 'w1 [sound:a.mp3]' }], intervals: ['<1m'] })
  for (const grade of [3, 1, 4]) s = await r.answer(s.session, s.turn, grade)
  expect(s.card).toBeNull()
  expect(log.map((l) => l.ease)).toEqual([3, 1, 4])
  await r.finish(s.session)
  expect(syncs).toBe(2)
})

it('counts an answer once, however often it is sent', async () => {
  const s = await r.start()
  const [a, b] = await Promise.all([r.answer(s.session, s.turn, 3), r.answer(s.session, s.turn, 3)])
  expect(a).toEqual(b)
  expect(log).toHaveLength(1)
})

it("does not repeat an answer that Anki saved but didn't confirm", async () => {
  const s = await r.start()
  lose.add('guiAnswerCard')
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('lost')
  expect((await r.answer(s.session, s.turn, 3)).card?.cardId).toBe(2)
  expect(log).toHaveLength(1)
})

it('refuses an answer when Anki shows another card', async () => {
  const s = await r.start()
  queue.shift()
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('not counted')
  expect(log).toHaveLength(0)
})

it('hands over to the device that starts last', async () => {
  const phone = await r.start()
  const laptop = await r.start()
  await expect(r.answer(phone.session, phone.turn, 3)).rejects.toThrow('somewhere else')
  await r.answer(laptop.session, laptop.turn, 3)
  expect(log).toHaveLength(1)
})

it('takes back the last answer', async () => {
  const s = await r.start()
  const next = await r.answer(s.session, s.turn, 1)
  expect(next.canUndo).toBe(true)
  const back = await r.undo(next.session, next.turn)
  expect(back).toMatchObject({ card: { cardId: 1 }, canUndo: false })
  expect(log).toHaveLength(0)
  await expect(r.undo(back.session, back.turn)).rejects.toThrow('nothing to undo')
})

it('does not start when Anki needs someone to choose a copy', async () => {
  syncFails = 'Sync status 2 not one of [0, 1]'
  await expect(r.start()).rejects.toThrow('Nothing is lost yet')
})

it('serves only files of the card on screen', async () => {
  await r.start()
  expect(await r.media('secret.mp3')).toBeNull()
  expect(mediaIn(`<img src="a b.webp"><img class=x src='c.png'>[sound:d.mp3]`)).toEqual(['d.mp3', 'a b.webp', 'c.png'])
})
