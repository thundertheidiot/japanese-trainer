import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { createApp, type AppOptions } from './app.ts'
import { mixupAnswers } from './mixups.ts'
import { Store } from './store.ts'
import type { StudyEvent } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = 1000 * DAY
const event = (uid: string, over: Partial<StudyEvent> = {}): StudyEvent => ({
  uid, at: NOW, itemId: 'katakana:シ', prompt: 'シ', mode: 'single', correct: false, wrong: ['tsu'], ...over,
})
const storeWith = (...events: StudyEvent[]) => {
  const s = new Store(':memory:')
  s.sync({ resets: {}, rows: {}, events })
  return s
}

it('returns wrong answers and all duel answers of the last 180 days, oldest first', () => {
  const s = storeWith(
    event('new', { mode: 'match', meaning: 'x' }),
    event('right', { correct: true, wrong: [] }),
    event('skipped', { wrong: [] }),
    event('duel', { at: NOW - DAY, mode: 'duel', correct: true, wrong: [], against: 'katakana:ツ' }),
    event('old', { at: NOW - 181 * DAY }),
  )
  const found = mixupAnswers(s, NOW)
  expect(found.map((e) => e.uid)).toEqual(['duel', 'new'])
  expect(found[0]).toMatchObject({ itemId: 'katakana:シ', correct: true, wrong: [], against: 'katakana:ツ' })
  expect(found[1]).toMatchObject({ mode: 'match', meaning: 'x', correct: false, wrong: ['tsu'] })
})

it('is served to whoever is logged in only', async () => {
  const get = async (auth: AppOptions['auth']) => {
    const server = createApp({ store: storeWith(event('1', { at: Date.now() })), staticDir: '/nonexistent', ankiUrl: 'http://127.0.0.1:1', ai: null, auth, apiToken: 'token' })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mixups`, { headers: { authorization: 'Bearer token' } })
      return { status: res.status, body: await res.json() }
    } finally {
      server.close()
    }
  }
  expect(await get(null)).toMatchObject({ status: 200, body: { answers: [{ uid: '1' }] } })
  expect((await get({ user: () => null } as never)).status).toBe(401)
})
