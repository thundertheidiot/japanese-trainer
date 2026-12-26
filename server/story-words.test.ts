import { beforeAll, describe, expect, it } from 'vitest'
import { Lexicon, newWords, parseMarkup, splitLine } from './story-words.ts'
import { tokenize, type RawToken } from './tokenizer.ts'
import type { StoryPiece, StudyWord } from './types.ts'

const card = (text: string, reading = text, meaning = ''): StudyWord => ({ id: `${text}|${reading}`, text, reading, meaning })
const STUDIED = [
  card('私', 'わたし'), card('人', 'ひと'), card('人', 'じん'), card('日本', 'にほん'), card('本', 'ほん'), card('何', 'なに・なん'), card('いい'),
  card('いる'), card('無い', 'ない'), card('ください'), card('出来る', 'できる'), card('お願いします', 'おねがいします'), card('ありがとうございます'),
  card('気をつける', 'きをつける'), card('話す', 'はなす'), card('来る', 'くる'), card('友達', 'ともだち'), card('大きい', 'おおきい'), card('年', 'とし'),
  card('歯', 'は'), card('方', 'ほう'), card('方', 'かた'), card('食べる', 'たべる'), card('勉強', 'べんきょう'), card('お茶', 'おちゃ'), card('開く', 'あく'),
]
const UPCOMING = [card('犬', 'いぬ')]

/** Every test's lines, so the dictionary is loaded once. */
const LINES = [
  'お願[ねが]いします。', 'お願いしました。', 'ありがとう!', 'ありがとうございました。', '日本語ができます。', '本が出来る。', '良い本だ。', '時間がない。',
  '本をください。', '本を下さい。', 'じゃ、また。', '本って何ですか?', '気をつけて!', '日本人が話せます。', '開けて。', '友だちと来た。', '友達とした。',
  '大きな本', '三人で来ました。', '三回来た。', '1つください。二つください。', '私は食べている。', '食べすぎてしまったかもしれない。', '食べ始める。',
  'あの方[かた]は?', '本の方[ほう]', '勉強した。', '茶をください。', 'ミドリさんは犬だ。', 'えっ、本当?', '一昨日[おととい]来た。', '私[わたし] は [x] 来[き]た。',
  '友達が来た方がいい。', '来るつもりだ。', '友達は来るはずです。', '勉強するために来た。', '食べたり話したりする。',
  '一人で日本に来た。', '本が無くなかった。', '犬と犬と猫',
] as const
let tokens: RawToken[][]
let studied: Lexicon
let upcoming: Lexicon

beforeAll(async () => {
  const all = await tokenize([...LINES.map((l) => parseMarkup(l).text), ...STUDIED.map((c) => c.text), ...UPCOMING.map((c) => c.text)])
  tokens = all.slice(0, LINES.length)
  studied = new Lexicon(STUDIED, all.slice(LINES.length))
  upcoming = new Lexicon(UPCOMING, all.slice(LINES.length + STUDIED.length))
})
const split = (line: (typeof LINES)[number]) => splitLine(line, tokens[LINES.indexOf(line)], studied, upcoming, new Set(['ミドリ']))
const fresh = (line: (typeof LINES)[number]) => newWords(split(line))
const show = (p: StoryPiece) => p.segments.map((s) => (s.ruby ? `${s.text}[${s.ruby}]` : s.text)).join('')

describe('what counts as known', () => {
  it("doesn't take the words that make up grammar for vocabulary", () => {
    for (const line of ['友達が来た方がいい。', '来るつもりだ。', '友達は来るはずです。', '勉強するために来た。', '食べたり話したりする。'] as const) expect(fresh(line), line).toEqual([])
  })

  it('knows words by their dictionary form, however they are inflected', () => {
    expect(fresh('私は食べている。')).toEqual([])
    expect(fresh('勉強した。')).toEqual([])
    expect(fresh('日本人が話せます。')).toEqual([]) // can speak
    expect(fresh('本が無くなかった。')).toEqual([])
    expect(fresh('大きな本')).toEqual([])
  })

  it('knows them in kana, or in kanji the card does not use', () => {
    expect(fresh('日本語ができます。')).toEqual(['日本語'])
    expect(fresh('本が出来る。')).toEqual([])
    expect(fresh('良い本だ。')).toEqual([])
    expect(fresh('時間がない。')).toEqual(['時間'])
    expect(fresh('本をください。')).toEqual([])
    expect(fresh('本を下さい。')).toEqual([])
    expect(fresh('友だちと来た。')).toEqual([])
    expect(fresh('茶をください。')).toEqual([])
  })

  it('knows cards that are several tokens long, politer or plainer', () => {
    expect(split('お願[ねが]いします。')[0]).toMatchObject({ kind: 'known', from: 0, to: 3, cards: ['お願いします|おねがいします'] })
    for (const line of ['お願いしました。', 'ありがとう!', 'ありがとうございました。', '気をつけて!'] as const) expect(fresh(line)).toEqual([])
  })

  it("doesn't take particles or short kana runs for words that sound the same", () => {
    // と + し(た) is not 年, and は is not 歯.
    expect(split('友達とした。').map((p) => p.cards).flat()).toEqual(['友達|ともだち'])
    expect(split('私は食べている。')[1]).toMatchObject({ kind: 'grammar', cards: [] })
    expect(fresh('開けて。')).toEqual(['開ける'])
  })

  it('leaves out endings, helper verbs, numbers, marks and names, but not what else hangs on', () => {
    expect(fresh('食べすぎてしまったかもしれない。')).toEqual([])
    expect(fresh('食べ始める。')).toEqual(['始める'])
    expect(fresh('じゃ、また。')).toEqual(['また'])
    expect(fresh('本って何ですか?')).toEqual([])
    expect(fresh('1つください。二つください。')).toEqual([])
    expect(fresh('えっ、本当?')).toEqual(['本当'])
    expect(split('ミドリさんは犬だ。')[0].kind).toBe('name')
  })

  it('goes by the counter for numbers', () => {
    expect(split('三人で来ました。')[0]).toMatchObject({ kind: 'known', base: '人' })
    expect(fresh('三回来た。')).toEqual(['回'])
  })

  it('marks upcoming cards as new, and counts a repeated word once', () => {
    expect(split('ミドリさんは犬だ。')[3]).toMatchObject({ kind: 'new', cards: ['犬|いぬ'] })
    expect(fresh('犬と犬と猫')).toEqual(['犬', '猫'])
  })
})

describe('readings', () => {
  it('uses the AI\'s furigana, and fills in what is missing', () => {
    expect(split('私は食べている。').map(show)).toEqual(['私[わたし]', 'は', '食[た]べ', 'て', 'いる', '。'])
    expect(split('一人で日本に来た。').map(show).join('')).toBe('一人[ひとり]で日本[にほん]に来[き]た。')
    expect(split('私は食べている。')[2].reading).toBe('たべる')
  })

  it('tells words apart by them', () => {
    expect(split('あの方[かた]は?')[1].cards).toEqual(['方|かた'])
    expect(split('本の方[ほう]')[2].cards).toEqual(['方|ほう'])
  })

  it('keeps a reading over several tokens in one piece', () => {
    expect(show(split('一昨日[おととい]来た。')[0])).toBe('一昨日[おととい]')
  })

  it('survives odd markup', () => {
    expect(split('私[わたし] は [x] 来[き]た。').map(show).join('')).toBe('私[わたし]は来[き]た。')
  })
})

it('goes by the reading when two words are written alike', async () => {
  const [line, word] = await tokenize(['この方は先生です。', '方'])
  const [hou, kata] = [card('方', 'ほう'), card('方', 'かた')]
  const kind = (ja: string, mine: StudyWord[], next: StudyWord[]) => {
    const p = splitLine(ja, line, new Lexicon(mine, mine.map(() => word)), new Lexicon(next, next.map(() => word)), new Set()).find((x) => x.base === '方')!
    return [p.kind, ...p.cards]
  }
  expect(kind('この方[かた]は先生[せんせい]です。', [hou], [kata])).toEqual(['new', kata.id])
  expect(kind('この方[かた]は先生[せんせい]です。', [hou], [])).toEqual(['new'])
  expect(kind('この方[かた]は先生[せんせい]です。', [hou, kata], [])).toEqual(['known', kata.id])
})

it('goes by the reading for words of several pieces, too', async () => {
  const [line, word] = await tokenize(['一日です。', '一日'])
  const [day, first] = [card('一日', 'いちにち'), card('一日', 'ついたち')]
  const cards = (ja: string) => splitLine(ja, line, new Lexicon([day], [word]), new Lexicon([first], [word]), new Set())[0]
  expect(cards('一日[ついたち]です。')).toMatchObject({ kind: 'new', cards: [first.id] })
  expect(cards('一日[いちにち]です。')).toMatchObject({ kind: 'known', cards: [day.id] })
})
