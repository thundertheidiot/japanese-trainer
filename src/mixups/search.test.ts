import { describe, expect, it } from 'vitest'
import { loadVocab } from '../sources/vocab/load'
import { whyNot } from './duel'
import { searchIndex, searchWords } from './search'
import type { Word } from './words'

const card: Word = { id: 'anki:1', prompt: '待つ', reading: 'まつ', meaning: 'to wait', answers: ['matsu'], script: 'kanji' }
const index = searchIndex([card], await loadVocab())
const find = (q: string) => searchWords(index, q)

describe('looking up words for a pair', () => {
  it('finds 持つ and 待つ, which make a pair', () => {
    const [hold, wait] = [find('持つ')[0], find('待つ')[0]]
    expect(hold).toMatchObject({ prompt: '持つ', reading: 'もつ' })
    expect(wait).toBe(card)
    expect(whyNot(hold, wait)).toBe('')
  })

  it('has a word on a card once', () => {
    expect(find('待つ').filter((w) => w.prompt === '待つ')).toEqual([card])
  })

  it('finds words by kana, romaji and meaning', () => {
    for (const q of ['もつ', 'motsu', 'to hold', 'Hold ']) expect(find(q).map((w) => w.prompt), q).toContain('持つ')
  })

  it('finds a kana as itself, not its twin', () => {
    expect(find('シ')[0].id).toBe('katakana:シ')
    expect(find('し')[0].id).toBe('hiragana:し')
  })

  it('finds nothing for nothing', () => {
    expect(find(' ')).toEqual([])
    expect(find('qqqq')).toEqual([])
  })
})
