import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Accounts, type Account } from './accounts.ts'
import type { AnkiCall } from './anki.ts'
import { createApp } from './app.ts'
import { Learner } from './learners.ts'
import { studyDay } from './schedule.ts'
import { Store } from './store.ts'
import type { StoryEpisode, StudyEvent } from './types.ts'

/** Whatever a route does, it's for whoever asks: nobody sees or changes what is somebody else's. */

const word = (id: string) => ({ id, prompt: id })
const today = studyDay(Date.now())
const episode = (title: string) => ({ day: today, number: 1, title, cast: [{ name: title, about: '' }], lines: [], summary: title }) as unknown as StoryEpisode
const answer = (id: string): StudyEvent => ({ uid: id, at: Date.now(), itemId: id, prompt: id, mode: 'single', correct: false, wrong: ['x'] })
const sentence = { sentence: { ja: 'これ。', en: 'This.', wordIds: [] }, words: [], direction: 'ja-en', answer: 'x', verdict: 'wrong' }

let accounts: Accounts
let who: Account
let open: Map<string, Learner>
let server: Server
let base: string

beforeEach(async () => {
  accounts = new Accounts(':memory:')
  who = accounts.owner()
  open = new Map()
  const cards = (id: string): AnkiCall => (async (action: string) => (action === 'decks' ? [{ id: 1, name: `deck of ${id}`, cards: 1, recent: 0, newPerDay: 1 }] : [])) as AnkiCall
  const of = ({ id }: Account) => open.get(id) ?? open.set(id, new Learner(new Store(':memory:'), { call: cards(id), file: async () => null })).get(id)!
  const voice = { voices: async () => [{ name: 'x', styles: [1, 2].map((id) => ({ id, name: `${id}` })) }], prepare: async () => {} } as never
  server = createApp({ accounts, learners: { of }, staticDir: '/nonexistent', ai: null, voice, auth: { account: () => who } as never })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(() => void server.close())

const SEEN = ['members', 'cards', 'mixups', 'ai/failed-sentences', 'progress', 'anki/stuck', 'voice', 'story', `story/episode?day=${today}`]
/** What somebody gets to see, by route. */
async function seen(by: Account): Promise<Record<string, string>> {
  who = by
  return Object.fromEntries(await Promise.all(SEEN.map(async (path) => [path, await (await fetch(`${base}/api/${path}`)).text()])))
}

/** One of everything that can be changed without the AI. */
async function fill(by: Account, name: string, style: number, goal: number): Promise<void> {
  who = by
  const post = async (path: string, body: unknown) => expect((await fetch(`${base}/api/${path}`, { method: 'POST', body: JSON.stringify(body) })).status, path).toBe(200)
  await post('sync', { rows: {}, events: [answer(name)] })
  await post('mixups/pairs', { changes: [{ add: { a: word(name), b: word('b') } }] })
  await post('sentences/answer', { ...sentence, answer: name })
  await post('progress/goal', { goal })
  await post('today', { day: today, done: [name] })
  await post('voice/settings', { main: style })
  await post('story/steer', { text: `wish of ${name}`, keep: true })
  await post('cards/deck', { deck: `deck of ${by.id}` })
  await post('notes', { author: name, text: name })
}

it('shows and changes only what belongs to whoever asks', async () => {
  const owner = accounts.owner()
  const friend = accounts.login({ issuer: 'i', subject: 's', name: 'Friend' })
  const empty = await seen(friend)
  await fill(owner, 'mine', 2, 400)
  open.get(owner.id)!.store.addEpisode(episode('mine'))
  // One time for all: read anew for each, two can come out as the same id.
  const now = Date.now()
  open.get(owner.id)!.store.addAnkiLog([1, 2, 3, 4, 5].map((n) => ({ id: now - n, card: 7, ease: 1 })))
  const mine = await seen(owner)
  // All of them say something, so that this would notice.
  for (const path of SEEN) expect(mine[path], path).not.toBe(empty[path])
  expect(await seen(friend)).toEqual(empty)

  await fill(friend, 'theirs', 1, 100)
  open.get(friend.id)!.store.addEpisode(episode('theirs'))
  expect(await seen(owner)).toEqual(mine)
  expect(JSON.stringify(await seen(friend))).not.toContain('mine')
  for (const [account, name] of [[owner, 'mine'], [friend, 'theirs']] as const) {
    who = account
    expect(await (await fetch(`${base}/api/mixups/pairs`, { method: 'POST', body: '{"changes":[]}' })).json()).toEqual({ pairs: [{ a: word(name), b: word('b') }] })
    expect(await (await fetch(`${base}/api/today`, { method: 'POST', body: JSON.stringify({ day: today, done: [] }) })).json()).toEqual({ day: today, done: [name] })
    expect(open.get(account.id)!.store.profile().notes).toMatchObject([{ text: name }])
  }
  // Both have an answer with this number; the friend says hers was right.
  expect((await fetch(`${base}/api/sentences/right`, { method: 'POST', body: '{"id":1}' })).status).toBe(200)
  expect([owner, friend].map((a) => open.get(a.id)!.store.failedSentences(5).length)).toEqual([1, 0])
})

it('never writes over an episode, except all of the new versions at once', () => {
  const store = new Store(':memory:')
  store.addEpisode(episode('first'))
  store.addEpisode(episode('second'))
  expect(store.episode(today)!.title).toBe('first')
  const broken = { ...episode('x'), day: {} as string }
  expect(() => store.replaceEpisodes([episode('third'), broken])).toThrow()
  expect(store.episode(today)!.title).toBe('first')
})
