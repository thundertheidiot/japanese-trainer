import type { RawToken } from './tokenizer.ts'
import type { StoryPiece, StudyWord } from './types.ts'

/** Which words of a sentence the learner knows, going by IPADIC's tokens and their Anki cards. */

const KANA = /^[ぁ-ゖァ-ヺー]+$/u
const HAN = /[\p{Script=Han}々〆ヶ]/u
const hiragana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
const isEnding = (t: RawToken) => t.pos === '助詞' || t.pos === '助動詞'
const isMark = (t: RawToken) => t.pos === '記号'

/** One word, usually written in kana, that cards and stories may spell differently. */
const SAME = [
  ['いい', '良い', 'よい'], ['ください', '下さい'], ['できる', '出来る'], ['ない', '無い'], ['ある', '有る', '在る'], ['いる', '居る'],
  ['もらう', '貰う'], ['また', '又'], ['ありがとう', '有難う', '有り難う'], ['こと', '事'], ['とき', '時'], ['もの', '物'],
]
/** Verbs that look like "can do" forms (話す → 話せる) but are words of their own. */
const NOT_POTENTIAL = new Set(
  '開ける 付ける 届ける 立てる 建てる 進める 続ける 入れる 育てる 並べる 向ける 片付ける 売れる 切れる 割れる 折れる 取れる 焼ける 解ける 抜ける 破れる 知れる 休める 沈める 込める 縮める 浮かべる 傾ける 近づける 欠ける 整える 揃える 叶える 違える 痛める 空ける あける つける とどける たてる すすめる つづける いれる そだてる ならべる むける かたづける'.split(' '),
)
const GODAN: Record<string, string> = { え: 'う', け: 'く', げ: 'ぐ', せ: 'す', て: 'つ', ね: 'ぬ', べ: 'ぶ', め: 'む', れ: 'る' }
/** Verbs that only add to the one before them: 食べて[いる], 食べ[すぎる]. */
const HELPERS = new Set(['いる', 'ある', 'しまう', 'てる', 'ちゃう', 'じゃう', 'とく', 'どく', 'なさる', 'くださる', 'いただく', 'すぎる', '過ぎる'])
const POLITE = new Set(['する', 'ます', 'ござる', 'です', 'だ', 'た'])
/** Readings the tokenizer gets wrong. */
const READINGS: [RegExp, string][] = [
  [/(?<!\p{Script=Han})一人/gu, 'ひとり'], [/(?<!\p{Script=Han})二人/gu, 'ふたり'], [/日本人/gu, 'にほんじん'], [/日本(?![人語])/gu, 'にほん'],
]
const INTERJECTION = /^[あえおうわねへほはふぁぇっー]+$/

/** "行[い]く" → plain text and where each reading goes. Spaces and stray brackets are dropped. */
export function parseMarkup(ja: string): { text: string; rubies: Ruby[] } {
  let text = ''
  const rubies: Ruby[] = []
  const add = (s: string) => (text += s.replace(/\[[^\]]*\]|[[\]]/g, ''))
  let last = 0
  const src = ja.replace(/\s+/g, '')
  for (const m of src.matchAll(/([^ぁ-ゖァ-ヺー[\]\p{P}\p{S}]+)\[([ぁ-ゖァ-ヺー]+)\]/gu)) {
    add(src.slice(last, m.index))
    rubies.push({ from: text.length, to: text.length + m[1].length, reading: m[2] })
    text += m[1]
    last = m.index + m[0].length
  }
  add(src.slice(last))
  return { text, rubies }
}
interface Ruby {
  from: number
  to: number
  reading: string
}

/** Lines the reading up with the kanji: 食べ物/たべもの → た over 食, もの over 物. */
function align(text: string, reading: string, at: number): Ruby[] {
  const runs = text.split(/([ぁ-ゖァ-ヺー]+)/u).filter(Boolean)
  const m = new RegExp(`^${runs.map((r) => (KANA.test(r) ? hiragana(r) : '(.+?)')).join('')}$`, 'u').exec(reading)
  if (!m) return [{ from: at, to: at + text.length, reading }]
  let group = 1
  return runs.flatMap((r) => {
    const from = at
    at += r.length
    return KANA.test(r) ? [] : [{ from, to: at, reading: m[group++] }]
  })
}

/** 行っ, いっ, 行く → いく */
function baseReading(t: RawToken, reading: string): string {
  if (t.base === '来る') return 'くる'
  let same = 0
  while (same < t.text.length && t.text[same] === t.base[same]) same++
  const ending = hiragana(t.text.slice(same))
  if (!reading.endsWith(ending)) return reading
  return reading.slice(0, reading.length - ending.length) + hiragana(t.base.slice(same))
}

/** Dictionary forms under which a card may have this token's word, most literal first. */
function forms(t: RawToken): string[] {
  const out = [t.base, t.text]
  if (t.pos === '副詞' || t.pos === '名詞') out.push(t.text.replace(/(?<=\p{Script=Han}.*)く$/u, 'い')) // 早く
  if (t.pos === '連体詞') out.push(t.text.replace(/な$/, 'い')) // 大きな
  const potential = t.pos === '動詞' && !NOT_POTENTIAL.has(t.base) && /^(.+)([えけげせてねべめれ])る$/.exec(t.base)
  if (potential) out.push(potential[1] + GODAN[potential[2]])
  return out.flatMap((f) => (/^[おご御]\p{Script=Han}/u.test(f) ? [f, f.slice(1)] : [f]))
}

/** Between the readings of a card that has several. */
const SEPARATOR = /[\s、・,;；／/]+/

/** Looks words up among cards. */
export class Lexicon {
  #texts = new Map<string, StudyWord[]>()
  #readings = new Map<string, StudyWord[]>()

  /** `tokens` are those of each card's text. */
  constructor(cards: StudyWord[], tokens: RawToken[][]) {
    cards.forEach((card, i) => {
      const add = (map: Map<string, StudyWord[]>, key: string) => {
        const have = map.get(key)
        if (!have) map.set(key, [card])
        else if (!have.includes(card)) have.push(card)
      }
      const spellings = [card.text]
      const readings = card.reading.split(SEPARATOR)
      const t = tokens[i] ?? []
      if (t.length === 1) spellings.push(t[0].base)
      // お願いします and ありがとうございます are お願い and ありがとう made polite.
      let core = t.length
      while (core > 0 && POLITE.has(t[core - 1].base)) core--
      if (core && core < t.length) {
        spellings.push(t.slice(0, core).map((x) => x.text).join(''))
        readings.push(t.slice(0, core).map((x) => x.reading).join(''))
      }
      if (/^[おご御]\p{Script=Han}/u.test(card.text)) spellings.push(card.text.slice(1))
      for (const s of spellings.filter(Boolean)) for (const same of SAME.find((g) => g.includes(s)) ?? [s]) add(this.#texts, same)
      for (const r of readings.filter(Boolean)) add(this.#readings, hiragana(r))
    })
  }

  /** Cards for a spelling; a kana spelling also finds words normally written in kanji. */
  find(form: string, reading = '', exactly = false): StudyWord[] {
    const cards = this.#texts.get(form) ?? (KANA.test(form) ? this.#readings.get(hiragana(form)) : undefined) ?? []
    // 方 is ほう or かた: take the right one when it can be told.
    const exact = cards.filter((c) => c.reading.split(SEPARATOR).some((r) => hiragana(r) === reading))
    return exact.length || exactly ? exact : cards
  }

  /** Cards for one token; `exactly`: only those read this way. */
  word(t: RawToken, reading: string, exactly = false): StudyWord[] {
    for (const f of forms(t)) {
      const cards = this.find(f, reading, exactly)
      if (cards.length) return cards
    }
    // 友だち and 友達: the same reading and a kanji in common.
    const alike = (this.#readings.get(reading) ?? []).filter((c) => [...t.base].some((x) => HAN.test(x) && c.text.includes(x)))
    if (alike.length) return alike
    // 日本人 and 中国人 when 日本 or 中国 and 人 are known.
    const m = /^(.{2,})([人語])$/u.exec(t.text)
    if (m && t.pos === '名詞' && this.find(m[1]).length && this.find(m[2]).length) return [...this.find(m[1]), ...this.find(m[2])]
    return []
  }
}

/** Not counted as vocabulary: endings, helper verbs, numbers and the like. */
function isGrammar(t: RawToken, prev: RawToken | undefined): boolean {
  const kana = KANA.test(t.text)
  switch (t.pos) {
    case '助詞':
    case '助動詞':
    case '記号':
      return true
    case 'フィラー':
    case '感動詞':
      return INTERJECTION.test(t.text)
    case '接続詞':
      return ['じゃ', 'じゃあ', 'では'].includes(t.text)
    case '接頭詞':
      return ['お', 'ご', '御'].includes(t.text)
    case '動詞':
      if (t.detail === '接尾') return true
      // かもしれない
      if (t.base === 'しれる' && prev?.text === 'かも') return true
      if (t.detail === '非自立') return HELPERS.has(t.base) || (prev?.pos === '助詞' && prev.detail === '接続助詞')
      // 勉強する, 読んだりする
      return t.base === 'する' && (prev?.detail === 'サ変接続' || (/^[ただ]り$/.test(prev?.text ?? '') && prev?.pos === '助詞'))
    case '形容詞':
      return t.detail !== '自立'
    case '名詞':
      if (t.detail === '数') return !['何', '幾'].includes(t.text)
      if (t.detail === '特殊' || t.detail2 === '助動詞語幹') return true
      if (t.detail === '接尾') return t.detail2 === '人名' || t.detail2 === '特殊' || ['たち', '達'].includes(t.text)
      // 寝た方がいい, but not この方
      if (t.detail === '非自立' && /^(方|ほう)$/.test(t.text)) return prev?.pos === '助動詞'
      if (t.detail === '非自立') return kana && ['の', 'ん', 'こと', 'みたい', 'つもり', 'はず', 'ため'].includes(t.text)
      return /^[一二三四五六七八九]つ$/.test(t.text)
  }
  return false
}

const MAX_SPAN = 6

/** Groups a line's tokens into words, says which are known, and gives every kanji a reading. */
export function splitLine(ja: string, tokens: RawToken[], studied: Lexicon, upcoming: Lexicon, names: Set<string>): StoryPiece[] {
  const { rubies: given } = parseMarkup(ja)
  const starts = [0]
  for (const t of tokens) starts.push(starts.at(-1)! + t.text.length)
  const inToken = (r: Ruby, i: number) => r.from < starts[i + 1] && r.to > starts[i]
  const line = tokens.map((t) => t.text).join('')

  // The AI's furigana, with the tokenizer filling in what it left out.
  const rubies = [...given]
  for (const [word, reading] of READINGS)
    for (const m of line.matchAll(word)) {
      const r = { from: m.index, to: m.index + m[0].length, reading }
      if (!rubies.some((x) => x.from < r.to && x.to > r.from)) rubies.push(r)
    }
  const sure = [...rubies]
  tokens.forEach((t, i) => {
    if (t.reading && HAN.test(t.text) && !sure.some((r) => inToken(r, i))) rubies.push(...align(t.text, hiragana(t.reading), starts[i]))
  })
  rubies.sort((a, b) => a.from - b.from)

  const cut = (from: number, to: number): StoryPiece['segments'] => {
    const out: StoryPiece['segments'] = []
    let at = from
    for (const r of rubies) {
      if (r.from < at || r.to > to) continue
      if (r.from > at) out.push({ text: line.slice(at, r.from) })
      out.push({ text: line.slice(r.from, r.to), ruby: r.reading })
      at = r.to
    }
    if (at < to) out.push({ text: line.slice(at, to) })
    return out
  }
  const readings = tokens.map((t, i) => baseReading(t, hiragana(cut(starts[i], starts[i + 1]).map((s) => s.ruby ?? s.text).join(''))))

  type Group = Omit<StoryPiece, 'segments'>
  const groups: Group[] = []

  /** The longest run of tokens from `i` that is one card: 気をつける, お願いします. */
  function phrase(i: number, lexicon: Lexicon): Group | null {
    if (isEnding(tokens[i])) return null
    for (let to = Math.min(tokens.length, i + MAX_SPAN); to > i + 1; to--) {
      const run = tokens.slice(i, to)
      if (run.some((t) => isMark(t) || names.has(t.text))) continue
      const start = run.slice(0, -1).map((t) => t.text).join('')
      for (const base of [start + run.at(-1)!.base, start + run.at(-1)!.text]) {
        // A short kana run is more likely two words: と+し isn't 年.
        // 一日 with furigana is いちにち or ついたち, whichever card there is.
        const spelled = given.find((r) => r.from === starts[i] && r.to === starts[to])?.reading
        const cards = KANA.test(base) && base.length < 4 ? [] : lexicon.find(base, hiragana(spelled ?? ''), !!spelled)
        if (cards.length) return { kind: 'known', base, reading: cards[0].reading, cards: cards.map((c) => c.id), from: i, to }
      }
    }
    return null
  }

  function word(i: number): Group {
    const t = tokens[i]
    const group = (kind: StoryPiece['kind'], cards: StudyWord[] = []): Group =>
      ({ kind, base: t.base, reading: readings[i], cards: cards.map((c) => c.id), from: i, to: i + 1 })
    if (names.has(t.text)) return group('name')
    if (isGrammar(t, tokens[i - 1])) return group('grammar')
    // 方 may be studied as ほう and coming up as かた: the reading decides, whichever list it's on.
    const exact = studied.word(t, readings[i], true)
    if (exact.length) return group('known', exact)
    const next = upcoming.word(t, readings[i], true)
    if (next.length) return group('new', next)
    // A noun with furigana that no card has is another word. Elsewhere the reading is less certain.
    const spelledOut = t.pos === '名詞' && !['接尾', '数'].includes(t.detail) && t.base !== '日本' && /^\p{Script=Han}+$/u.test(t.text) && given.some((r) => r.from === starts[i] && r.to === starts[i + 1])
    if (spelledOut) return group('new')
    const mine = studied.word(t, readings[i])
    return mine.length ? group('known', mine) : group('new', upcoming.word(t, readings[i]))
  }

  for (let i = 0; i < tokens.length; i = groups.at(-1)!.to) {
    const next = phrase(i, upcoming)
    const g = phrase(i, studied) ?? (next && { ...next, kind: 'new' as const }) ?? word(i)
    const prev = groups.at(-1)
    // 三人 and 2時 are read as one; the counter is what there is to know.
    const counted = tokens[g.from].detail2 === '助数詞' && prev && prev.to === g.from && tokens[prev.to - 1].detail === '数'
    // So is a reading over several tokens, as in 一昨日[おととい].
    const shared = prev && rubies.some((r) => r.from < starts[g.from] && r.to > starts[g.from])
    if (prev && (counted || shared)) {
      const isNew = prev.kind === 'new' || g.kind === 'new'
      if (shared) prev.base = cut(starts[prev.from], starts[g.from]).map((s) => s.text).join('') + g.base
      else prev.base = prev.kind === 'known' ? tokens[prev.from].base + g.base : g.base
      prev.reading = shared ? '' : g.reading
      prev.cards = [...new Set([...prev.cards, ...g.cards])]
      prev.kind = isNew ? 'new' : prev.kind === 'known' || g.kind === 'known' ? 'known' : g.kind
      prev.to = g.to
    } else groups.push(g)
  }
  return groups.map((g) => {
    const segments = cut(starts[g.from], starts[g.to])
    return { ...g, reading: g.reading || segments.map((s) => s.ruby ?? s.text).join(''), segments }
  })
}

/** Different new words in a line. */
export const newWords = (pieces: StoryPiece[]): string[] => [...new Set(pieces.filter((p) => p.kind === 'new').map((p) => p.base))]
