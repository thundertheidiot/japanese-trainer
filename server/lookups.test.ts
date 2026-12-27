import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { Store } from './store.ts'
import type { StoryLookup, SyncRequest } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
const look = (id: string, at: number, more: Partial<StoryLookup> = {}): StoryLookup => ({ day: '2026-12-01', id, at, text: id, reading: '', meaning: 'x', ...more })
const send = (s: Store, req: Partial<SyncRequest>) => s.sync({ resets: {}, rows: {}, events: [], ...req })
const answer = (id: string, at: number) => ({ uid: `${id}${at}`, itemId: `${id}#meaning`, at, prompt: id, mode: 'meaning', correct: true, wrong: [] })

it('keeps the first lookup of a word in an episode, and the first time that was finished', () => {
  const s = new Store(':memory:')
  send(s, { lookups: [look('anki:1', now - 20)] })
  send(s, { lookups: [look('anki:1', now - 30, { joined: now - 5 })] })
  expect(send(s, { lookups: [look('anki:1', now - 10, { joined: now - 2 })] }).lookups).toEqual([look('anki:1', now - 30, { joined: now - 5 })])
  expect(send(s, { lookups: [look('anki:1', now - 10, { day: '2026-12-02' })] }).lookups).toHaveLength(2)
})

it('are no answers', () => {
  const s = new Store(':memory:')
  const { rows } = send(s, { lookups: [look('anki:1', now, { joined: now })] })
  expect(rows).toEqual({})
  expect(s.profile()).toMatchObject({ drills: { answered: 0 }, weak: [] })
  expect(s.all('SELECT * FROM events')).toEqual([])
})

it('come along only when something about them changed', () => {
  const s = new Store(':memory:')
  const { cursor } = send(s, {})
  expect(send(s, { since: cursor })).not.toHaveProperty('lookups')
  send(s, { lookups: [look('anki:1', now)] })
  const other = send(s, { since: cursor })
  expect(other.lookups).toHaveLength(1)
  expect(send(s, { since: other.cursor })).not.toHaveProperty('lookups')
  // Sent again, as the first reply was lost: it has to hear that it arrived.
  expect(send(s, { since: other.cursor, lookups: [look('anki:1', now)] }).lookups).toHaveLength(1)
})

it('are sent for a month, or for as long as they are to be drilled', () => {
  const s = new Store(':memory:')
  const old = now - 40 * DAY
  send(s, { lookups: [look('anki:1', old), look('anki:2', old), look('word:x|x', old), look('anki:3', now - DAY)], events: [answer('anki:2', old + 1), answer('anki:3', now)] })
  expect(send(s, {}).lookups!.map((l) => l.id)).toEqual(['anki:1', 'anki:3'])
})

it('go when the progress of the word is reset, and only come back with a later lookup', () => {
  const s = new Store(':memory:')
  send(s, { lookups: [look('anki:1', now - 30), look('anki:2', now - 30)] })
  expect(send(s, { resets: { 'anki:1': now - 20, 'anki:1#meaning': now - 20 } }).lookups!.map((l) => l.id)).toEqual(['anki:2'])
  expect(send(s, { lookups: [look('anki:1', now - 25)] }).lookups!.map((l) => l.id)).toEqual(['anki:2'])
  expect(send(s, { lookups: [look('anki:1', now - 10)] }).lookups!.map((l) => l.id)).toEqual(['anki:2', 'anki:1'])
})

it('takes what it can from nonsense, and no times in the future', () => {
  const s = new Store(':memory:')
  const bad = [null, 5, {}, look('', now), look('a', NaN), look('a', now, { day: 'x' }), { ...look('b', now + DAY), text: 5 }]
  const { lookups } = send(s, { lookups: bad as never })
  expect(lookups).toMatchObject([{ id: 'b', text: '' }])
  expect(lookups![0].at).toBeLessThanOrEqual(Date.now())
  expect(send(s, { lookups: 'x' as never }).rows).toEqual({})
})

it('fit into a database from before there were any', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lookups-'))
  try {
    const path = join(dir, 'trainer.db')
    send(new Store(path), { events: [answer('anki:1', 5)] })
    const db = new DatabaseSync(path)
    db.exec('DROP TABLE lookups')
    db.close()
    const s = new Store(path)
    expect(send(s, { lookups: [look('anki:2', now)] })).toMatchObject({ rows: { 'anki:1#meaning': { stat: { seen: 1 } } }, lookups: [{ id: 'anki:2' }] })
    expect(send(new Store(path), {}).lookups).toHaveLength(1)
  } finally {
    rmSync(dir, { recursive: true })
  }
})
