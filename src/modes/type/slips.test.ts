import { describe, expect, it } from 'vitest'
import type { VocabEntry } from '../../data/vocab/types'
import { toQuizItem } from '../../sources/vocab/items'
import { isSlip } from './slips'

const item = (text: string, reading: string, kind = 'word') =>
  toQuizItem({ id: text, kind, text, reading, meaning: '', segments: [{ text, ruby: reading }] } as unknown as VocabEntry, { showFurigana: false })!
const school = item('学校', 'がっこう')

describe('isSlip', () => {
  it('forgives words ended by accident', () => {
    for (const [i, typed] of [[school, 'j'], [school, 'gak'], [item('使う', 'つかう'), 'tsu'], [item('高い', 'たかい'), 'iu'], [item('シ', 'シ'), 's']] as const)
      expect(isSlip(i, typed), typed).toBe(true)
  })
  it('keeps misreadings, dropped long vowels included', () => {
    for (const [i, typed] of [
      [school, 'gakko'], [school, 'gaku'], [school, 'gakkuo'], [item('先生', 'せんせい'), 'sense'], [item('高い', 'たかい'), 'hikui'],
      [item('話', 'はなし'), 'wa'], [item('シ', 'シ'), 'tsu'], [item('ツ', 'ツ'), 'shi'], [item('つ', 'つ'), 'u'],
    ] as const)
      expect(isSlip(i, typed), typed).toBe(false)
  })
  it('is never a right answer, or a sentence given up on', () => {
    expect(isSlip(school, 'gakkou')).toBe(false)
    expect(isSlip(item('学校です', 'がっこうです', 'phrase'), 'gakkou')).toBe(false)
  })
})
