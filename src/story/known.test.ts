// @vitest-environment happy-dom
import { flushSync, mount, unmount } from 'svelte'
import { beforeEach, expect, it, vi } from 'vitest'
import { chooseGrammar, GRAMMAR, grammarItemId, grammarSections } from '../../server/grammar'
import { Store } from '../../server/store'
import { history, recordAnswer, resetHistory } from '../lib/history.svelte'
import { outbox } from '../lib/outbox.svelte'
import GrammarList from './GrammarList.svelte'
import { isKnown, markKnown, setKnown } from './known'

// There is no server here.
vi.hoisted(() => (globalThis.fetch = () => Promise.reject(new TypeError('offline'))))

beforeEach(() => {
  resetHistory()
  Object.assign(outbox, { dirty: {}, resets: {}, known: {}, events: [] })
})

it('moves on from a point you know, on the server too, without inventing an answer', () => {
  const first = chooseGrammar({}).introduce!.id
  const id = grammarItemId(first)
  markKnown(first)
  expect(chooseGrammar(history).introduce?.id).not.toBe(first)
  expect(outbox.events).toEqual([])

  const store = new Store(':memory:')
  store.sync({ resets: {}, rows: {}, known: { ...outbox.known }, events: [] })
  expect(chooseGrammar(store.grammarStats()).introduce?.id).toBe(chooseGrammar(history).introduce?.id)
  expect(store.profile().drills.answered).toBe(0)

  // Again changes nothing: real answers are worth more.
  const before = { ...history[id] }
  markKnown(first)
  expect(history[id]).toEqual(before)
})

it('never replaces a later answer from another device, nor comes back after a reset', () => {
  const store = new Store(':memory:')
  const id = grammarItemId('wa')
  store.sync({ resets: {}, rows: {}, events: [{ uid: '1', itemId: id, at: 100, prompt: 'wa', mode: 'story', correct: false, wrong: ['x'] }] })
  expect(store.sync({ resets: {}, rows: {}, events: [], known: { [id]: 50 } }).rows[id].stat).toMatchObject({ box: 0, misses: 1, last: 100 })
  store.sync({ resets: { [id]: 300 }, rows: {}, events: [] })
  expect(store.sync({ resets: {}, rows: {}, events: [], known: { [id]: 200 } }).rows[id].stat).toBeNull()
})

it('goes straight to what you have not learned, however much you know already', () => {
  const store = new Store(':memory:')
  const now = Date.now()
  // Shaky ones that would hold up new grammar.
  for (const id of ['desu', 'wa', 'ka']) recordAnswer({ id: grammarItemId(id), prompt: id }, true, { now: now - 1000, mode: 'story' })
  expect(chooseGrammar(history).introduce).toBeNull()

  const known = GRAMMAR.slice(0, 40).map((g) => g.id)
  setKnown(Object.fromEntries(known.map((id) => [id, true])), now)
  expect(chooseGrammar(history, now)).toMatchObject({ introduce: { id: GRAMMAR[40].id }, practise: [] })

  const { rows } = store.sync({ resets: {}, rows: {}, known: { ...outbox.known }, events: [...outbox.events] })
  for (const id of known) expect(rows[grammarItemId(id)].stat).toMatchObject({ box: 4, due: history[grammarItemId(id)].due })
  expect(chooseGrammar(store.grammarStats(), now).introduce?.id).toBe(GRAMMAR[40].id)

  // The checks don't all come on one day.
  const days = known.map((id) => Math.round((history[grammarItemId(id)].due - now) / 86_400_000))
  expect(Math.min(...days)).toBe(8)
  for (const day of days) expect(days.filter((d) => d === day).length).toBeLessThanOrEqual(3)
})

it('takes a mark back, but leaves what Build knows', () => {
  const store = new Store(':memory:')
  const now = Date.now()
  recordAnswer({ id: 'grammar:o#production', prompt: 'を' }, true, { now, mode: 'build' })
  setKnown({ o: true }, now)
  store.sync({ resets: {}, rows: {}, known: { ...outbox.known }, events: [...outbox.events] })
  setKnown({ o: false }, now + 1)
  expect(outbox.known).toEqual({})
  expect(history['grammar:o']).toBeUndefined()
  expect(history['grammar:o#production']).toBeDefined()
  const { rows } = store.sync({ resets: { ...outbox.resets }, rows: {}, known: {}, events: [] })
  expect(rows['grammar:o'].stat).toBeNull()
  expect(rows['grammar:o#production'].stat).not.toBeNull()
})

it('lists every point under one heading', () => {
  expect(grammarSections().flatMap((s) => s.points)).toEqual(GRAMMAR)
  expect(grammarSections().every((s) => s.points.length)).toBe(true)
})

it('saves the ticks in the list only when asked to', () => {
  const list = mount(GrammarList, { target: document.body })
  const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  const press = (name: string) => {
    ;[...document.querySelectorAll('button')].find((b) => b.textContent === name)!.click()
    flushSync()
  }
  const [first] = grammarSections()
  try {
    flushSync()
    expect(boxes()).toHaveLength(GRAMMAR.length + grammarSections().length)
    // All of the first section, except the last one.
    boxes()[0].click()
    flushSync()
    boxes()[first.points.length].click()
    flushSync()
    expect(isKnown('desu')).toBe(false)
    press('Save')
    expect(first.points.map((g) => isKnown(g.id))).toEqual(first.points.map((_, i) => i < first.points.length - 1))
    expect(document.body.textContent).not.toContain('Save')

    boxes()[1].click()
    flushSync()
    press('Cancel')
    expect(isKnown('desu')).toBe(true)
    expect(boxes()[1].checked).toBe(true)
  } finally {
    void unmount(list)
  }
})
