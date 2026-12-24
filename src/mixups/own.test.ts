import { afterEach, expect, it, vi } from 'vitest'
import type { OwnPair, PairChange } from '../../server/types'

const reply = vi.hoisted(() => ({ change: (_: PairChange[]): Promise<OwnPair[]> => Promise.resolve([]) }))
vi.mock('../lib/server.svelte', () => ({ server: { online: true, loginNeeded: false }, serverReady: Promise.resolve(), changePairs: (c: PairChange[]) => reply.change(c) }))
const { changeOwn, own, syncOwn } = await import('./own.svelte')

const pair = (a: string, b: string): OwnPair => ({ a: { id: a, prompt: a }, b: { id: b, prompt: b } })
const ids = () => own.pairs.map((p) => `${p.a.id}${p.b.id}`)
afterEach(async () => {
  reply.change = async () => []
  await syncOwn()
})

it('keeps a pair here until the server has it', async () => {
  reply.change = async () => { throw new Error('gone') }
  changeOwn({ add: pair('a', 'b') })
  await expect(syncOwn()).rejects.toThrow('gone')
  expect(ids()).toEqual(['ab'])
  const sent: PairChange[][] = []
  reply.change = async (c) => (sent.push(c), [pair('a', 'b'), pair('x', 'y')])
  await syncOwn()
  await syncOwn()
  expect(sent.map((c) => c.length)).toEqual([1, 0])
  expect(ids()).toEqual(['ab', 'xy'])
})

it('does not lose what changes while the server answers', async () => {
  let answer = (_: OwnPair[]) => {}
  changeOwn({ add: pair('a', 'b') })
  reply.change = () => new Promise((r) => (answer = r))
  const syncing = syncOwn()
  await vi.waitFor(() => expect(answer.length).toBe(1))
  await new Promise((r) => setTimeout(r))
  changeOwn({ add: pair('c', 'd') })
  changeOwn({ remove: pair('b', 'a') })
  answer([pair('a', 'b')])
  await syncing
  expect(ids()).toEqual(['cd'])
  expect(own.changes).toHaveLength(2)
})
