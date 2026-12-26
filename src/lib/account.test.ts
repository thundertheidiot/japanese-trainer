// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest'
import { switchAccount } from './account'

const HISTORY = 'japanese:history:v1'
const SETTINGS = 'kana-quiz:settings:v1'

beforeEach(() => localStorage.clear())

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
