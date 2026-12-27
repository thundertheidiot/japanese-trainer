// @vitest-environment happy-dom
import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { StoryEpisode, StoryLine, StoryPiece } from '../../server/types'
import { history, recordAnswer, resetHistory } from '../lib/history.svelte'
import { lookups, waitingIds } from '../lib/lookups.svelte'
import { outbox } from '../lib/outbox.svelte'
import { settings } from '../lib/settings.svelte'
import Episode from './Episode.svelte'
import { wordsIn } from './lookups'
import { dictionary } from './words'

// There is no server here.
vi.hoisted(() => {
  globalThis.fetch = () => Promise.reject(new TypeError('offline'))
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never
})

const DAY = '2026-12-01'
/** Text, kind, part of speech, cards. */
type Bit = [text: string, kind: StoryPiece['kind'], pos: string, cards?: string[]]
const line = (...bits: Bit[]): StoryLine => ({
  speaker: '', ja: '', en: 'English', grammar: [], newWords: 0,
  pieces: bits.map(([text, kind, , cards = []], i) => ({ segments: [{ text }], kind, base: text, reading: text, cards, from: i, to: i + 1 })),
  tokens: bits.map(([text, , pos]) => ({ text, base: text, pos, detail: '', form: '', reading: text })) as never,
})
const episode: StoryEpisode = {
  day: DAY, number: 1, title: 'T', summary: '', cast: [], grammar: { introduced: null, missing: null, practised: [] },
  words: [{ id: 'anki:1', text: '犬', reading: 'いぬ', meaning: 'dog' }, { id: 'anki:2', text: '猫', reading: 'ねこ', meaning: 'cat' }],
  lines: [
    line(['アン', 'name', '名詞'], ['は', 'grammar', '助詞'], ['犬', 'known', '名詞', ['anki:1']], ['と', 'grammar', '助詞'], ['猫', 'known', '名詞', ['anki:2']], ['。', 'grammar', '記号']),
    line(['犬', 'known', '名詞', ['anki:1']], ['が', 'grammar', '助詞'], ['一致', 'new', '名詞'], ['ぬぬぬ', 'new', '名詞'], ['。', 'grammar', '記号']),
  ],
}

let page: object | undefined
let finished: number
const text = () => document.body.textContent!.replace(/\s+/g, ' ')
const settle = async () => {
  await vi.advanceTimersByTimeAsync(0)
  flushSync()
}
const press = async (name: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent!.trim().startsWith(name))
  if (!b) throw new Error(`No ${name} in ${text()}`)
  b.click()
  await settle()
}
const tap = async (word: string, nth = 0) => {
  ;[...document.querySelectorAll<HTMLElement>('[role=group] [role=button]')].filter((b) => b.textContent === word)[nth].click()
  await settle()
}
const reveal = async (word: string, nth = 0) => {
  await tap(word, nth)
  await vi.advanceTimersByTimeAsync(3000)
  flushSync()
  await press('Show meaning')
}

beforeEach(async () => {
  resetHistory()
  Object.assign(outbox, { dirty: {}, resets: {}, known: {}, lookups: {}, events: [], rounds: [] })
  settings.trackProgress = true
  settings.story.view = 'page'
  await dictionary()
  vi.useFakeTimers()
  finished = 0
})
const open = () => {
  page = mount(Episode, { target: document.body, props: { episode, fresh: false, onfinish: () => finished++, children: createRawSnippet(() => ({ render: () => '<i></i>' })) } })
  flushSync()
}
afterEach(() => {
  if (page) void unmount(page)
  page = undefined
  document.body.replaceChildren()
  vi.useRealTimers()
})

it.each(['page', 'lines'] as const)('notes the words whose meaning was shown, once each, and drills them after the episode: %s', async (view) => {
  settings.story.view = view
  open()
  await tap('猫')
  await vi.advanceTimersByTimeAsync(3000)
  flushSync()
  expect(lookups.list).toEqual([])
  await reveal('犬')
  await press('Hide meaning')
  await press('Show meaning')
  await reveal('犬', 1)
  await reveal('アン')
  await reveal('が')
  await reveal('一致')
  await reveal('ぬぬぬ')
  expect(lookups.list.map((l) => l.id)).toEqual(['anki:1', 'vocab:一致|いっち', 'word:ぬぬぬ|ぬぬぬ'])
  expect(waitingIds(history)).toEqual([])

  await press('Finish')
  expect(finished).toBe(1)
  expect(text()).toContain('Words you looked up')
  expect(text()).toContain('犬 いぬ · dog')
  expect(text()).toMatch(/Not added, as they can't be drilled: ぬぬぬ/)
  expect(waitingIds(history)).toEqual(['anki:1', 'vocab:一致|いっち'])
  // No answers were given.
  expect([Object.keys(history), outbox.events, outbox.rounds]).toEqual([[], [], []])

  for (const id of ['anki:1', 'vocab:一致|いっち']) recordAnswer({ id: `${id}#meaning`, prompt: '' }, true, { now: Date.now() + 1, mode: 'meaning' })
  flushSync()
  expect(waitingIds(history)).toEqual([])
  expect(text()).not.toContain('Added to your trouble words')
})

it('does not count a translation or a breakdown', async () => {
  settings.story.view = 'lines'
  open()
  const shows = () => [...document.querySelectorAll('button')].filter((b) => /^Show (translation|breakdown)/.test(b.textContent!.trim()))
  for (const b of [...document.querySelectorAll('button')].filter((x) => /English|piece|apart|down/i.test(x.textContent!))) b.click()
  flushSync()
  expect(shows().length).toBeGreaterThan(0)
  await vi.advanceTimersByTimeAsync(3000)
  flushSync()
  for (const b of shows()) b.click()
  await settle()
  expect(text()).toContain('Hide')
  expect(lookups.list).toEqual([])
})

it('notes nothing while progress is not tracked', async () => {
  settings.trackProgress = false
  open()
  await reveal('犬')
  await press('Finish')
  expect(lookups.list).toEqual([])
  expect(outbox.lookups).toEqual({})
  expect(text()).not.toContain('Words you looked up')
})

it('counts two cards for one word as one, and the parts of a compound as several', () => {
  const words = [
    { id: 'anki:1', text: '聞く', reading: 'きく', meaning: 'to ask' }, { id: 'anki:2', text: '聞く', reading: 'きく', meaning: 'to hear' },
    { id: 'anki:3', text: '日本', reading: 'にほん', meaning: 'Japan' },
  ]
  const [piece] = line(['x', 'known', '名詞', ['anki:1', 'anki:2', 'anki:3']]).pieces
  expect(wordsIn({ pieces: [piece], from: 0, to: 1, mark: false }, words).map((w) => w.id)).toEqual(['anki:1', 'anki:3'])
})
