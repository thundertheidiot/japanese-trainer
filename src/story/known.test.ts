import { expect, it } from 'vitest'
import { chooseGrammar, grammarItemId } from '../../server/grammar'
import { Store } from '../../server/store'
import { history } from '../lib/history.svelte'
import { outbox } from '../lib/outbox.svelte'
import { markKnown } from './known'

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

it('never replaces a real answer from another device, nor comes back after a reset', () => {
  const store = new Store(':memory:')
  const id = grammarItemId('wa')
  store.sync({ resets: {}, rows: {}, events: [{ uid: '1', itemId: id, at: 100, prompt: 'wa', mode: 'story', correct: false, wrong: ['x'] }] })
  expect(store.sync({ resets: {}, rows: {}, events: [], known: { [id]: 200 } }).rows[id].stat).toMatchObject({ box: 0, misses: 1, last: 100 })
  store.sync({ resets: { [id]: 300 }, rows: {}, events: [] })
  expect(store.sync({ resets: {}, rows: {}, events: [], known: { [id]: 200 } }).rows[id].stat).toBeNull()
})
