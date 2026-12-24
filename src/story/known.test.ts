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
  store.sync({ resets: {}, rows: { [id]: { last: outbox.dirty[id], stat: { ...history[id] } } }, events: [] })
  expect(chooseGrammar(store.grammarStats()).introduce?.id).toBe(chooseGrammar(history).introduce?.id)
  expect(store.profile().drills.answered).toBe(0)

  // Again changes nothing: real answers are worth more.
  const before = { ...history[id] }
  markKnown(first)
  expect(history[id]).toEqual(before)
})
