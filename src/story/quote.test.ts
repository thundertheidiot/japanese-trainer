import { expect, it } from 'vitest'
import type { StoryLine } from '../../server/types'
import { quoteOf } from './quote'

const line = (...pieces: [number, string, string?][]) =>
  ({ pieces: pieces.map(([from, text, ruby]) => ({ from, to: from + 1, segments: [{ text, ruby }] })) }) as unknown as StoryLine
const lines = [line([0, '本', 'ほん'], [1, 'です'], [3, '。']), line([0, 'いいえ'], [1, '、'], [2, '猫', 'ねこ'])]

it('quotes whole pieces, without furigana', () => {
  expect(quoteOf(lines, { line: 0, from: 0 }, { line: 0, from: 1 })).toEqual({ from: 0, to: 0, text: '本です' })
  expect(quoteOf(lines, { line: 1, from: 2 }, { line: 1, from: 2 })).toEqual({ from: 1, to: 1, text: '猫' })
})

it('goes on over lines', () => {
  expect(quoteOf(lines, { line: 0, from: 1 }, { line: 1, from: 0 })).toEqual({ from: 0, to: 1, text: 'です。いいえ' })
})
