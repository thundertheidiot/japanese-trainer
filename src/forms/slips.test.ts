import { describe, expect, it } from 'vitest'
import { compileReading } from '../lib/japanese/romaji'
import { FORMS, formOf } from './forms'
import { inOwnKanji, slipOf } from './slips'
import { conjugate, VERBS } from './verbs'

const verb = (dict: string) => VERBS.find((v) => v.dict === dict)!
const slip = (dict: string, form: string, typed: string) => slipOf(verb(dict), formOf(form), typed)

describe('what went wrong with a form', () => {
  it.each([
    ['帰る', 'nai', '帰りない', '帰り is what it becomes before 〜ます.'],
    ['読む', 'ta', '読みた', '読み is what it becomes before 〜ます.'],
    ['手伝う', 'ta', '手伝わた', '手伝わ is what it becomes before 〜ない.'],
    ['来る', 'nai', 'きない', 'き is what it becomes before 〜ます.'],
    ['来る', 'masu', '来ります', 'That changes 来る the way 作る does.'],
    ['来る', 'masu', '来るます', "ます can't go on 来る as it is"],
    ['食べる', 'nai', '食べらない', 'That changes 食べる the way 作る does.'],
    ['見る', 'nai', 'miranai', 'That changes 見る the way 作る does.'],
    ['使う', 'nai', '使ない', 'That drops the う the way 食べる drops its る'],
    ['急ぐ', 'mashita', '急ました', 'That drops the ぐ'],
    ['入る', 'nai', '入ない', 'That drops the る'],
    ['貸す', 'masu', '課ます', 'That drops the す'],
    ['持つ', 'nai', '持ってない', "it's 〜ている"],
    ['住む', 'masen', 'すんでいません', "it's 〜ている"],
    ['飲む', 'nai', '飲みません', 'That is 〜ません'],
    ['入る', 'masen', '入ります', 'That is 〜ます'],
    ['飲む', 'te', 'のって', 'って is for verbs in う, つ and る.'],
    ['泳ぐ', 'ta', '泳いた', 'いた is for verbs in く.'],
    ['読む', 'te', 'よんて', "After ん it's で"],
    ['食べる', 'nai', '食べられる', '"can (one word)", or 〜れる・〜られる: "is done to"'],
    ['書く', 'nai', 'かく', "as it's in the dictionary"],
  ])('%s to %s as %s', (dict, form, typed, note) => expect(slip(dict, form, typed)).toContain(note))

  it('says nothing about what it does not know', () => {
    expect(slip('飲む', 'nai', 'x')).toBeNull()
    expect(slip('飲む', 'nai', '食べない')).toBeNull()
  })
  it('never calls a right answer a mistake, however it is typed', () => {
    for (const v of VERBS)
      for (const f of FORMS) {
        const { text, reading } = conjugate(v, f.make)
        for (const typed of [text, reading, compileReading(reading)!.canonical]) expect(slipOf(v, f, typed), `${v.dict} ${f.id} ${typed}`).toBeNull()
      }
  })
  it('puts the kanji of the verb in the place of others', () => {
    expect(inOwnKanji(verb('貸す'), '課さない')).toBe('貸さない')
    expect(inOwnKanji(verb('貸す'), 'かさない')).toBe('かさない')
    expect(inOwnKanji(verb('する'), '刷らない')).toBe('刷らない')
  })
})
