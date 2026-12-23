import { beforeEach, expect, it } from 'vitest'
import { history, recordAnswer, resetHistory } from './history.svelte'
import { outbox } from './outbox.svelte'
import { mergeRows } from './server.svelte'

const stat = (last: number, box = 1) => ({ box, due: last, seen: 1, misses: 0, last })

beforeEach(() => {
  resetHistory()
  outbox.dirty = {}
  outbox.events = []
  outbox.resets = {}
  outbox.rounds = []
})

it('queues every answer for the server, with what was typed wrong', () => {
  recordAnswer({ id: 'katakana:シ', prompt: 'シ' }, false, { now: 5, mode: 'grid', wrong: ['tsu'] })
  expect(outbox.dirty).toEqual({ 'katakana:シ': 5 })
  expect(outbox.events).toMatchObject([{ itemId: 'katakana:シ', at: 5, mode: 'grid', correct: false, wrong: ['tsu'] }])
})

it('takes newer rows and resets from the server, and keeps newer local answers', () => {
  Object.assign(history, { older: stat(1), newer: stat(9), reset: stat(1) })
  mergeRows(history, { older: { last: 5, stat: stat(5, 4) }, newer: { last: 5, stat: stat(5, 4) }, reset: { last: 5, stat: null }, fresh: { last: 5, stat: stat(5) } }, {})
  expect(history.older.box).toBe(4)
  expect(history.newer.box).toBe(1)
  expect(history.reset).toBeUndefined()
  expect(history.fresh).toBeDefined()
})

it('does not bring back an item reset here while syncing', () => {
  mergeRows(history, { a: { last: 5, stat: stat(5) } }, { a: 6 })
  expect(history.a).toBeUndefined()
})
