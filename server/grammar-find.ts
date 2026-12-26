/**
 * Finds grammar points in kuromoji (IPADIC) output. Import it through grammar.ts.
 *
 * It would rather miss a use than name the wrong one: a learner is taught and quizzed on what it
 * says. So where IPADIC can't tell two uses apart, the rules want a neighbour that settles it.
 */

import { ALONG, BE_THERE, CAN, CAN_RARERU, CLOCK, ERRAND, GO, LANGUAGE, LIKED, MEANS, NEEDED, NOT_CAN, NOT_DESCRIBED, PERSON, PLACE, PLACE_END, SKILL, SPOT, STAY, TIME, TOGETHER, TO_PERSON, TRAVEL, VEHICLE } from './grammar-words.ts'

/** A kuromoji token: surface_form, basic_form, pos, pos_detail_1, reading. */
export interface Token {
  text: string
  base: string
  pos: string
  detail: string
  /** Katakana, '' if unknown. */
  reading: string
}

/** `to` is exclusive. */
export interface Found {
  id: string
  from: number
  to: number
}

/** Given a position, returns the range of the point starting there, if any. */
type Rule = (t: Token[], i: number) => [from: number, to: number] | null

export const NONE: Token = { text: '', base: '', pos: '', detail: '', reading: '' }
/** The token at `i`, or an empty one past either end. */
export const at = (t: Token[], i: number): Token => t[i] ?? NONE

// ---- What a token is ----

export const isVerb = (k: Token) => k.pos === '動詞'
const isNoun = (k: Token) => k.pos === '名詞'
const isAdj = (k: Token) => k.pos === '形容詞'
const isCase = (k: Token, text: string) => k.pos === '助詞' && k.detail === '格助詞' && k.text === text
const isJoin = (k: Token, text: string) => k.pos === '助詞' && k.detail === '接続助詞' && k.text === text
/** End of a sentence or of a quote, or a comma. */
const isBreak = (k: Token) => k === NONE || k.pos === '記号'
const isEnd = (k: Token) => k === NONE || (k.pos === '記号' && k.text !== '、' && k.text !== ',')
const isTe = (k: Token) => isJoin(k, 'て') || isJoin(k, 'で')
const isKa = (k: Token) => k.pos === '助詞' && k.text === 'か'
/** ない as an ending. The 無い of 時間がない is an adjective. */
const isNai = (k: Token) => k.pos === '助動詞' && k.base === 'ない'
const isMasu = (k: Token) => k.pos === '助動詞' && k.base === 'ます'
/** た, or the だ of 読んだ, which IPADIC doesn't tell from the だ of 本だ. */
const isTa = (t: Token[], i: number) => {
  const k = at(t, i)
  return k.pos === '助動詞' && (k.text === 'た' || (k.text === 'だ' && isVerb(at(t, i - 1))))
}
/** A noun that means something by itself: not the こと, の, よう and そう that build other patterns. */
const isFullNoun = (k: Token) => isNoun(k) && !['非自立', '特殊', '接続詞的', '動詞非自立的'].includes(k.detail) && !/^(そう|みたい|為|ため)$/.test(k.text)
/** The word before a です, だ or じゃない that says what something is. */
const isNamed = (k: Token) => isFullNoun(k) || (k.pos === '副詞' && /^(そう|どう)$/.test(k.text))

export const isPerson = (k: Token) =>
  PERSON.has(k.text) || (k.detail === '接尾' && /^(さん|ちゃん|君|くん|たち|達|様|さま|先生)$/.test(k.text))
export const isPlace = (t: Token[], i: number) => {
  const k = at(t, i)
  return PLACE.has(k.text) || (isNoun(k) && PLACE_END.test(at(t, i).detail === '接尾' ? at(t, i - 1).text + k.text : k.text)) || (SPOT.has(k.text) && at(t, i - 1).text === 'の')
}

/** The verb a particle at `i` belongs to: the next one before the sentence turns to something else. */
export function verbAfter(t: Token[], i: number): number {
  for (let j = i + 1; j < t.length; j++) {
    const k = t[j]
    if (k.pos === '記号') return -1
    if (isVerb(k)) {
      // The する of 電話する and 勉強をする: the noun says more.
      if (k.base === 'する' && at(t, j - 1).detail === 'サ変接続' && j - 1 > i) return j - 1
      if (k.base === 'する' && at(t, j - 1).text === 'を' && at(t, j - 2).detail === 'サ変接続' && j - 2 > i) return j - 2
      return j
    }
    if (isAdj(k) || k.pos === '助動詞' || k.pos === '接続詞' || (k.pos === '助詞' && k.detail === '接続助詞')) return -1
  }
  return -1
}
const verbOf = (t: Token[], i: number) => at(t, verbAfter(t, i)).base
/** 言われる, 話せる(られる), 言わせる: the roles aren't the usual ones. */
const isPassive = (t: Token[], i: number) => at(t, i + 1).detail === '接尾' && isVerb(at(t, i + 1))

/** じゃ or では before a "not": the position after it, or 0. */
function afterJa(t: Token[], i: number): number {
  if (at(t, i).text === 'じゃ' && at(t, i).pos === '助詞') return i + 1
  return at(t, i).text === 'で' && at(t, i + 1).text === 'は' ? i + 2 : 0
}
/** ない, or あり+ませ+ん: the position after it, or 0. */
function afterNot(t: Token[], i: number): number {
  if (isNai(at(t, i)) && at(t, i).text === 'ない') return i + 1
  return at(t, i).text === 'あり' && isMasu(at(t, i + 1)) && at(t, i + 2).text === 'ん' && at(t, i + 3).text !== 'でし' ? i + 3 : 0
}
/** なかっ+た, or あり+ませ+ん+でし+た. */
function afterWasNot(t: Token[], i: number): number {
  if (isNai(at(t, i)) && at(t, i).text === 'なかっ' && at(t, i + 1).text === 'た') return i + 2
  return at(t, i).text === 'あり' && at(t, i + 2).text === 'ん' && at(t, i + 3).text === 'でし' && at(t, i + 4).text === 'た' ? i + 5 : 0
}
/** 高くないですか, 行かない？ and 食べないの？ ask for agreement or invite, rather than say "not". */
const isAsked = (t: Token[], i: number) => {
  const j = /^(です|の)$/.test(at(t, i).text) ? i + 1 : i
  return isKa(at(t, j)) || /^[？?]$/.test(at(t, j).text)
}
/** ない as a plain "does not", outside 〜ないで, 〜なければならない, かもしれない and the like. */
const isPlainNot = (t: Token[], i: number) => {
  const verb = at(t, i - 1)
  if (!isVerb(verb) || /^(しれる|知れる)$/.test(verb.base) || verb.text === 'つまら' || verb.text === 'くだら') return false
  // いけない, ならない and だめ after a condition: "must" or "must not".
  if (/^(いける|なる)$/.test(verb.base) && /^(ば|は|と|ちゃ|じゃ|ても|きゃ)$/.test(at(t, i - 2).text)) return false
  return true
}
const isPolitePhrase = (t: Token[], i: number) =>
  // ございます, お願いします, いただきます, 行ってきます: set phrases, learned whole.
  /^(ござる|いただく|頂く)$/.test(at(t, i - 1).base) || /^お?願い/.test(at(t, i - 2).text) || (/^(くる|まいる)$/.test(at(t, i - 1).base) && at(t, i - 3).base === '行く' && isEnd(at(t, i + 1)))

/** Plain past or not, that can stand in front of a noun: 買った本, 食べない人, 寝ている猫. Start of its verb, or -1. */
function clauseVerb(t: Token[], i: number): number {
  let j = i
  if (isTa(t, j)) {
    j--
    if (at(t, j).text === 'なかっ' && isNai(at(t, j))) j--
  } else if (isNai(at(t, j)) && at(t, j).text === 'ない') j--
  else if (!isVerb(at(t, j)) || at(t, j).text !== at(t, j).base) return -1
  // Back over ている and 〜られる to the verb itself.
  while (isVerb(at(t, j)) && at(t, j).detail !== '自立') j -= isTe(at(t, j - 1)) ? 2 : 1
  return isVerb(at(t, j)) && at(t, j).detail === '自立' && at(t, j).base !== 'しれる' ? j : -1
}

const canBeDescribed = (k: Token) => isFullNoun(k) && k.detail !== '接尾' && k.detail !== '副詞可能' && k.detail !== '数' && !NOT_DESCRIBED.has(k.text)

const one = (ok: boolean, i: number, length = 1): [number, number] | null => (ok ? [i, i + length] : null)

const RULES: Record<string, Rule> = {
  desu: (t, i) => {
    const prev = at(t, i - 1)
    return one(at(t, i).text === 'です' && at(t, i).pos === '助動詞' && (isNamed(prev) || isAdj(prev)), i)
  },
  da: (t, i) => one(at(t, i).text === 'だ' && at(t, i).pos === '助動詞' && isNamed(at(t, i - 1)), i),
  datta: (t, i) => {
    const k = at(t, i)
    return one(k.pos === '助動詞' && (k.text === 'でし' || k.text === 'だっ') && at(t, i + 1).text === 'た' && isNamed(at(t, i - 1)), i, 2)
  },
  janai: (t, i) => {
    const to = isNamed(at(t, i - 1)) && afterNot(t, afterJa(t, i) || Infinity)
    return to && !isAsked(t, to) ? [i, to] : null
  },
  kunai: (t, i) => {
    const to = isAdj(at(t, i)) && at(t, i).text.endsWith('く') && afterNot(t, i + 1)
    return to && !isAsked(t, to) ? [i, to] : null
  },
  katta: (t, i) => one(isAdj(at(t, i)) && at(t, i).text.endsWith('かっ') && at(t, i + 1).text === 'た', i, 2),
  janakatta: (t, i) => {
    const adj = isAdj(at(t, i)) && at(t, i).text.endsWith('く')
    const to = adj ? afterWasNot(t, i + 1) : isNamed(at(t, i - 1)) && afterWasNot(t, afterJa(t, i) || Infinity)
    return to ? [i, to] : null
  },
  'i-adj': (t, i) => {
    const k = at(t, i)
    // 無い before a noun ends a longer description (時間がない人), and くない never gets here.
    return one(isAdj(k) && k.detail === '自立' && k.text === k.base && !/^(ない|無い)$/.test(k.base) && canBeDescribed(at(t, i + 1)), i)
  },
  'na-adj': (t, i) =>
    one(at(t, i).text === 'な' && at(t, i).base === 'だ' && at(t, i - 1).detail === '形容動詞語幹' && isFullNoun(at(t, i + 1)), i),

  wa: (t, i) => one(at(t, i).text === 'は' && at(t, i).detail === '係助詞' && isNoun(at(t, i - 1)), i),
  mo: (t, i) => {
    const prev = at(t, i - 1)
    // 誰も and 一つも belong to a "not"; 今も is "still"; AもBも is "both".
    if (at(t, i).text !== 'も' || at(t, i).detail !== '係助詞' || !isFullNoun(prev)) return null
    if (/^(何|誰|だれ|どこ|どれ|どちら|いつ|幾つ|いくつ|今|一つ|ひとつ|一人|ひとり|最|中|いくら|いま|少し)$/.test(prev.text)) return null
    if (prev.detail === '数' || at(t, i - 2).detail === '数' || /^(どの|どんな)$/.test(at(t, i - 2).text) || /^[何一]/.test(prev.text + at(t, i - 2).text)) return null
    // 何の話もない is "none at all", and 〜人もいる "some".
    if (/^(ない|無い|ある|いる)$/.test(at(t, i + 1).base)) return null
    return one(!t.some((k, j) => j !== i && k.text === 'も' && k.detail === '係助詞' && isNoun(at(t, j - 1))), i)
  },
  no: (t, i) => {
    const next = at(t, i + 1)
    if (at(t, i).text !== 'の' || at(t, i).detail !== '連体化' || !isNoun(at(t, i - 1))) return null
    return one((isNoun(next) && !/^(よう|ため|為|はず|せい|くせ)$/.test(next.text)) || next.pos === '接頭詞', i)
  },
  ka: (t, i) => {
    const prev = at(t, i - 1)
    // 誰か and 何か are words of their own, and 〜じゃないか isn't really asking.
    return one(isKa(at(t, i)) && isEnd(at(t, i + 1)) && prev.pos !== '記号' && prev !== NONE && prev.detail !== '代名詞' && !isNai(prev), i)
  },
  ne: (t, i) =>
    one(at(t, i).text === 'ね' && at(t, i).detail === '終助詞' && isEnd(at(t, i + 1)) && !isTe(at(t, i - 1)) && !/^(う|から|で)$/.test(at(t, i - 1).text) && i > 0 && at(t, i - 1).pos !== 'フィラー', i),
  yo: (t, i) => {
    const prev = at(t, i - 1)
    if (at(t, i).text !== 'よ' || at(t, i).detail !== '終助詞') return null
    // 行こうよ, 行ってよ and 行けよ urge; they don't tell.
    if (/^(う|な|の)$/.test(prev.text) || isTe(prev) || (isVerb(prev) && prev.text !== prev.base) || prev.base === 'くださる') return null
    return one(isEnd(at(t, i + 1)) || (at(t, i + 1).text === 'ね' && isEnd(at(t, i + 2))), i)
  },

  ga: (t, i) => {
    if (!isCase(at(t, i), 'が') || !isNoun(at(t, i - 1)) || /^(こと|はず|筈|わけ|方|ほう)$/.test(at(t, i - 1).text) || RULES['ga-suki'](t, i)) return null
    // お茶が飲みたい and 日本語が話せる: が marks what you want or can do. 話せる looks like any
    // other verb in IPADIC, so verbs that end like it have to be ones known not to be "can".
    for (let j = i + 1; j < t.length && t[j].pos !== '記号'; j++) {
      const k = t[j]
      if (LIKED.has(k.base) || k.base === 'たい' || /^(られる|れる)$/.test(k.base)) return null
      if (isVerb(k)) {
        if (couldBeCan(k.base) || at(t, j + 1).base === 'たい' || isPassive(t, j) || (at(t, j + 1).base === 'ます' && at(t, j + 2).base === 'たい')) return null
        break
      }
      if (isAdj(k)) break
    }
    return [i, i + 1]
  },
  'ga-suki': (t, i) => {
    if (!isCase(at(t, i), 'が') || !isNoun(at(t, i - 1))) return null
    let j = i + 1
    while (at(t, j).pos === '副詞' || at(t, j).text === '一番') j++
    const k = at(t, j)
    if (!LIKED.has(k.base) || k.text.startsWith('できあが')) return null
    // 彼が上手です says who is good, not at what.
    if (SKILL.has(k.base) && (isPerson(at(t, i - 1)) || at(t, i - 1).detail === '固有名詞')) return null
    // 店ができた: something new was built or made.
    if (/^(できる|出来る)$/.test(k.base) && (isTa(t, j + 1) || at(t, j + 2).text === 'た' || isTe(at(t, j + 1)))) return null
    // 好きな人 describes the next noun.
    return at(t, j + 1).text === 'な' ? null : [i, i + 1]
  },
  'aru-iru': (t, i) => {
    const k = at(t, i)
    if (!isVerb(k) || k.detail !== '自立' || !/^(ある|いる|有る|居る)$/.test(k.base)) return null
    if (at(t, i - 1).text.endsWith('く') || afterJa(t, i - 1) || afterJa(t, i - 2)) return null
    // いつから splits as い+つ. 友達にあった may be 会った, "met".
    if ((k.text === 'い' && at(t, i + 1).text === 'つ') || (k.text === 'あっ' && at(t, i - 1).text === 'に' && !isPlace(t, i - 2))) return null
    // ある種 and ある日 are "a certain".
    if (k.text === 'ある' && isNoun(at(t, i + 1)) && at(t, i - 1).text !== 'が' && at(t, i - 1).text !== 'に' && at(t, i + 1).detail !== '非自立') return null
    let j = i - 1
    while (j > 0 && !(at(t, j).pos === '助詞' && /^(が|は|も|に)$/.test(at(t, j).text))) {
      if (t[j].pos === '記号' || isVerb(t[j]) || t[j].detail === '接続助詞') return null
      j--
    }
    const what = at(t, j - 1)
    if (j < 1 || !(isNoun(what) || at(t, j - 1).text === 'に') || /^(こと|必要|つもり|はず)$/.test(what.text)) return null
    // お金がいる and ペンは何本いる are 要る, "need".
    return k.base === 'いる' && ((at(t, j).text !== 'に' && NEEDED.has(what.text)) || /^(本|枚|個|つ|冊)$/.test(at(t, i - 1).text)) ? null : [i, i + 1]
  },

  'ni-time': (t, i) => {
    // 五年になる counts how long it has been.
    if (!isNi(t, i) || at(t, i + 1).detail === '数' || at(t, i + 1).base === 'なる') return null
    const prev = at(t, i - 1)
    if (CLOCK.test(prev.text) || /^(頃|ころ|ごろ|半)$/.test(prev.text)) {
      // 一年に三回 is "per year"; 三日前に is "ago".
      const day = /^(頃|ころ|ごろ|半)$/.test(prev.text) ? at(t, i - 2) : at(t, i - 1)
      return one((at(t, i - 2).detail === '数' || (CLOCK.test(day.text) && at(t, i - 3).detail === '数') || TIME.test(day.text)), i)
    }
    if (prev.text === '日' && at(t, i - 2).text === '誕生') return [i, i + 1]
    return one(TIME.test(prev.text) && at(t, i + 1).base !== 'する', i)
  },
  'ni-place': (t, i) => {
    if (!isNi(t, i) || RULES['ni-time'](t, i)) return null
    const verb = verbOf(t, i)
    const prev = at(t, i - 1)
    if (!BE_THERE.has(verb) && !(STAY.has(verb) && (isPlace(t, i - 1) || /^(椅子|いす|席|ベッド|ホテル)$/.test(prev.text)))) return null
    // 午後にある is a time, 私にある is a person, 静かにある is a manner, それにある is an interest.
    if (isPerson(prev) || prev.detail === '形容動詞語幹' || /^(それ|これ|あれ|何)$/.test(prev.text) || at(t, i + 1).text === '興味') return null
    // IPADIC doesn't say whether ジュネ is a town or a man, unless he'd have to live there.
    if (prev.detail === '固有名詞' && !isPlace(t, i - 1) && verb !== '住む') return null
    // 安いのに and 行くために join sentences.
    if (prev.detail === '非自立' && !isPlace(t, i - 1)) return null
    if (prev.detail === '副詞可能' && !isPlace(t, i - 1)) return null
    return one(!/^(一緒|別|他|ほか|頃|ため|為|次|最後|最初|本当|前|後|実際|確か)$/.test(prev.text) || isPlace(t, i - 1), i)
  },
  'ni-goal': (t, i) => {
    if (!isNi(t, i) || RULES['ni-time'](t, i) || !GO.has(verbOf(t, i))) return null
    const prev = at(t, i - 1)
    // 買い物に行く is what for, and 一緒に, すぐに and 前に are how and when.
    if (isPerson(prev) || !isFullNoun(prev) || ['サ変接続', '形容動詞語幹', '数'].includes(prev.detail)) return null
    if (prev.detail === '副詞可能' && !isPlace(t, i - 1) || (prev.detail === '接尾' && !/^(屋|市|県|町|国|駅|館|園|都|所|室|店)$/.test(prev.text))) return null
    if (ERRAND.has(verbOf(t, i)) && !isPlace(t, i - 1) && prev.detail !== '固有名詞' && !/^(パーティー|会議|授業)$/.test(prev.text)) return null
    // 手をつく isn't 着く.
    if (/^(着く|つく)$/.test(verbOf(t, i)) && t.slice(i, verbAfter(t, i)).some((k) => k.text === 'を')) return null
    return one(!/^(一緒|代わり|最初|最後|次|本当|実際|交互|真っ先|週|調子|気|手|目|頭|順番|急|先|別|ため|為|頃)$/.test(prev.text), i)
  },
  'ni-person': (t, i) => {
    if (!isNi(t, i) || !(isPerson(at(t, i - 1)) || (at(t, i - 1).detail === '固有名詞' && !isPlace(t, i - 1)))) return null
    const v = verbAfter(t, i)
    if (!TO_PERSON.has(at(t, v).base) || isPassive(t, v)) return null
    // 母に聞いてもらう and 先生に言わせる turn the roles around.
    for (let j = v + 1; j < Math.min(v + 4, t.length); j++) if (/^(もらう|貰う|いただく|せる|させる|れる|られる|ほしい|欲しい)$/.test(t[j].base)) return null
    return [i, i + 1]
  },
  e: (t, i) => one(isCase(at(t, i), 'へ') && isNoun(at(t, i - 1)) && at(t, i + 1).text !== 'の', i),
  'de-place': (t, i) => {
    if (!isCase(at(t, i), 'で') || /^(は|も)$/.test(at(t, i + 1).text)) return null
    if (!isPlace(t, i - 1)) return null
    const v = verbAfter(t, i)
    // 世界で一番 is "in", but nothing happens there. いる and ある after で start other patterns.
    return one(v > 0 && !t.slice(i, v).some((k) => k.text === '一番') && !/^(ある|いる|なる|できる|出来る|言う|違う)$/.test(at(t, v).base), i)
  },
  'de-means': (t, i) => {
    const prev = at(t, i - 1)
    if (!isCase(at(t, i), 'で') || /^(は|も)$/.test(at(t, i + 1).text) || !(MEANS.has(prev.text) || (LANGUAGE.test(prev.text) && isNoun(prev)))) return null
    const v = verbAfter(t, i)
    // 電車で本を読む and 車で寝る say where: what you ride is the means only of getting somewhere.
    if (VEHICLE.has(prev.text) && !TRAVEL.has(verbOf(t, i))) return null
    return one(v > 0 && !/^(寝る|眠る|会う|待つ|ある|いる|遊ぶ|なる|できる|出来る)$/.test(at(t, v).base), i)
  },
  o: (t, i) => {
    if (!isCase(at(t, i), 'を')) return null
    const prev = at(t, i - 1)
    const v = verbAfter(t, i)
    return one((isNoun(prev) || prev.text === '」') && !isCase(at(t, i + 1), 'を') && at(t, i + 1).base !== 'くださる' && v > 0 && !ALONG.has(at(t, v).base), i)
  },
  'to-with': (t, i) => {
    if (!isTo(t, i) || !(isPerson(at(t, i - 1)) || at(t, i - 1).detail === '固有名詞') || isPlace(t, i - 1)) return null
    const next = at(t, i + 1)
    // 父と母が and トムと犬を: "and", or impossible to tell.
    if (next.text === 'も' || isPerson(next) || next.detail === '固有名詞' || next.pos === '接頭詞' || next.pos === '連体詞') return null
    if (isNoun(next) && next.text !== '一緒' && at(t, i + 2).pos === '助詞' && !/^(を|に|で|へ)$/.test(at(t, i + 2).text)) return null
    if (isNoun(next) && at(t, i + 2).text === 'と') return null
    const v = verbAfter(t, i)
    return one(v > 0 && !/^(思う|言う|いう|呼ぶ|違う|似る|なる|比べる|する|申す|答える|書く|ある|感じる|考える|聞こえる|間違える)$/.test(at(t, v).base), i)
  },
  'to-and': (t, i) => {
    if (!isTo(t, i)) return null
    const [a, b] = [at(t, i - 1), at(t, i + 1)]
    if (!isFullNoun(a) || !isFullNoun(b) || a.detail === '副詞可能' || b.detail === '副詞可能' || b.detail === 'サ変接続' || a.detail === '形容動詞語幹' || a.detail === '数' || b.detail === '数' || /^(一緒|同じ|何|誰|仲良し|仲間|友達|知り合い)$/.test(b.text)) return null
    // ぶつぶつと says how.
    if (/^(.+)\1$/.test(a.text)) return null
    // 友達と公園を歩く: a person followed by a thing is "with".
    if ((isPerson(a) || a.detail === '固有名詞') !== (isPerson(b) || b.detail === '固有名詞')) return null
    if ((isPerson(a) || a.detail === '固有名詞') && at(t, i).detail !== '並立助詞') return null
    const after = at(t, b.detail !== '接尾' && at(t, i + 2).detail === '接尾' ? i + 3 : i + 2)
    return one((after.pos === '助詞' && /^(が|は|を|も|に|と)$/.test(after.text)) || /^(です|だ)$/.test(after.text), i)
  },
  'kara-from': (t, i) => one(isCase(at(t, i), 'から') && isNoun(at(t, i - 1)) && at(t, i - 1).detail !== '非自立' && !isDesu(at(t, i + 1)), i),
  made: (t, i) => {
    const prev = at(t, i - 1)
    // 明日までに is "by", and 彼まで is "even".
    return one(at(t, i).text === 'まで' && at(t, i).pos === '助詞' && isNoun(prev) && !isPerson(prev) && !/^(に|も|が|は|を)$/.test(at(t, i + 1).text), i)
  },
  yori: (t, i) => {
    if (!isCase(at(t, i), 'より') || !isNoun(at(t, i - 1))) return null
    for (let j = i + 1; j < t.length && !isEnd(t[j]); j++) if (isAdj(t[j]) || /^(方|ほう|好き|大好き|上手|元気|ずっと|もっと)$/.test(t[j].text)) return [i, i + 1]
    return null
  },
  kudasai: (t, i) => {
    const k = at(t, i)
    if (k.base !== 'くださる' || !/^(ください|下さい)$/.test(k.text) || isMasu(at(t, i + 1)) || isTe(at(t, i - 1))) return null
    // 水をください, りんごを三つください; not お待ちください or ご覧ください.
    if (at(t, i - 1).text === 'を') return [i - 1, i + 1]
    let j = i - 1
    while (j > 0 && isNoun(at(t, j))) j--
    return one(at(t, j).text === 'を' && /^[一二三四五六七八九十百数\d]/.test(at(t, j + 1).text), i)
  },

  masu: (t, i) => one(isMasu(at(t, i)) && at(t, i).text === 'ます' && isVerb(at(t, i - 1)) && !isPolitePhrase(t, i), i),
  masen: (t, i) => {
    if (!isMasu(at(t, i)) || at(t, i + 1).text !== 'ん' || at(t, i + 2).text === 'でし') return null
    if (isPolitePhrase(t, i) || !isPlainNot(t, i) || isAsked(t, i + 2)) return null
    const ari = at(t, i - 1).text === 'あり' && (at(t, i - 2).text.endsWith('く') || afterJa(t, i - 2) || afterJa(t, i - 3))
    return ari ? null : [i, i + 2]
  },
  mashita: (t, i) => one(isMasu(at(t, i)) && at(t, i + 1).text === 'た' && isVerb(at(t, i - 1)) && !isPolitePhrase(t, i), i, 2),
  masendeshita: (t, i) => {
    if (!isMasu(at(t, i)) || at(t, i + 1).text !== 'ん' || at(t, i + 2).text !== 'でし' || at(t, i + 3).text !== 'た' || !isPlainNot(t, i)) return null
    const ari = at(t, i - 1).text === 'あり' && (at(t, i - 2).text.endsWith('く') || afterJa(t, i - 2) || afterJa(t, i - 3))
    return ari ? null : [i, i + 4]
  },
  mashou: (t, i) => one(isMasu(at(t, i)) && at(t, i).text === 'ましょ' && at(t, i + 1).text === 'う', i, 2),
  masenka: (t, i) => {
    if (!isMasu(at(t, i)) || at(t, i + 1).text !== 'ん' || !isKa(at(t, i + 2)) || !isEnd(at(t, i + 3))) return null
    const verb = at(t, i - 1)
    if (!TOGETHER.has(verb.base) && !(verb.base === 'する' && (at(t, i - 2).detail === 'サ変接続' || at(t, i - 2).text === 'を'))) return null
    // 彼が来ませんか asks about someone else.
    return one(!t.slice(0, i).some((k) => /^(が|は)$/.test(k.text) && k.pos === '助詞'), i, 3)
  },

  dict: (t, i) => {
    const k = at(t, i)
    const next = at(t, i + 1)
    // Only where the sentence or statement ends: before a noun it describes, and other endings build on it.
    if (!isVerb(k) || k.detail !== '自立' || k.text !== k.base || /^(ある|いる)$/.test(k.base)) return null
    const ends = isBreak(next) || (next.detail === '終助詞' && /^(よ|ね|わ|ぞ)$/.test(next.text)) || isKa(next) || (next.detail === '接続助詞' && /^(から|けど|けれど|が|ので|し)$/.test(next.text))
    return one(ends, i)
  },
  nai: (t, i) => {
    const k = at(t, i)
    const next = at(t, i + 1)
    if (!isNai(k) || k.text !== 'ない' || !isPlainNot(t, i) || isAsked(t, i + 1)) return null
    // 〜ないで, 〜ないと and 〜ない方がいい do other jobs.
    return one(!/^(で|と|か)$/.test(next.text) && !/^(方|ほう)$/.test(next.text), i)
  },
  ta: (t, i) => {
    const next = at(t, i + 1)
    if (!isTa(t, i) || !isVerb(at(t, i - 1))) return null
    // 〜た方がいい gives advice, and 〜たことがある is "have ever".
    return /^(方|ほう|こと|事|ばかり)$/.test(next.text) ? null : [i - 1, i + 1]
  },
  nakatta: (t, i) => one(isNai(at(t, i)) && at(t, i).text === 'なかっ' && at(t, i + 1).text === 'た' && isPlainNot(t, i), i, 2),
  tai: (t, i) => 
    // 首がいたい is 痛い.
    one(at(t, i).base === 'たい' && at(t, i).pos === '助動詞' && isVerb(at(t, i - 1)) && !(at(t, i - 1).text === 'い' && at(t, i - 2).text === 'が'), i),

  te: (t, i) => {
    const next = at(t, i + 1)
    if (!isTe(at(t, i)) || !isVerb(at(t, i - 1))) return null
    // て before a helper verb, も, は, から or the end does something else.
    if (next.pos === '助詞' || isEnd(next) || next.detail === '非自立' || next.detail === '接尾' || /^(くださる|ほしい|欲しい|いる|ある|いい|よい|いただく|もらう|くれる|あげる|みる|しまう|おく|結構|残念|大丈夫)$/.test(next.base === '*' ? next.text : next.base)) return null
    // 寝てます is 寝ています, 死んで十年 is "since", and 歩いて is how, not what first.
    if (next.pos === '助動詞' || next.detail === '数' || next.text === 'み' || at(t, i - 1).base === '歩く') return null
    // 聞いて、トム！ and 急いで、もう行くよ ask; to link, something has to follow and usually come before.
    if (next.text === '、' && isBreak(at(t, i - 2))) return null
    if (!t.slice(i + 1).some((k) => isVerb(k) || isAdj(k) || isDesu(k))) return null
    return [i - 1, i + 1]
  },
  'te-kudasai': (t, i) => one(isTe(at(t, i)) && isVerb(at(t, i - 1)) && /^(ください|下さい)$/.test(at(t, i + 1).text) && !isMasu(at(t, i + 2)), i, 2),
  'te-iru': (t, i) => {
    if (isVerb(at(t, i)) && /^[てで]る$/.test(at(t, i).base) && at(t, i).detail === '非自立' && isVerb(at(t, i - 1))) return [i, i + 1]
    if (isTe(at(t, i)) && isVerb(at(t, i - 1)) && isMasu(at(t, i + 1))) return [i, i + 1]
    return one(isTe(at(t, i)) && isVerb(at(t, i - 1)) && at(t, i + 1).base === 'いる' && isVerb(at(t, i + 1)), i, 2)
  },
  'te-kara': (t, i) => one(isTe(at(t, i)) && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'から', i, 2),
  'te-mo-ii': (t, i) => one(isTe(at(t, i)) && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'も' && /^(いい|良い|よい|かまう|構う|大丈夫|よろしい)$/.test(at(t, i + 2).base === '*' ? at(t, i + 2).text : at(t, i + 2).base), i, 3),
  'te-wa-ikenai': (t, i) => {
    if (!isVerb(at(t, i - 1))) return null
    const k = at(t, i)
    const no = isTe(k) && at(t, i + 1).text === 'は' ? i + 2 : k.detail === '接続助詞' && /^(ちゃ|じゃ)$/.test(k.text) ? i + 1 : 0
    const to = no && afterNoGood(t, no)
    return to ? [i, to] : null
  },
  'naide-kudasai': (t, i) => one(isNai(at(t, i)) && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'で' && /^(ください|下さい)$/.test(at(t, i + 2).text), i, 3),
  nakereba: (t, i) => {
    if (!isNai(at(t, i))) return null
    const text = at(t, i).text + at(t, i + 1).text
    if (/^(なきゃ|なくちゃ)/.test(text) && isBreak(at(t, text.startsWith('なくちゃ') ? i + 2 : i + 1))) return [i, text.startsWith('なくちゃ') ? i + 2 : i + 1]
    const no = text === 'なければ' ? i + 2 : text === 'なくて' && at(t, i + 2).text === 'は' ? i + 3 : text === 'なくちゃ' || text === 'ないと' ? i + 2 : at(t, i).text === 'なきゃ' ? i + 1 : 0
    const to = no && afterNoGood(t, no)
    return to ? [i, to] : null
  },

  'kara-because': (t, i) => {
    const prev = at(t, i - 1)
    // いつから is "since when", いいから "never mind", and 〜からには another word.
    if (!isJoin(at(t, i), 'から') || !(isVerb(prev) || isAdj(prev) || prev.pos === '助動詞') || at(t, i + 1).text === 'に') return null
    return one(!(/^(いい|つ)$/.test(prev.text) && isBreak(at(t, i - 2))) && prev.text !== 'つ', i)
  },
  node: (t, i) => one(isJoin(at(t, i), 'ので'), i),
  kedo: (t, i) => {
    const k = at(t, i)
    // 知らぬが仏 and ます (trout) が aren't "but".
    if (/^(ぬ|ん)$/.test(at(t, i - 1).text) || (isMasu(at(t, i - 1)) && !isVerb(at(t, i - 2)))) return null
    // Trailing off with 〜けど。 only softens.
    return one(k.detail === '接続助詞' && /^(が|けど|けれど|けれども)$/.test(k.text) && !isEnd(at(t, i + 1)) && !(at(t, i + 1).text === '、' && isEnd(at(t, i + 2))) && !/^(すみません|すいません)$/.test(at(t, i - 1).text), i)
  },
  toki: (t, i) => {
    if (!/^(とき|時)$/.test(at(t, i).text) || !isNoun(at(t, i))) return null
    // 時が過ぎる is time itself, and 寝る時だ is "time to".
    if (/^(が|を|だ|です)$/.test(at(t, i + 1).text)) return null
    const prev = at(t, i - 1)
    return one(clauseVerb(t, i - 1) >= 0 || (isAdj(prev) && prev.text === prev.base) || (prev.text === 'の' && isNoun(at(t, i - 2)) && at(t, i - 2).detail !== '代名詞') || (prev.text === 'な' && prev.base === 'だ') || (prev.text === 'た' && isAdj(at(t, i - 2))), i)
  },
  'mae-ato': (t, i) => {
    const k = at(t, i)
    const next = at(t, i + 1).text
    const event = at(t, i - 1).text === 'の' && at(t, i - 2).detail === 'サ変接続'
    // 家の前に is a place, and 三年前に is "ago".
    if (k.text === '前') return one(next === 'に' && (event || (isVerb(at(t, i - 1)) && at(t, i - 1).text === at(t, i - 1).base)), i, 2)
    if (!/^(後|あと)$/.test(k.text)) return null
    const after = event || (isTa(t, i - 1) && isVerb(at(t, i - 2)))
    return one(after, i, next === 'で' ? 2 : 1)
  },
  naru: (t, i) => {
    const verb = at(t, i + 1)
    if (verb.base !== 'なる' || !isVerb(verb)) return null
    const prev = at(t, i - 1)
    if (isAdj(at(t, i)) && at(t, i).text.endsWith('く')) return [i, i + 2]
    // 気になる and お世話になる are sayings, 〜ようになる and 〜ことになる other patterns.
    return one(isNi(t, i) && isFullNoun(prev) && !/^(年|月|時間|週間)$/.test(prev.text) && !/^(気|話|世話|お世話|参考|為|ため|役|勉強|こと|嫌|別|一緒|とき|時)$/.test(prev.text), i, 2)
  },
  relative: (t, i) => {
    // `i` is the noun, so the range ends right after it.
    if (!canBeDescribed(at(t, i)) || at(t, i + 1).text === 'な') return null
    const from = clauseVerb(t, i - 1)
    // ある人 is "a certain person"; 教育のある人 has a が, に or の.
    if (from < 0 || (at(t, from).text === 'ある' && !/^(が|に|の|で)$/.test(at(t, from - 1).text))) return null
    return [from, i + 1]
  },
  'to-quote': (t, i) => {
    const k = at(t, i)
    if (k.pos !== '助詞' || !/^(と|って)$/.test(k.text) || k.detail === '接続助詞' || k.detail === '並立助詞' || i === 0) return null
    const prev = at(t, i - 1)
    // そうと思う is odd, and 友達と言う could be "say with a friend".
    if (isNoun(prev) && k.text === 'と' && isPerson(prev)) return null
    if (prev.text === 'う' && at(t, i + 1).base === '思う') return null
    const verb = at(t, i + 1).text === 'は' ? i + 2 : i + 1
    return one(/^(思う|言う)$/.test(at(t, verb).base) && isVerb(at(t, verb)), i, verb + 1 - i)
  },
  tara: (t, i) => {
    const k = at(t, i)
    if (!/^(たら|だら)$/.test(k.text) || k.pos !== '助動詞' || at(t, i - 2).text === 'もしか' || isEnd(at(t, i + 1))) return null
    const prev = at(t, i - 1)
    if (!isVerb(prev) && !isMasu(prev) && !/(かっ|だっ|でし)$/.test(prev.text)) return null
    // 〜たらどう and 〜たらいい suggest, and 〜たらだめ forbids.
    return one(!/^(どう|いい|いかが|よい|だめ|ダメ|駄目|いける)$/.test(at(t, i + 1).base === '*' ? at(t, i + 1).text : at(t, i + 1).base), i)
  },
  you: (t, i) => {
    const k = at(t, i)
    // 行こうと思う is a plan, and 行こうとする an attempt.
    return one(k.pos === '助動詞' && /^(う|よう)$/.test(k.text) && isVerb(at(t, i - 1)) && !/^(と|が)$/.test(at(t, i + 1).text), i - 1, 2)
  },

  'koto-no': (t, i) => {
    const next = at(t, i + 1)
    if (!/^(の|こと)$/.test(at(t, i).text) || at(t, i).detail !== '非自立' || !isPlainVerb(t, i - 1) || !/^(が|は|を|も)$/.test(next.text) || next.pos !== '助詞') return null
    // 〜ことができる and 〜ことがある are patterns of their own.
    return one(!(at(t, i).text === 'こと' && /^(できる|出来る|ある)$/.test(at(t, i + 2).base)), i)
  },
  'koto-dekiru': (t, i) =>
    one(at(t, i).text === 'こと' && isPlainVerb(t, i - 1) && /^(が|は|も)$/.test(at(t, i + 1).text) && /^(できる|出来る)$/.test(at(t, i + 2).base), i, 3),
  can: (t, i) => {
    const k = at(t, i)
    // 行っては行けない is "must not".
    if (isVerb(k) && CAN.has(k.base)) return one(!(/^(は|ば|と)$/.test(at(t, i - 1).text) && at(t, i - 1).detail !== '係助詞') && !(at(t, i - 1).text === 'は' && isTe(at(t, i - 2))), i)
    return one(isCanRareru(t, i), i, 2)
  },
  'ta-koto': (t, i) => one(isTa(t, i) && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'こと' && /^(が|は|も)$/.test(at(t, i + 2).text) && isVerb(at(t, i + 3)) && at(t, i + 3).base === 'ある', i, 4),
  tsumori: (t, i) => one(at(t, i).text === 'つもり' && isPlainVerb(t, i - 1), i),
  'you-to-omou': (t, i) =>
    one(at(t, i).pos === '助動詞' && /^(う|よう)$/.test(at(t, i).text) && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'と' && /^(思う|おもう)$/.test(at(t, i + 2).base), i - 1, 4),
  'hou-ga-ii': (t, i) =>
    one(isVerb(at(t, i)) && (isTa(t, i + 1) || (isNai(at(t, i + 1)) && at(t, i + 1).text === 'ない')) && /^(方|ほう)$/.test(at(t, i + 2).text) && at(t, i + 3).text === 'が' && /^(いい|良い|よい)$/.test(at(t, i + 4).base), i, 5),
  'nakute-mo-ii': (t, i) =>
    one(isNai(at(t, i)) && at(t, i).text === 'なく' && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'て' && at(t, i + 2).text === 'も' && /^(いい|良い|よい|かまう|構う|大丈夫)$/.test(at(t, i + 3).base === '*' ? at(t, i + 3).text : at(t, i + 3).base), i, 4),

  'te-ageru': (t, i) => one(isHelper(t, i, /^(あげる|上げる)$/), i, 2),
  // 〜てください asks, and has a point of its own.
  'te-kureru': (t, i) => one(isHelper(t, i, /^(くれる|くださる|下さる)$/) && !/^(ください|下さい)$/.test(at(t, i + 1).text), i, 2),
  'te-morau': (t, i) => one(isHelper(t, i, /^(もらう|貰う|いただく|頂く)$/), i, 2),
  'te-miru': (t, i) => one(isHelper(t, i, /^(みる|見る)$/), i, 2),
  'te-shimau': (t, i) => {
    const k = at(t, i)
    if (isVerb(k) && k.detail === '非自立' && /^(ちゃう|じゃう)$/.test(k.base) && isVerb(at(t, i - 1))) return [i, i + 1]
    return one(isHelper(t, i, /^(しまう|仕舞う)$/), i, 2)
  },
  'te-oku': (t, i) => one(isHelper(t, i, /^(おく|置く)$/), i, 2),
  nagara: (t, i) => one(isJoin(at(t, i), 'ながら') && isVerb(at(t, i - 1)), i),
  naide: (t, i) => one(isNai(at(t, i)) && at(t, i).text === 'ない' && isVerb(at(t, i - 1)) && at(t, i + 1).text === 'で' && !isEnd(at(t, i + 2)) && !/^(ください|下さい|ほしい|欲しい|くれ|ね|よ)$/.test(at(t, i + 2).text), i, 2),
  tari: (t, i) => one(/^(たり|だり)$/.test(at(t, i).text) && at(t, i).pos === '助詞' && isVerb(at(t, i - 1)), i),
  sugiru: (t, i) => {
    const prev = at(t, i - 1)
    // 時が過ぎる and 八時過ぎ: time goes by.
    return one(isVerb(at(t, i)) && /^(すぎる|過ぎる)$/.test(at(t, i).base) && (isVerb(prev) || isAdj(prev) || prev.detail === '形容動詞語幹'), i)
  },
  'yasui-nikui': (t, i) => one(isAdj(at(t, i)) && /^(やすい|にくい|易い|難い)$/.test(at(t, i).base) && isVerb(at(t, i - 1)), i),
  'you-ni-naru': (t, i) => one(at(t, i).text === 'よう' && isPlainVerb(t, i - 1) && at(t, i + 1).text === 'に' && at(t, i + 2).base === 'なる', i, 3),

  ba: (t, i) => {
    const prev = at(t, i - 1)
    // 〜なければ is mostly "must", 〜ばいい advice, and 例えば a word.
    if (!isJoin(at(t, i), 'ば') || !(isVerb(prev) || (isAdj(prev) && !/^(ない|無い)$/.test(prev.base)))) return null
    return one(!/^(いい|よい|良い|いける|なる|よかっ)$/.test(at(t, i + 1).base === '*' ? at(t, i + 1).text : at(t, i + 1).base) && !isEnd(at(t, i + 1)), i - 1, 2)
  },
  'to-when': (t, i) => {
    const prev = at(t, i - 1)
    if (!isJoin(at(t, i), 'と') || !(isVerb(prev) || isAdj(prev)) || prev.text !== prev.base) return null
    // といい hopes, and という names.
    return one(!/^(いい|よい|良い|思う|言う|いう|する)$/.test(at(t, i + 1).base) && !isEnd(at(t, i + 1)), i)
  },
  noni: (t, i) => {
    const one_ = isJoin(at(t, i), 'のに')
    const two = at(t, i).text === 'の' && at(t, i).detail === '非自立' && at(t, i + 1).text === 'に'
    if (!one_ && !two) return null
    const to = one_ ? i + 1 : i + 2
    const prev = at(t, i - 1)
    // 切るのに使う is "for cutting". A comma, or a word that can't have a purpose, settles it.
    const settled = isAdj(prev) || (prev.text === 'な' && prev.base === 'だ') || isTa(t, i - 1) || isNai(prev) || at(t, to).text === '、'
    return settled && !isEnd(at(t, to)) ? [i, to] : null
  },
  shi: (t, i) => one(isJoin(at(t, i), 'し') && i > 0 && !isEnd(at(t, i + 1)), i),
  tame: (t, i) => one(/^(ため|為)$/.test(at(t, i).text) && isVerb(at(t, i - 1)) && at(t, i - 1).text === at(t, i - 1).base && at(t, i + 1).text === 'に', i, 2),
  'ni-iku': (t, i) => {
    const prev = at(t, i - 1)
    if (!isCase(at(t, i), 'に') || !/^(行く|いく|来る|くる|帰る|戻る)$/.test(at(t, i + 1).base) || !isVerb(at(t, i + 1))) return null
    return one((isVerb(prev) && prev.text !== prev.base) || /^(買い物|散歩|食事|旅行|見学|勉強|留学|遊び|釣り)$/.test(prev.text), i, 2)
  },
  kamoshirenai: (t, i) => {
    if (at(t, i).text !== 'かも' || !/^(しれる|知れる)$/.test(at(t, i + 1).base)) return null
    if (isNai(at(t, i + 2)) && at(t, i + 2).text === 'ない') return [i, i + 3]
    return one(isMasu(at(t, i + 2)) && at(t, i + 3).text === 'ん' && at(t, i + 4).text !== 'でし', i, 4)
  },
  deshou: (t, i) => one(/^(でしょ|だろ)$/.test(at(t, i).text) && at(t, i).pos === '助動詞' && at(t, i + 1).text === 'う' && i > 0, i, 2),
  'sou-looks': (t, i) => one(at(t, i).text === 'そう' && at(t, i).detail === '接尾' && !isToldSou(t, i) && (isVerb(at(t, i - 1)) || isAdj(at(t, i - 1)) || at(t, i - 1).detail === '形容動詞語幹' || at(t, i - 1).text === 'さ'), i),
  'sou-hear': (t, i) => one(isToldSou(t, i) && isDesu(at(t, i + 1)), i),
  hazu: (t, i) => {
    const prev = at(t, i - 1)
    // 〜はずがない is "can't be".
    return one(/^(はず|筈)$/.test(at(t, i).text) && at(t, i + 1).text !== 'が' && at(t, i + 1).text !== 'は' && (isVerb(prev) || isAdj(prev) || prev.pos === '助動詞' || prev.text === 'の'), i)
  },

  passive: (t, i) => {
    const k = at(t, i)
    if (!isVerb(k) || k.detail !== '接尾' || !/^(れる|られる)$/.test(k.base) || !isVerb(at(t, i - 1)) || at(t, i - 1).detail === '接尾') return null
    return isCanRareru(t, i - 1) ? null : [i - 1, i + 1]
  },
  causative: (t, i) => one(isVerb(at(t, i)) && at(t, i).detail === '接尾' && /^(せる|させる)$/.test(at(t, i).base) && isVerb(at(t, i - 1)), i - 1, 2),
}

/** The そう of 安いそう, "I hear it's cheap". IPADIC takes it for the one of 安そう, but there the い is gone. */
function isToldSou(t: Token[], i: number): boolean {
  const prev = at(t, i - 1)
  return at(t, i).text === 'そう' && (at(t, i).detail === '特殊' || (at(t, i).detail === '接尾' && isAdj(prev) && prev.text === prev.base))
}
/** A plain verb about now, or its "not": 行く, 行かない. */
function isPlainVerb(t: Token[], i: number): boolean {
  const k = at(t, i)
  return (isVerb(k) && k.text === k.base) || (isNai(k) && k.text === 'ない' && isVerb(at(t, i - 1)))
}
/** 〜て at `i`, and after it a verb that helps the one before: 読んでみる. */
function isHelper(t: Token[], i: number, base: RegExp): boolean {
  return isTe(at(t, i)) && isVerb(at(t, i - 1)) && isVerb(at(t, i + 1)) && at(t, i + 1).detail === '非自立' && base.test(at(t, i + 1).base)
}
/** 食べ|られる as "can eat". With somebody in front who may have done it, 〜られる is the passive. */
function isCanRareru(t: Token[], i: number): boolean {
  if (!isVerb(at(t, i)) || !CAN_RARERU.has(at(t, i).base) || at(t, i + 1).base !== 'られる') return false
  for (let j = i - 1; j > 0 && !isBreak(at(t, j)); j--) if (/^(に|から)$/.test(at(t, j).text) && (isPerson(at(t, j - 1)) || at(t, j - 1).detail === '固有名詞')) return false
  return true
}

function isNi(t: Token[], i: number): boolean {
  return isCase(at(t, i), 'に') && isNoun(at(t, i - 1))
}
function isTo(t: Token[], i: number): boolean {
  const k = at(t, i)
  return k.text === 'と' && k.pos === '助詞' && (k.detail === '格助詞' || k.detail === '並立助詞')
}
function isDesu(k: Token): boolean {
  return k.pos === '助動詞' && (k.base === 'です' || k.base === 'だ')
}
/** いけない, ならない, だめ(だ) after a condition: the position after it, or 0. */
function afterNoGood(t: Token[], i: number): number {
  if (/^(だめ|ダメ|駄目)$/.test(at(t, i).text)) return i + 1
  if (!/^(いける|なる|行ける)$/.test(at(t, i).base)) return 0
  if (at(t, i + 1).text === 'ない') return i + 2
  if (at(t, i + 1).text === 'なかっ' && at(t, i + 2).text === 'た') return i + 3
  if (!isMasu(at(t, i + 1)) || at(t, i + 2).text !== 'ん') return 0
  return at(t, i + 3).text === 'でし' && at(t, i + 4).text === 'た' ? i + 5 : i + 3
}

/** 話せる, 読める: "can" verbs end in -eru, like many that aren't. */
export function couldBeCan(base: string): boolean {
  return /[えけせてねべめれげ]る$/.test(base) && !NOT_CAN.has(base)
}

/** Every grammar point in a sentence, by where it starts. Ranges may nest: 買った in 買った本. */
export function findGrammar(tokens: Token[]): Found[] {
  const found: Found[] = []
  for (let i = 0; i < tokens.length; i++) {
    for (const [id, rule] of Object.entries(RULES)) {
      const range = rule(tokens, i)
      if (range) found.push({ id, from: range[0], to: range[1] })
    }
  }
  return found.sort((a, b) => a.from - b.from || b.to - a.to)
}
