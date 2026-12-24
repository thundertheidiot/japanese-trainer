import { describe, expect, it } from 'vitest'
import { growth, stageOf } from '../../server/schedule'
import { seedOf, stageOfInterval } from './plants'

describe('plants', () => {
  it('grow with the wait Anki offers', () => {
    expect(['<10m', '8h', '1d', '6d', '7d', '25d', '1.2mo', '1,2mo', '2y'].map(stageOfInterval)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 4])
    // Anki wraps its numbers in invisible direction marks.
    expect(stageOfInterval('\u20684\u2069d')).toBe(2)
    expect(stageOfInterval(undefined)).toBe(1)
  })
  it('need reading alone for kana, and all skills for words', () => {
    expect(stageOf(growth('katakana:シ', 4))).toBe(4)
    expect(stageOf(growth('vocab:a', 8))).toBe(2)
    expect(stageOf(0)).toBe(0)
  })
  it('look the same every time', () => {
    expect(seedOf('届く')).toBe(seedOf('届く'))
    expect(seedOf('届く')).not.toBe(seedOf('く届'))
  })
})
