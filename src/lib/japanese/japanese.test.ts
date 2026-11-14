import { describe, expect, it } from 'vitest'
import { PHRASES } from '../../data/vocab/phrases'
import { normalize } from '../quiz/answer'
import { alignFurigana, parseFurigana } from './furigana'
import { compileReading, tokenize } from './romaji'

const accepts = (reading: string, input: string, lenient = false) =>
  compileReading(reading, { lenientParticles: lenient })!.pattern.test(normalize(input))

describe('tokenize', () => {
  it('groups combos and keeps っ / ー', () => {
    expect(tokenize('きょうしつ')).toEqual(['きょ', 'う', 'し', 'つ'])
    expect(tokenize('コーヒー')).toEqual(['コ', 'ー', 'ヒ', 'ー'])
    expect(tokenize('がっこう')).toEqual(['が', 'っ', 'こ', 'う'])
    expect(tokenize('パーティー')).toEqual(['パ', 'ー', 'ティ', 'ー'])
  })
  it('rejects characters outside the chart', () => {
    expect(tokenize('ゐ')).toBeNull()
    expect(tokenize('abc')).toBeNull()
  })
})

describe('compileReading', () => {
  it('produces wāpuro-style canonical answers', () => {
    expect(compileReading('とうきょう')!.canonical).toBe('toukyou')
    expect(compileReading('がっこう')!.canonical).toBe('gakkou')
    expect(compileReading('コーヒー')!.canonical).toBe('koohii')
    expect(compileReading('きんえん')!.canonical).toBe("kin'en")
  })
  it('accepts alternative spellings', () => {
    expect(accepts('しんぶん', 'sinbun')).toBe(true)
    expect(accepts('つち', 'tuti')).toBe(true)
    expect(accepts('ふじさん', 'huzisan')).toBe(true)
    expect(accepts('まっちゃ', 'matcha')).toBe(true)
    expect(accepts('まっちゃ', 'maccha')).toBe(true)
    expect(accepts('コーヒー', 'ko-hi-')).toBe(true)
    expect(accepts('きんえん', 'kinnen')).toBe(true)
    expect(accepts('せんせい', 'sensei')).toBe(true)
    expect(accepts('せんせい', 'sennsei')).toBe(true)
  })
  it('rejects wrong or ambiguous spellings', () => {
    expect(accepts('きんえん', 'kinen')).toBe(false) // reads as きねん
    expect(accepts('とうきょう', 'tokyo')).toBe(false)
    expect(accepts('がっこう', 'gakou')).toBe(false)
  })
  it('reads particles leniently only when asked', () => {
    expect(accepts('こんにちは', 'konnichiwa')).toBe(false)
    expect(accepts('こんにちは', 'konnichiwa', true)).toBe(true)
    expect(accepts('こんにちは', 'konnichiha', true)).toBe(true)
  })
})

describe('furigana', () => {
  it('aligns readings to kanji runs', () => {
    expect(alignFurigana('食べ物', 'たべもの')).toEqual([
      { text: '食', ruby: 'た' },
      { text: 'べ' },
      { text: '物', ruby: 'もの' },
    ])
  })
  it('falls back to a whole-word reading', () => {
    expect(alignFurigana('今日', 'きょう')).toEqual([{ text: '今日', ruby: 'きょう' }])
  })
  it('parses bracket markup', () => {
    expect(parseFurigana('お元気[げんき]ですか')).toEqual({
      text: 'お元気ですか',
      reading: 'おげんきですか',
      segments: [{ text: 'お' }, { text: '元気', ruby: 'げんき' }, { text: 'ですか' }],
    })
  })
})

describe('curated phrases', () => {
  it.each(PHRASES.map((p) => [p.src, p]))('%s is quizzable and its romaji is accepted', (_, p) => {
    const { reading } = parseFurigana(p.src)
    const compiled = compileReading(reading, { lenientParticles: true })
    expect(compiled).not.toBeNull()
    expect(compiled!.pattern.test(normalize(p.romaji ?? compiled!.canonical))).toBe(true)
  })
})
