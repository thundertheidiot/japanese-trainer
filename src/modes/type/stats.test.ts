import { describe, expect, it } from 'vitest'
import { accuracy, typedChars, wpm } from './stats'

describe('typing stats', () => {
  const words = [
    { typed: 'neko', correct: true },
    { typed: 'inu', correct: false },
    { typed: 'sakana', correct: true },
  ]
  it('counts correct words plus spaces', () => {
    expect(typedChars(words)).toBe(5 + 7)
    expect(typedChars(words, true)).toBe(5 + 4 + 7)
  })
  it('computes wpm and accuracy', () => {
    expect(wpm(50, 60000)).toBe(10)
    expect(wpm(25, 30000)).toBe(10)
    expect(wpm(10, 0)).toBe(0)
    expect(accuracy(9, 10)).toBe(90)
    expect(accuracy(0, 0)).toBe(100)
  })
})
