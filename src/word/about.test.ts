import { beforeAll, describe, expect, it } from 'vitest'
import type { StudyEvent } from '../../server/types'
import type { VocabEntry } from '../data/vocab/types'
import type { AnkiNote } from '../lib/anki'
import { parseFurigana } from '../lib/japanese/furigana'
import { tally } from '../mixups/pairs'
import { WordIndex, wordsOf } from '../mixups/words'
import { loadSentences } from '../sources/vocab/load'
import { answersNear, examplesFor, kanjiIn, kanjiOf, mixedUpWith, uses, wrongFor } from './about'

let nextId = 1
const note = (word: string, reading: string, meaning: string): AnkiNote => ({
  noteId: nextId++, modelName: 'Words', tags: [],
  fields: Object.fromEntries(Object.entries({ word, reading, meaning, 'word audio': `[sound:${word}.mp3]` }).map(([k, value], order) => [k, { value, order }])),
})
const words = wordsOf(
  [note('大丈夫', 'だいじょうぶ', 'alright, OK'), note('大きい', 'おおきい', 'big'), note('大好き', 'だいすき', 'to love'), note('教える', 'おしえる', 'to teach'), note('考える', 'かんがえる', 'to consider'), note('これ', 'これ', 'this'), note('本', 'ほん', 'book')],
  () => ({ text: 'word', reading: 'reading', meaning: 'meaning' }),
)
const [okay, big, love, teach, think, kore, book] = words
let at = 1
const wrong = (w: (typeof words)[number], typed: string[], over: Partial<StudyEvent> = {}): StudyEvent => ({ uid: String(at), at: at++, itemId: w.id, prompt: w.prompt, mode: 'single', correct: false, wrong: typed, ...over })
const sentence = (src: string, romaji?: string, jlpt = 5): VocabEntry => {
  const { text, reading, segments } = parseFurigana(src)
  return { id: `sentence:${text}`, kind: 'sentence', text, reading, meaning: '', segments, romaji, rank: -1, jlpt, units: [] }
}

it('finds your other words with the same kanji', () => {
  const [dai, ...rest] = kanjiOf(okay, words)
  expect(dai).toMatchObject({ kanji: '大', others: [big, love] })
  expect(rest.map((k) => [k.kanji, k.others.length])).toEqual([['丈', 0], ['夫', 0]])
  expect(kanjiOf(big, words)[0].reading).toBe('おお')
  expect(kanjiOf(kore, words)).toEqual([])
  expect(kanjiIn('人々は人')).toEqual(['人'])
})

it('keeps the names of the recordings', () => {
  expect(okay.audio).toMatchObject({ word: '大丈夫.mp3' })
})

describe('answers about a word', () => {
  const answers = [
    wrong(okay, ['daijobu']), wrong(okay, ['daijobu', 'x']), wrong(big, ['daisuki']),
    wrong(teach, ['to consider'], { itemId: `${teach.id}#meaning`, mode: 'meaning' }),
    wrong(teach, ['考える'], { itemId: `${teach.id}#production`, mode: 'produce' }),
    wrong(teach, ['a whole sentence'], { itemId: `${teach.id}#listening`, mode: 'listen', prompt: '先生が教えます。' }),
    wrong(okay, [], { correct: true }),
  ]
  const index = new WordIndex(words, answers)

  it('says what it was mixed up with, from either side', () => {
    const tallies = tally(answers, index)
    expect(mixedUpWith(teach, tallies.values())).toMatchObject([{ other: { id: think.id }, mixed: 2, strength: 2 }])
    expect(mixedUpWith(love, tallies.values())).toMatchObject([{ other: { id: big.id }, mixed: 1 }])
    expect(mixedUpWith(okay, tallies.values())).toEqual([])
  })

  it('needs only the answers near a word for that', () => {
    const get = (id: string) => index.get(id)
    const all = [...answers, wrong(love, [], { itemId: `${love.id}#meaning`, mode: 'duel', correct: true, against: big.id })]
    const plain = (w: (typeof words)[number], some: StudyEvent[]) => mixedUpWith(w, tally(some, index).values()).map((m) => [m.other.id, m.mixed, m.strength])
    for (const w of words) expect(plain(w, answersNear(w, all, get))).toEqual(plain(w, all))
    expect(answersNear(book, all, get)).toEqual([])
  })

  it('lists what was answered instead, and names slips', () => {
    const get = (id: string) => index.get(id)
    expect(wrongFor(okay, answers, get)).toEqual([
      { typed: 'daijobu', skill: 'reading', times: 2, slips: ['long'] },
      { typed: 'x', skill: 'reading', times: 1, slips: [] },
    ])
    expect(wrongFor(teach, answers, get).map((w) => [w.typed, w.skill])).toEqual([['考える', 'production'], ['to consider', 'meaning']])
  })
})

describe('example sentences', () => {
  // Once for all: there are many, and a busy machine takes its time.
  beforeAll(async () => void (await loadSentences()), 60_000)

  it('finds a word in its other forms, but not in other words or readings', () => {
    expect(uses(teach, sentence('先生[せんせい]が教[おし]えます。'))).toBe(true)
    expect(uses(teach, sentence('教室[きょうしつ]です。'))).toBe(false)
    expect(uses(book, sentence('本[ほん]を読[よ]む。'))).toBe(true)
    expect(uses(book, sentence('日[に]本[ほん]です。'))).toBe(false)
    expect(uses(book, sentence('本当[ほんとう]です。'))).toBe(false)
    expect(uses(kore, sentence('これは何[なん]ですか。', 'kore wa nan desu ka'))).toBe(true)
    expect(uses(kore, sentence('これから行[い]く。', 'korekara iku'))).toBe(false)
  })

  it("doesn't take one verb for another with the same kanji", async () => {
    const [open, opened, see, high, go] = wordsOf(
      [note('開く', 'あく', 'to open'), note('開ける', 'あける', 'to open'), note('見る', 'みる', 'to see'), note('高い', 'たかい', 'high'), note('行く', 'いく', 'to go')],
      () => ({ text: 'word', reading: 'reading', meaning: 'meaning' }),
    )
    for (const s of ['ドアが開[あ]く。', 'ドアが開[あ]いた。', '開[あ]かない。']) expect(uses(open, sentence(s)), s).toBe(true)
    expect(uses(open, sentence('ドアを開[あ]けて。'))).toBe(false)
    expect(uses(opened, sentence('ドアを開[あ]けて。'))).toBe(true)
    for (const s of ['見[み]た。', '見[み]ます。', '見[み]ません。', '見[み]ない。', '見[み]て。']) expect(uses(see, sentence(s)), s).toBe(true)
    for (const s of ['見[み]せて。', '見[み]える。', '見[み]つけた。']) expect(uses(see, sentence(s)), s).toBe(false)
    expect(uses(high, sentence('高[たか]くない。'))).toBe(true)
    expect(uses(go, sentence('行[い]った。'))).toBe(true)
    for (const s of examplesFor(open, await loadSentences(), new Set(), 50)) expect(s.text).not.toMatch(/開け/)
  })

  it("doesn't take a verb for a noun, or a longer verb for a shorter one", async () => {
    const [errand, difference, fall, fond, few, use] = wordsOf(
      [note('使い', 'つかい', 'errand'), note('違い', 'ちがい', 'difference'), note('落ちる', 'おちる', 'to fall'), note('大好き', 'だいすき', 'to love'), note('少し', 'すこし', 'a little'), note('使う', 'つかう', 'to use')],
      () => ({ text: 'word', reading: 'reading', meaning: 'meaning' }),
    )
    const takes = (w: (typeof words)[number], ...some: string[]) => { for (const s of some) expect(uses(w, sentence(s)), s).toBe(true) }
    const leaves = (w: (typeof words)[number], ...some: string[]) => { for (const s of some) expect(uses(w, sentence(s)), s).toBe(false) }
    leaves(errand, 'それは使[つか]いません。', '使[つか]いたい。', '使[つか]いやすい。', '使[つか]い方[かた]。')
    takes(errand, 'お使[つか]いに行[い]く。', '使[つか]いだ。')
    leaves(difference, '違[ちが]います。')
    takes(difference, '違[ちが]いは何[なん]ですか。')
    leaves(fall, '落[お]ちつきな。')
    takes(fall, '落[お]ちた。', '落[お]ちません。', '落[お]ちる。')
    takes(fond, '大好[だいす]きな本[ほん]。', '大好[だいす]きです。')
    takes(few, '少[すこ]し高[たか]い。')
    takes(use, '使[つか]いません。', '使[つか]って。')
    const all = await loadSentences()
    for (const [w, no] of [[errand, /使い(ま|た)/], [difference, /違いま/], [fall, /落ちつ/]] as const)
      for (const s of examplesFor(w, all, new Set(), 50)) expect(s.text).not.toMatch(no)
  })

  it('finds a word whose card has furigana for each kanji', () => {
    const [split] = wordsOf([{ noteId: 99, modelName: 'W', tags: [], fields: { furigana: { value: '大[だい] 丈[じょう] 夫[ぶ]', order: 0 } } }], () => ({ furigana: 'furigana' }))
    expect(split.segments).toHaveLength(3)
    expect(uses(split, sentence('大丈夫[だいじょうぶ]だよ。'))).toBe(true)
  })

  it('puts sentences you can read first', () => {
    const hard = sentence('難[むずか]しい本[ほん]だ。')
    const easy = sentence('本[ほん]が大[おお]きい。')
    expect(examplesFor(book, [hard, easy], new Set('大本'), 1)).toEqual([easy])
  })

  it('has some for ordinary words', async () => {
    const all = await loadSentences()
    const known = new Set(words.flatMap((w) => kanjiIn(w.prompt)))
    for (const w of words) expect(examplesFor(w, all, known).length, w.prompt).toBeGreaterThan(0)
  })
})
