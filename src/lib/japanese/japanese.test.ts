import { describe, expect, it } from 'vitest'
import { PHRASES } from '../../data/vocab/phrases'
import { isPrefix, normalize, spaceIsText } from '../quiz/answer'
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

import { diffChars, nearestSpelling } from '../quiz/diff'
import type { QuizItem } from '../quiz/types'

describe('mistake explanation', () => {
  const vocab = (reading: string): QuizItem => {
    const c = compileReading(reading, { lenientParticles: true })!
    return { id: reading, prompt: reading, answers: [c.canonical], pattern: c.pattern, parts: c.parts, script: 'hiragana' }
  }
  it('compares against the closest accepted spelling', () => {
    expect(nearestSpelling(vocab('しんぶん'), 'sinbon')).toBe('sinbun')
    expect(nearestSpelling(vocab('あけましておめでとうございます'), 'akemashiteomedetougezaimasu')).toBe('akemashiteomedetougozaimasu')
    expect(nearestSpelling({ id: 'つ', prompt: 'つ', answers: ['tsu', 'tu'], script: 'hiragana' }, 'ta')).toBe('tu')
  })
  it('produces a minimal character diff', () => {
    expect(diffChars('gezai', 'gozai')).toEqual([
      { type: 'eq', a: 'g', b: 'g' }, { type: 'sub', a: 'e', b: 'o' },
      { type: 'eq', a: 'z', b: 'z' }, { type: 'eq', a: 'a', b: 'a' }, { type: 'eq', a: 'i', b: 'i' },
    ])
    expect(diffChars('gakou', 'gakkou').filter((o) => o.type !== 'eq')).toEqual([{ type: 'del', b: 'k' }])
    expect(diffChars('kaa', 'ka').filter((o) => o.type !== 'eq')).toEqual([{ type: 'ins', a: 'a' }])
  })
})

describe('isPrefix', () => {
  const vocab = (reading: string): QuizItem => {
    const c = compileReading(reading)!
    return { id: reading, prompt: reading, answers: [c.canonical], pattern: c.pattern, parts: c.parts, script: 'hiragana' }
  }
  it('follows any mix of accepted spellings', () => {
    const item = vocab('しゃしん')
    for (const s of ['', 's', 'sh', 'sha', 'shas', 'shashi', 'sya', 'syasin', 'shasin', 'shashinn']) expect(isPrefix(item, s), s).toBe(true)
    for (const s of ['a', 'shx', 'shashinx']) expect(isPrefix(item, s), s).toBe(false)
  })
  it('handles っ and plain answer lists', () => {
    expect(isPrefix(vocab('がっこう'), 'gak')).toBe(true)
    expect(isPrefix(vocab('がっこう'), 'gac')).toBe(false)
    const kana: QuizItem = { id: 'し', prompt: 'し', answers: ['shi', 'si'], script: 'hiragana' }
    expect(isPrefix(kana, 'si')).toBe(true)
    expect(isPrefix(kana, 'shu')).toBe(false)
  })
})

describe('spaceIsText', () => {
  const c = compileReading('よるだった')!
  const item: QuizItem = { id: 's', prompt: '夜だった。', answers: [c.canonical], pattern: c.pattern, parts: c.parts, script: 'kanji', spaced: true }
  it('types spaces inside unfinished multi-word answers only', () => {
    expect(spaceIsText(item, 'yoru')).toBe(true)
    expect(spaceIsText(item, 'yoru datta')).toBe(false)
    expect(spaceIsText(item, '')).toBe(false)
    expect(spaceIsText({ ...item, spaced: false }, 'yoru')).toBe(false)
  })
})
