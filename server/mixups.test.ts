import type { AddressInfo } from 'node:net'
import { describe, expect, it } from 'vitest'
import { createApp, type AppOptions } from './app.ts'
import { changePairs, mixupAnswers } from './mixups.ts'
import { MAX_PAIRS } from './pairs.ts'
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

describe('pairs the learner added', () => {
  const word = (id: string) => ({ id, prompt: id })
  const pair = (a: string, b: string) => ({ a: word(a), b: word(b) })
  const ids = (pairs: ReturnType<typeof changePairs>) => pairs.map((p) => `${p.a.id}${p.b.id}`)

  it('are kept once, newest first, until removed from either side', () => {
    const s = storeWith()
    changePairs(s, [{ add: pair('a', 'b') }, { add: pair('b', 'a') }, { add: pair('a', 'c') }])
    expect(ids(changePairs(s, []))).toEqual(['ac', 'ab'])
    expect(ids(changePairs(s, [{ remove: pair('b', 'a') }]))).toEqual(['ac'])
    expect(ids(changePairs(s, []))).toEqual(['ac'])
  })

  it('skips nonsense but makes the other changes, and stops at the most there can be', () => {
    const s = storeWith()
    const bad = [null, 1, {}, { add: { a: word('a') } }, { add: pair('a', 'a') }, { add: { a: word('a'), b: { id: 'b', prompt: 5 } } }, { add: pair('a', 'x'.repeat(501)) }]
    expect(ids(changePairs(s, [...bad, { add: pair('a', 'b') }]))).toEqual(['ab'])
    expect(changePairs(s, Array.from({ length: MAX_PAIRS + 5 }, (_, i) => ({ add: pair('n', String(i)) })))).toHaveLength(MAX_PAIRS)
  })

  it('are changed over HTTP by whoever is logged in only', async () => {
    const post = async (auth: AppOptions['auth'], body: unknown) => {
      const server = createApp({ store: storeWith(), staticDir: '/nonexistent', ankiUrl: 'http://127.0.0.1:1', ai: null, auth, apiToken: 'token' })
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
      try {
        const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mixups/pairs`
        const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { authorization: 'Bearer token' } })
        return { status: res.status, body: await res.json() }
      } finally {
        server.close()
      }
    }
    const changes = [{ uid: '1', add: pair('a', 'b') }]
    expect(await post(null, { changes })).toEqual({ status: 200, body: { pairs: [pair('a', 'b')] } })
    expect((await post(null, {})).status).toBe(400)
    expect((await post({ user: () => null } as never, { changes })).status).toBe(401)
  })
})
