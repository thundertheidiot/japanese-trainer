import { describe, expect, it } from 'vitest'
import type { VocabEntry } from '../../data/vocab/types'
import { filterKnown, knownFrom } from './known'
import { loadSentences, loadVocab } from './load'

const word = (text: string, reading: string, altReadings?: string[]) => ({ id: text, kind: 'word', text, reading, altReadings }) as VocabEntry
const texts = (entries: VocabEntry[]) => entries.map((e) => e.text)

describe('words in known kanji', () => {
  const known = knownFrom([word('学校', 'がっこう'), word('食べる', 'たべる'), word('人', 'ひと', ['じん'])])

  it('takes the kanji of the cards, not their kana', () => {
    expect([...known.kanji]).toEqual(['学', '校', '食', '人'])
  })
  it('keeps new words made of known kanji and kana, and nothing with another kanji', () => {
    const pool = [word('学食', 'がくしょく'), word('テレビ', 'テレビ'), word('人々', 'ひとびと'), word('学生', 'がくせい')]
    expect(texts(filterKnown(pool, known, true))).toEqual(['学食', 'テレビ', '人々'])
  })
  it('leaves out the cards\' own words when asked, in every reading they list', () => {
    const pool = [word('学校', 'がっこう'), word('人', 'じん'), word('人', 'にん')]
    expect(filterKnown(pool, known, true).map((e) => e.reading)).toEqual(['にん'])
    expect(filterKnown(pool, known, false)).toHaveLength(3)
  })
  it('finds words and sentences in the built-in data', async () => {
    const found = filterKnown([...(await loadVocab()), ...(await loadSentences())], known, true)
    expect(new Set(found.map((e) => e.kind))).toEqual(new Set(['word', 'expression', 'phrase', 'sentence']))
    const kanji = new Set(texts(found).join('').match(/[\u4e00-\u9fff]/g))
    expect([...kanji].every((c) => known.kanji.has(c))).toBe(true)
  })
})
