import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { createApp, type AppOptions } from './app.ts'
import { studyDay } from './schedule.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import { addDone } from './today.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date(2026, 5, 15, 12).getTime()
const [yesterday, today, tomorrow] = [-DAY, 0, DAY].map((d) => studyDay(NOW + d))

it('puts together what devices did on one day, and starts over the next', () => {
  const s = new Store(':memory:')
  expect(addDone(s, { day: today, done: ['review'] }, NOW).done).toEqual(['review'])
  expect(addDone(s, { day: today, done: ['drill', 'review'] }, NOW).done).toEqual(['review', 'drill'])
  expect(addDone(s, { day: today, done: [] }, NOW).done).toEqual(['review', 'drill'])
  expect(addDone(s, { day: tomorrow, done: ['listen'] }, NOW).done).toEqual(['listen'])
  // Late, from a phone that was offline.
  expect(addDone(s, { day: today, done: ['story'] }, NOW + DAY).done).toEqual(['story'])
  expect(addDone(s, { day: tomorrow, done: [] }, NOW + DAY).done).toEqual(['listen'])
})

it('is not put off by a device with the wrong date', () => {
  const s = new Store(':memory:')
  addDone(s, { day: '2031-01-01', done: ['review'] }, NOW)
  addDone(s, { day: yesterday, done: ['drill'] }, NOW)
  expect(addDone(s, { day: today, done: ['listen'] }, NOW).done).toEqual(['listen'])
  expect(addDone(s, { day: today, done: [] }, NOW).done).toEqual(['listen'])
})

it('is kept over HTTP for whoever is logged in only', async () => {
  const store = new Store(':memory:')
  const post = async (auth: AppOptions['auth'], body: unknown) => {
    const server = createApp({ ...ownerWith(store), staticDir: '/nonexistent', ai: null, auth, apiToken: 'token' })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/today`, { method: 'POST', body: JSON.stringify(body), headers: { authorization: 'Bearer token' } })
      return { status: res.status, body: await res.json() }
    } finally {
      server.close()
    }
  }
  const day = studyDay()
  expect(await post(null, { day, done: ['review'] })).toEqual({ status: 200, body: { day, done: ['review'] } })
  expect(await post(null, { day, done: [] })).toEqual({ status: 200, body: { day, done: ['review'] } })
  for (const bad of [{}, { day: 'x', done: [] }, { day, done: 'review' }, { day, done: [5] }, { day, done: ['<b>'] }, { day, done: Array(50).fill('a') }]) expect((await post(null, bad)).status).toBe(400)
  expect((await post({ account: () => null } as never, { day, done: [] })).status).toBe(401)
})
