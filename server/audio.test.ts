import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { AnkiCall } from './anki.ts'
import { createApp } from './app.ts'
import type { Cards } from './cards.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'

/** Two notes, whose cards would hand out any file they're asked for. */
const NOTES: Record<number, string> = {
  1: '犬[sound:inu.mp3]<img src="inu.webp"> [sound:a &amp; b.OGG]',
  2: '[sound:neko.mp3][sound:../collection.mp3][sound:gone.mp3][sound:page.html]',
}
let servers: Server[] = []
let base = ''
let asked: string[] = []

const listen = async (s: Server) => {
  servers.push(s)
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}

beforeEach(async () => {
  asked = []
  const cards: Cards = {
    call: (async (_: string, { notes }: { notes: number[] }) => notes.map((id) => (NOTES[id] ? { noteId: id, fields: { Front: { value: NOTES[id], order: 0 } } } : {}))) as unknown as AnkiCall,
    async file(name) {
      asked.push(name)
      return name === 'gone.mp3' ? null : Buffer.from(`file ${name}`)
    },
  }
  base = await listen(createApp({ ...ownerWith(new Store(':memory:'), cards), staticDir: '/nonexistent', ai: null }))
})
afterEach(() => {
  for (const s of servers) s.close()
  servers = []
})
const get = (note: string | number, name: string) => fetch(`${base}/api/anki/audio?note=${note}&name=${encodeURIComponent(name)}`)

it('serves the recordings of a note', async () => {
  const res = await get(1, 'inu.mp3')
  expect([res.status, await res.text()]).toEqual([200, 'file inu.mp3'])
  expect(Object.fromEntries(res.headers)).toMatchObject({ 'content-type': 'audio/mpeg', 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' })
  expect((await get(1, 'a & b.OGG')).headers.get('content-type')).toBe('audio/ogg')
})

it.each([
  ["another note's file", 1, 'neko.mp3'],
  ['a file no note has', 1, 'secret.mp3'],
  ['a picture', 1, 'inu.webp'],
  ['something a browser would run', 2, 'page.html'],
  ['a path, even one the note mentions', 2, '../collection.mp3'],
  ['a path to a file the note has', 1, './inu.mp3'],
  ['a Windows path', 1, '..\\inu.mp3'],
  ['a name cut short', 1, 'inu.mp3\0.mp3'],
  ['no name', 1, ''],
  ['an unknown note', 3, 'inu.mp3'],
  ['no note', '', 'inu.mp3'],
  ['a search instead of a note', 'deck:*', 'inu.mp3'],
  ['several notes', '1,2', 'neko.mp3'],
])('refuses %s', async (_, note, name) => {
  expect((await get(note, name)).status).toBe(404)
  expect(asked).toEqual([])
})

it('says so when there is no such file', async () => {
  expect((await get(2, 'gone.mp3')).status).toBe(404)
})
