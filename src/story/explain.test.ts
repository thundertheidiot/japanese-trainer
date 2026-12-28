import { describe, expect, it } from 'vitest'
import { findGrammar } from '../../server/grammar'
import type { StoryLine, StoryPiece } from '../../server/types'
import { breakDown, chunks, dictionaryForm, notesFor, textOf } from './explain'

/** "text pos detail kind" per token, one piece each. */
function line(tokens: string[], grammar: StoryLine['grammar'] = []): StoryLine {
  const parts = tokens.map((t) => t.split(' '))
  return {
    speaker: '', ja: '', en: '', newWords: 0, grammar,
    tokens: parts.map(([text, pos, detail, , base = text]) => ({ text, base, pos, detail, reading: '' })),
    pieces: parts.map(([text, , , kind], i): StoryPiece => ({ segments: [{ text }], kind: kind as StoryPiece['kind'], base: text, reading: text, cards: [], from: i, to: i + 1 })),
  }
}
const texts = (l: StoryLine) => chunks(l).map((c) => c.pieces.map(textOf).join(''))

const EATING = line(
  ['私 名詞 代名詞 known', 'は 助詞 係助詞 grammar', 'お 接頭詞 名詞接続 grammar', '茶 名詞 一般 new', 'を 助詞 格助詞 grammar', '飲ん 動詞 自立 known 飲む', 'で 助詞 接続助詞 grammar', 'い 動詞 非自立 grammar いる', 'ます 助動詞 * grammar', '。 記号 句点 grammar'],
  [{ id: 'te-iru', from: 6, to: 8 }, { id: 'masu', from: 8, to: 9 }],
)

describe('chunks', () => {
  it('keeps endings with their word and particles apart', () => {
    expect(texts(EATING)).toEqual(['私', 'は', 'お茶', 'を', '飲んでいます', '。'])
  })

  it('does not take the で of a place for an ending', () => {
    expect(texts(line(['店 名詞 一般 known', 'で 助詞 格助詞 grammar', 'です 助動詞 * grammar']))).toEqual(['店', 'で', 'です'])
  })
})

it('looks up the plain form of a verb, and a polite word whole', () => {
  const l = { ...EATING, pieces: EATING.pieces.map((p) => ({ ...p, base: EATING.tokens[p.from].base })) }
  const [, , tea, , drinking] = chunks(l)
  expect([tea, drinking].map((c) => dictionaryForm(l, c))).toEqual(['お茶', '飲む'])
})

describe('explanations', () => {
  it('takes でしょう as one and tells the two jobs of の apart', () => {
    const l = line(['私 名詞 代名詞 known', 'の 助詞 連体化 grammar', '本 名詞 一般 known', 'でしょ 助動詞 * grammar です', 'う 助動詞 * grammar'])
    expect(breakDown(l).map((r) => ('note' in r ? [r.text, r.note?.short] : r.text))).toEqual(['私', ['の', "links two nouns, like 's"], '本', ['でしょう', 'probably, I suppose']])
    expect(notesFor(l, chunks(l)[2]).map((n) => n.name)).toEqual(['でしょ'])
    const asks = line(['誰 名詞 代名詞 known', 'の 名詞 非自立 grammar', 'です 助動詞 * grammar'])
    expect(notesFor(asks, chunks(asks)[1])[0].short).toContain('explains')
  })

  it('tells what a tapped word is part of', () => {
    const [, wa, , , drinking] = chunks(EATING)
    expect(notesFor(EATING, drinking).map((n) => n.name)).toEqual(['〜ます', '〜ている'])
    expect(notesFor(EATING, wa)).toEqual([{ name: 'は', short: 'marks the topic' }])
  })

  it('labels plain form with the verb in the tapped chunk', () => {
    const l = line(['動く 動詞 自立 known', 'よ 助詞 終助詞 grammar', '。 記号 句点 grammar', '読む 動詞 自立 known', '。 記号 句点 grammar'])
    l.grammar = findGrammar(l.tokens)
    const [move, , , read] = chunks(l)
    expect(notesFor(l, move).map((n) => n.name)).toEqual(['plain form (動く)'])
    expect(notesFor(l, read).map((n) => n.name)).toEqual(['plain form (読む)'])
  })

  it('takes a line apart, with every piece accounted for', () => {
    const rows = breakDown(EATING)
    expect(rows.map((r) => r.text)).toEqual(['私', 'は', 'お', '茶', 'を', '飲ん', 'でい', 'ます'])
    expect(rows.map((r) => ('note' in r ? r.note?.name : 'word'))).toEqual(['word', 'は', 'お', 'word', 'を', 'word', '〜ている', '〜ます'])
  })
})
