import { mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { backUp } from './backup.ts'
import { Store } from './store.ts'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.UTC(2026, 5, 15, 12)

it('copies the database once a day, complete and readable', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'trainer-')), 'backups')
  const store = new Store(join(dir, '..', 'trainer.db'))
  store.addNote('me', 'mixes up シ and ツ')
  const path = await backUp(store, dir, NOW)
  expect(path).toBe(join(dir, 'trainer-2026-06-15.db'))
  expect(statSync(path!).mode & 0o077).toBe(0)
  store.addNote('me', 'later')
  expect(await backUp(store, dir, NOW + 1000)).toBeNull()
  expect(new Store(path!).profile().notes.map((n) => (n as unknown as { text: string }).text)).toEqual(['mixes up シ and ツ'])
})

it('keeps the newest copies, leaves other files alone, and gets over one that broke off', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trainer-'))
  writeFileSync(join(dir, 'mine.db'), '')
  for (const day of ['01', '17']) writeFileSync(join(dir, `trainer-2026-06-${day}.db.part`), 'half')
  const store = new Store(':memory:')
  for (let i = 0; i < 3; i++) await backUp(store, dir, NOW + i * DAY, 2)
  const kept = ['mine.db', 'trainer-2026-06-16.db', 'trainer-2026-06-17.db']
  expect(readdirSync(dir).sort()).toEqual(kept)
  // One that couldn't be deleted then goes the next time, though there's nothing to copy.
  writeFileSync(join(dir, 'trainer-2026-06-02.db'), '')
  expect(await backUp(store, dir, NOW + 2 * DAY, 2)).toBeNull()
  expect(readdirSync(dir).sort()).toEqual(kept)
})
