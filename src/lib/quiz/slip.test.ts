import { expect, it } from 'vitest'
import type { VocabEntry } from '../../data/vocab/types'
import { alignFurigana } from '../japanese/furigana'
import { isKana } from '../japanese/kana'
import { toQuizItem } from '../../sources/vocab/items'
import { hasLength, nameSlip, slipsIn } from './slip'

const item = (text: string, reading = text) =>
  toQuizItem({ id: text, kind: 'word', text, reading, meaning: '', segments: [...text].every(isKana) ? null : alignFurigana(text, reading), rank: 0, jlpt: 0, units: [] } satisfies VocabEntry, { showFurigana: false })!

it.each([
  ['大丈夫', 'だいじょうぶ', 'daijobu', ['long']],
  ['大丈夫', 'だいじょうぶ', 'daijoubuu', ['long']],
  ['大きい', 'おおきい', 'okii', ['long']],
  ['先生', 'せんせい', 'sense', ['long']],
  ['コーヒー', 'コーヒー', 'kohi', ['long']],
  ['好き', 'すき', 'suuki', ['long']],
  ['切手', 'きって', 'kite', ['tsu']],
  ['一致', 'いっち', 'ichi', ['tsu']],
  ['来て', 'きて', 'kitte', ['tsu']],
  ['学校', 'がっこう', 'gako', ['long', 'tsu']],
  ['本屋', 'ほんや', 'honya', ['n']],
  ['漢字', 'かんじ', 'kaji', ['n']],
  ['女', 'おんな', 'ona', ['n']],
  ['鍵', 'かぎ', 'kaki', ['voiced']],
  ['時間', 'じかん', 'shikan', ['voiced']],
])('%s: what is wrong with %s typed as %s', (text, reading, typed, slips) => {
  expect(slipsIn(item(text, reading), typed)).toEqual(slips)
})

it('leaves other mistakes, right answers and empty ones unnamed', () => {
  expect(slipsIn(item('大きい', 'おおきい'), 'daisuki')).toEqual([])
  expect(slipsIn(item('今日', 'きょう'), 'kyouno')).toEqual([])
  expect(slipsIn(item('使う', 'つかう'), 'tsu')).toEqual([])
  expect(slipsIn(item('知る', 'しる'), 'siru')).toEqual([])
  expect(slipsIn(item('知る', 'しる'), '')).toEqual([])
})

it('would rather say nothing than something wrong', () => {
  expect(slipsIn(item('花', 'はな'), 'fana')).toEqual([])
  expect(slipsIn(item('春', 'はる'), 'faru')).toEqual([])
  expect(slipsIn(item('紙', 'かみ'), 'kam-i')).toEqual([])
  expect(slipsIn(item('船', 'ふね'), 'bune')).toEqual(['voiced'])
  // A whole sentence, typed or once stored for one of its words.
  expect(slipsIn(item('犬', 'いぬ'), 'inunodesu12345')).toEqual([])
  expect(slipsIn(item('大丈夫', 'だいじょうぶ'), 'kyowahontounidajoubudesuka')).toEqual([])
})

it("doesn't take the ending of a verb for a long vowel", () => {
  expect(slipsIn(item('思う', 'おもう'), 'omo')).toEqual([])
  expect(slipsIn(item('吸う', 'すう'), 'su')).toEqual([])
  expect(slipsIn(item('通う', 'かよう'), 'kaayou')).toEqual(['long'])
  expect(slipsIn(item('もう'), 'mo')).toEqual(['long'])
  expect(hasLength(item('思う', 'おもう'))).toBe(false)
})

it('finds words with a sound to hold', () => {
  expect(['だいじょうぶ', 'がっこう', 'きって', 'コーヒー', 'いっち'].map((k) => hasLength(item(k)))).toEqual([true, true, true, true, true])
  expect(['いぬ', 'おんな', 'かんじ'].map((k) => hasLength(item(k)))).toEqual([false, false, false])
})

it('says it in words', () => {
  expect(nameSlip(['long'])).toBe('Right except for the long vowel')
  expect(nameSlip(['long', 'tsu'])).toBe('Right except for the long vowel and the small っ')
  expect(nameSlip([])).toBe('')
})
