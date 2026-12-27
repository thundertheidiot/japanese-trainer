import { describe, expect, it } from 'vitest'
import { SCRIPTS } from '../../data/kana'
import { DEFAULTS } from '../../lib/settings.svelte'
import { rowKey } from '../../lib/quiz/selection'
import { filterVocab } from './filter'
import { loadVocab } from './load'

const words = await loadVocab()
const rows = (id: 'hiragana' | 'katakana') => SCRIPTS.find((s) => s.id === id)!.groups.flatMap((g) => g.rows.map((r) => rowKey(id, g.id, r.id)))
const top = (topN: number) => new Set(filterVocab(words, { ...DEFAULTS.vocab, topN, kanaFilter: false, kinds: { word: true, expression: true, phrase: false, sentence: false } }).map((e) => e.text))

describe('the most common words', () => {
  it('are everyday ones, however they are written', () => {
    const common = top(1000)
    for (const w of ['これ', 'とても', '食べる', '友達', '今日', 'テレビ', 'コーヒー', 'バス']) expect(common).toContain(w)
    for (const w of ['安保', 'ピョンヤン']) expect(common).not.toContain(w)
  })

  it('are enough to practice katakana with', () => {
    const katakana = filterVocab(words, { ...DEFAULTS.vocab, includeKanji: false, selection: rows('katakana') }).filter((e) => e.kind === 'word')
    expect(katakana.length).toBeGreaterThan(150)
  })

  it('have the usual reading of a kanji first', () => {
    const first = (text: string) => words.find((e) => e.text === text)!.reading
    expect(['人', '私', '水', '猫'].map(first)).toEqual(['ひと', 'わたし', 'みず', 'ねこ'])
  })
})
