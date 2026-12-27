// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NoRoom, switchAccount } from './account'

const HISTORY = 'japanese:history:v1'
const SETTINGS = 'kana-quiz:settings:v1'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

it('gives what was there to whoever logs in first', () => {
  localStorage.setItem(HISTORY, 'offline')
  expect(switchAccount('a')).toBe(false)
  expect(switchAccount('a')).toBe(false)
  expect(localStorage.getItem(HISTORY)).toBe('offline')
})

it("puts one account's things aside for another, and brings them back", () => {
  switchAccount('a')
  localStorage.setItem(HISTORY, "a's")
  localStorage.setItem(SETTINGS, "a's")
  expect(switchAccount('b')).toBe(true)
  expect([localStorage.getItem(HISTORY), localStorage.getItem(SETTINGS)]).toEqual([null, null])
  localStorage.setItem(HISTORY, "b's")
  expect(switchAccount('a')).toBe(true)
  expect([localStorage.getItem(HISTORY), localStorage.getItem(SETTINGS)]).toEqual(["a's", "a's"])
  switchAccount('b')
  expect([localStorage.getItem(HISTORY), localStorage.getItem(SETTINGS)]).toEqual(["b's", null])
})

/** A storage with room for `room` characters. `refuse` says no to a write even when there is room, as when another tab was faster. */
function small(content: Record<string, string>, room = Infinity, refuse: (write: number) => boolean = () => false) {
  const stored = new Map(Object.entries(content))
  let writes = 0
  vi.stubGlobal('localStorage', {
    get length() { return stored.size },
    key: (i: number) => [...stored.keys()][i] ?? null,
    getItem: (k: string) => stored.get(k) ?? null,
    removeItem: (k: string) => void stored.delete(k),
    setItem(k: string, v: string) {
      const others = [...stored].reduce((n, [key, value]) => (key === k ? n : n + key.length + value.length), 0)
      if (refuse(++writes) || others + k.length + v.length > room) throw new DOMException('full', 'QuotaExceededError')
      stored.set(k, v)
    },
  })
  return { now: () => Object.fromEntries(stored), writes: () => writes }
}
const size = (content: Record<string, string>) => Object.entries(content).reduce((n, [k, v]) => n + k.length + v.length, 0)

describe('when the storage is full', () => {
  /** b has been here before, with other things than a. */
  const ofA = {
    'trainer:account': 'a', [HISTORY]: "a's history", [SETTINGS]: "a's settings", 'japanese:outbox:v1': "a's outbox",
    [`trainer:of:b:${HISTORY}`]: "b's much longer history", 'trainer:of:b:japanese:story:v1': "b's story", other: 'of another app',
  }
  const ofB = {
    'trainer:account': 'b', [HISTORY]: "b's much longer history", 'japanese:story:v1': "b's story", other: 'of another app',
    [`trainer:of:a:${HISTORY}`]: "a's history", [`trainer:of:a:${SETTINGS}`]: "a's settings", 'trainer:of:a:japanese:outbox:v1': "a's outbox",
  }

  it('leaves everything as it was, wherever it stops', () => {
    const { writes } = small(ofA)
    switchAccount('b')
    const all = writes()
    expect(all).toBeGreaterThan(5)
    for (let n = 1; n <= all; n++) {
      const storage = small(ofA, Infinity, (write) => write === n)
      expect(() => switchAccount('b'), `write ${n}`).toThrow(NoRoom)
      expect(storage.now(), `write ${n}`).toEqual(ofA)
      // With room again, it works.
      expect(switchAccount('b')).toBe(true)
      expect(storage.now()).toEqual(ofB)
    }
  })

  it('never ends up in between, however much room there is', () => {
    const outcomes = new Set<string>()
    for (let room = size(ofA); room <= size(ofA) + 200; room++) {
      const storage = small(ofA, room)
      try {
        switchAccount('b')
        expect(storage.now()).toEqual(ofB)
        outcomes.add('switched')
      } catch (e) {
        expect(e).toBeInstanceOf(NoRoom)
        expect(storage.now()).toEqual(ofA)
        outcomes.add('stayed')
      }
    }
    expect([...outcomes]).toEqual(['stayed', 'switched'])
  })

  it('needs no more room to swap two accounts with the same things', () => {
    const same = { 'trainer:account': 'a', [HISTORY]: "a's history", [`trainer:of:b:${HISTORY}`]: "b's history" }
    const storage = small(same, size(same))
    expect(switchAccount('b')).toBe(true)
    expect(storage.now()).toEqual({ 'trainer:account': 'b', [HISTORY]: "b's history", [`trainer:of:a:${HISTORY}`]: "a's history" })
  })

  it('goes on without storage as before', () => {
    small({}, 0)
    expect(switchAccount('a')).toBe(false)
  })
})
