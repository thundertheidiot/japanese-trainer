import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { createApp, type AppOptions } from './app.ts'
import { stuckCards } from './learner.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 5, 15, 12).getTime()
/** Grades by day, today last: '1 13 .' is failed, then failed and got right, then not seen. */
const storeWith = (cards: Record<number, string>) => {
  const s = new Store(':memory:')
  for (const [card, days] of Object.entries(cards))
    s.addAnkiLog(days.split(' ').flatMap((grades, i, all) => (grades === '.' ? [] : [...grades].map((ease, j) => ({ id: NOW - (all.length - 1 - i) * DAY + Number(card) * 1000 + j, card: Number(card), ease: Number(ease) })))))
  return s
}
const stuck = (cards: Record<number, string>) => stuckCards(storeWith(cards), NOW)

it('finds cards failed on several days, or many times, but not ones failed a little', () => {
  expect(stuck({ 1: '13 13 13', 2: '1111113', 3: '1113 3', 4: '13 13' }).sort()).toEqual([1, 2])
})

it('lets go of a card after three days without a miss', () => {
  expect(stuck({ 1: '13 13 13 3 3' })).toEqual([1])
  expect(stuck({ 1: '13 13 13 3 3 4' })).toEqual([])
  // Several right answers on one day are one good day, and the day of a miss is none.
  expect(stuck({ 1: '13 13 1333 3333' })).toEqual([1])
  expect(stuck({ 1: '13 13 13 3 3 3 1' })).toEqual([1])
})

it('puts the least recovered first, then the most failed, and forgets what was long ago', () => {
  expect(stuck({ 1: '13 13 13 3', 2: '. 13 13 13', 3: '. 113 113 113' })).toEqual([3, 2, 1])
  expect(stuckCards(storeWith({ 1: '11111' }), NOW + 31 * DAY)).toEqual([])
})

it('is served to whoever is logged in only, also while Anki is away', async () => {
  const s = new Store(':memory:')
  s.addAnkiLog([1, 2, 3, 4, 5].map((n) => ({ id: Date.now() - n, card: 7, ease: 1 })))
  const get = async (auth: AppOptions['auth']) => {
    const server = createApp({ ...ownerWith(s), staticDir: '/nonexistent', ai: null, auth, apiToken: 'token' })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/anki/stuck`, { headers: { authorization: 'Bearer token' } })
      return { status: res.status, body: await res.json() }
    } finally {
      server.close()
    }
  }
  expect(await get(null)).toEqual({ status: 200, body: { cards: [7] } })
  expect((await get({ account: () => null } as never)).status).toBe(401)
})
