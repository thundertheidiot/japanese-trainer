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
/** Runs once, just before the named action: what a sync in between does. */
let before: { action: string; run: () => void } | null
let deck: string

const anki = (async (action: string, p: Record<string, unknown> = {}) => {
  const run = () => {
    switch (action) {
      case 'deckNames': return [deck]
      case 'sync':
        syncs++
        if (syncFails) throw new AnkiCallError(syncFails)
        return null
      case 'guiDeckReview': return p.name === deck
      case 'guiDeckBrowser': return null
      case 'guiCurrentCard':
        if (!queue.length) throw new AnkiCallError('Gui review is not currently active.')
        return { cardId: queue[0], deckName: deck, fields: { Word: { value: `w${queue[0]} [sound:a.mp3]`, order: 0 } }, nextReviews: ['<\u20681\u2069m'] }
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
  if (before?.action === action) {
    const { run } = before
    before = null
    run()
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
  before = null
  deck = 'K'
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

/** Another device answers the card on screen, and a sync brings that here. */
const answeredElsewhere = () => {
  shown = false
  log.push({ id: log.length + 1, card: queue.shift()!, ease: 4 })
}

it.each(['getReviewsOfCards', 'guiShowAnswer', 'guiCurrentCard'])('never grades an unseen card when a sync lands before %s', async (action) => {
  const s = await r.start()
  before = { action, run: answeredElsewhere }
  await expect(r.answer(s.session, s.turn, 1)).rejects.toThrow('not counted')
  expect(log.map((l) => l.ease)).toEqual([4])
})

it('does not count an old grade when the same card comes right back', async () => {
  queue = [1]
  const s = await r.start()
  before = { action: 'guiShowAnswer', run: () => log.push({ id: 1, card: 1, ease: 1 }) }
  await expect(r.answer(s.session, s.turn, 4)).rejects.toThrow('another device')
  expect(log).toHaveLength(1)
})

it('confirms an undo whose reply was lost, even after an idle sync', async () => {
  r = new Reviews(anki, 'K', 300)
  let s = await r.start()
  s = await r.answer(s.session, s.turn, 4)
  lose.add('guiUndo')
  await expect(r.undo(s.session, s.turn)).rejects.toThrow('lost')
  await new Promise((done) => setTimeout(done, 1500))
  expect(syncs).toBeGreaterThan(1)
  expect((await r.undo(s.session, s.turn)).card?.cardId).toBe(1)
  expect(log).toHaveLength(0)
})

it('never grades an unseen card when a sync lands just before the answer', async () => {
  const s = await r.start()
  before = { action: 'guiAnswerCard', run: answeredElsewhere }
  await expect(r.answer(s.session, s.turn, 1)).rejects.toThrow("didn't accept")
  await expect(r.answer(s.session, s.turn, 1)).rejects.toThrow('another device')
  expect(log.map((l) => l.ease)).toEqual([4])
})

it.each(['getReviewsOfCards', 'guiCurrentCard', 'getDeckStats'])('recovers when the reply to %s is lost after an answer', async (action) => {
  const s = await r.start()
  before = { action: 'guiAnswerCard', run: () => lose.add(action) }
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('lost')
  const next = await r.answer(s.session, s.turn, 3)
  expect(next).toMatchObject({ turn: 2, card: { cardId: 2 } })
  await r.undo(next.session, next.turn)
  expect(log).toHaveLength(0)
})

it.each(['guiUndo', 'guiCurrentCard', 'getDeckStats'])('undoes one answer when the reply to %s is lost', async (action) => {
  let s = await r.start()
  for (let i = 0; i < 2; i++) s = await r.answer(s.session, s.turn, 4)
  before = { action: 'guiUndo', run: () => lose.add(action) }
  await expect(r.undo(s.session, s.turn)).rejects.toThrow('lost')
  expect((await r.undo(s.session, s.turn)).card?.cardId).toBe(2)
  expect(log).toHaveLength(1)
})

it('does not take a grade for a repeated undo, or another grade for a repeated answer', async () => {
  const s = await r.start()
  const two = await r.answer(s.session, s.turn, 4)
  await expect(r.answer(s.session, s.turn, 1)).rejects.toThrow('behind')
  await r.undo(two.session, two.turn)
  await expect(r.answer(two.session, two.turn, 3)).rejects.toThrow('behind')
  expect(log).toHaveLength(0)
})

it('does not review another deck when its own was renamed by the sync', async () => {
  before = { action: 'sync', run: () => (deck = 'K-new') }
  await expect(r.start()).rejects.toThrow('no deck called')
})

it('syncs when you walk away after an unconfirmed answer', async () => {
  r = new Reviews(anki, 'K', 50)
  const s = await r.start()
  lose.add('guiAnswerCard')
  await expect(r.answer(s.session, s.turn, 3)).rejects.toThrow('lost')
  await new Promise((done) => setTimeout(done, 200))
  expect(syncs).toBe(2)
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
