import { expect, it } from 'vitest'
import { parseFurigana } from '../lib/japanese/furigana'
import { loadVocab } from '../sources/vocab/load'
import { isKnownAnswer, loadPremade, pick, studiedWords, type Premade } from './premade'

const all = await loadPremade()
const train: Premade = { ja: '駅[えき]で電車[でんしゃ]を待[ま]っています。', en: "I'm waiting for the train at the station.", also: ['I am waiting at the station for the train.'], words: ['待つ|まつ'] }
const known = (direction: 'ja-en' | 'en-ja', answer: string, of = train) => isKnownAnswer({ ja: of.ja, en: of.en, wordIds: [] }, direction, answer, [of])

it('has furigana on every kanji, and a meaning for every word', async () => {
  const words = new Set((await loadVocab()).map((e) => `${e.text}|${e.reading}`))
  expect(new Set(all.map((p) => p.ja)).size).toBe(all.length)
  for (const p of all) {
    expect(p.en && p.words.length, p.ja).toBeTruthy()
    expect(parseFurigana(p.ja).reading, p.ja).not.toMatch(/[\p{Script=Han}[\]]/u)
    expect([...p.words, ...(p.others ?? [])].filter((w) => !words.has(w) && !/^[^|]+\|[^|]+\|[^|]+$/.test(w)), p.ja).toEqual([])
  }
})

it('knows an English answer whatever its articles, contractions and punctuation', () => {
  for (const a of ["I'm waiting for the train at the station.", 'i am waiting for a train at the station', 'I’m waiting at the station for the train!']) expect(known('ja-en', a), a).toBe(true)
  for (const a of ["I'm not waiting for the train at the station.", 'I waited for the train at the station.', '...']) expect(known('ja-en', a), a).toBe(false)
})

it('knows a Japanese answer in kanji, kana or romaji', () => {
  for (const a of ['駅で電車を待っています', 'えきで でんしゃを まっています。', 'eki de densha o matte imasu', 'Eki de densha wo matteimasu.']) expect(known('en-ja', a), a).toBe(true)
  for (const a of ['駅で電車を待ちます', 'eki ni densha o matte imasu', '。']) expect(known('en-ja', a), a).toBe(false)
  const rain: Premade = { ja: '今日[きょう]は雨[あめ]が降[ふ]っています。', en: "It's raining today.", words: ['雨|あめ'] }
  expect(known('en-ja', 'kyou wa ame ga futte imasu', rain)).toBe(true)
})

const study = (...words: string[]) => studiedWords(words.map((w) => ({ text: w.split('|')[0], reading: w.split('|')[1] })))

it('picks the sentences with the fewest unknown words first, then ones with the wanted words, then ones not seen', () => {
  const of = (ja: string, words: string[], others?: string[]): Premade => ({ ja, en: ja, words, others })
  const [x, y, z, q] = ['犬|いぬ', '猫|ねこ', '水|みず', '山|やま']
  const list = [of('a', [x]), of('b', [x, y]), of('c', [y, z])]
  const studied = study(x, y)
  // Even the wanted word doesn't bring one with a word you don't know before the others.
  expect(pick(list, study(z), studied, 3).map((p) => p.ja)[2]).toBe('c')
  expect(pick([of('j', [x]), of('k', [x, y])], study(y), studied, 1).map((p) => p.ja)).toEqual(['k'])
  expect(pick(list, study(y), studied, 1).map((p) => p.ja)).toEqual(['b'])
  expect(pick([of('d', [q]), of('e', [x]), of('f', [x], [q])], study(), studied, 1).map((p) => p.ja)).toEqual(['e'])
  expect(pick([of('g', [x]), of('h', [y]), of('i', [q])], study(x), studied, 2, (w) => w === y).map((p) => p.ja)).toEqual(['h', 'g'])
})

it('begins with the easy ones without any cards, and goes on from there', () => {
  const list = ['l', 'm', 'n', 'o'].map((ja): Premade => ({ ja, en: ja, words: ['犬|いぬ'] }))
  const next = () => pick(list, study(), study(), 2).map((p) => p.ja)
  expect([next(), next(), next()]).toEqual([['l', 'm'], ['n', 'o'], ['l', 'm']])
})

it('takes a word in kana and in kanji for one, but not two with different kanji', () => {
  const studied = study('たくさん|たくさん', '会う|あう')
  expect(['沢山|たくさん|a lot', '会う|あう', 'あう|あう', '合う|あう', '映画|えいが'].map(studied.has)).toEqual([true, true, true, false, false])
})
