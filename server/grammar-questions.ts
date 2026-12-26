/**
 * Questions about grammar in a story's own lines. Import it through grammar.ts.
 *
 * Every wrong answer has to be wrong for the English shown, not just less likely, so each point says
 * when it can be asked at all. A line that doesn't qualify is skipped; there will be another.
 */
import { isNegative, readClause, tenseOf, type Mood } from './grammar-english.ts'
import { at, couldBeCan, findGrammar, isPerson, isPlace, isVerb, verbAfter, type Found, type Token } from './grammar-find.ts'
import { adjForms, verbForms, type VerbForms } from './grammar-forms.ts'
import { wrongLabels } from './grammar-labels.ts'
import { GRAMMAR } from './grammar-points.ts'
import { LANGUAGE } from './grammar-words.ts'

export interface GrammarQuestion {
  /** The grammar point asked about. */
  id: string
  /** Index into the lines given, or -1 for the point's own example. */
  line: number
  /**
   * 'fill': pick what goes between `before` and `after`. 'meaning': pick the English for `before`.
   * 'use': pick what `piece`, between `before` and `after`, does.
   */
  kind: 'fill' | 'meaning' | 'use'
  before: string
  after: string
  /** 'use' only: the piece asked about. */
  piece?: string
  options: string[]
  answer: string
  /** The line's translation. For 'meaning' it gives the answer away, so show it afterwards. */
  en: string
}

interface Line {
  ja: string
  en: string
  tokens: Token[]
}
/** A find in its line, with what the rules below need to decide. */
interface Spot extends Found {
  t: Token[]
  en: string
  /** The line's English in lower case, with plain apostrophes. */
  low: string
}
/** Tokens to blank out, and the wrong answers. */
type Blank = { from: number; to: number; wrong: string[] } | null

const textOf = (t: Token[], from = 0, to = t.length) => t.slice(from, to).map((k) => k.text).join('')

/** Nothing but ね, よ, か and punctuation comes after: this is what the sentence says in the end. */
const isLast = (t: Token[], to: number) => t.slice(to).every((k) => k.pos === '記号' || /^(ね|よ|か|わ)$/.test(k.text)) && !t.slice(to).some((k) => /^[「」『』、]$/.test(k.text))
/** One sentence, so its English is about this and nothing else. */
const isSingle = (t: Token[]) => t.filter((k) => /^[。！？!?]$/.test(k.text)).length <= 1 && !t.some((k) => /^[「」『』]$/.test(k.text))
const isAsking = (t: Token[], to: number) => t.slice(to).some((k) => /^[か？?]$/.test(k.text))
/** The English is in this tense, and is a "not" or isn't. Otherwise 疲れた, "I'm tired", would mislead. */
const says = (s: Spot, past: boolean, not: boolean) => tenseOf(s.en) === (past ? 'past' : 'present') && isNegative(s.en) === not

const blank = (from: number, to: number, ...wrong: string[]): Blank => ({ from, to, wrong })
/** Blanks the particle itself. */
const swap = (s: Spot, ...wrong: string[]): Blank => (/^[はもの]$/.test(at(s.t, s.to).text) ? null : blank(s.from, s.to, ...wrong))
/** The verb an ending belongs to, conjugated. Not the second half of one, as in 寝|れる: half a word makes a poor blank. */
const formsAt = (t: Token[], i: number): VerbForms | null => (isVerb(at(t, i)) && !isVerb(at(t, i - 1)) ? verbForms(t[i]) : null)

const TENSES: Record<string, [past: boolean, not: boolean]> = {
  desu: [false, false],
  da: [false, false],
  masu: [false, false],
  dict: [false, false],
  'i-adj': [false, false],
  janai: [false, true],
  kunai: [false, true],
  masen: [false, true],
  nai: [false, true],
  datta: [true, false],
  katta: [true, false],
  mashita: [true, false],
  ta: [true, false],
  janakatta: [true, true],
  masendeshita: [true, true],
  nakatta: [true, true],
}

/** Blanks an ending in favour of the same word in the other tenses. `all` is [now, not, past, past not]. */
function tenses(s: Spot, from: number, to: number, all: string[]): Blank {
  if (!isSingle(s.t) || !isLast(s.t, to) || !says(s, ...TENSES[s.id])) return null
  const right = textOf(s.t, from, to)
  if (!all.includes(right)) return null
  // "Don't you hear it?" is too close to "do you hear it?": 1 is the "not" of 0, and 3 of 2.
  const close = isAsking(s.t, to) ? all[all.indexOf(right) ^ 1] : right
  return blank(from, to, ...all.filter((a) => a !== right && a !== close))
}

const POLITE = ['ます', 'ません', 'ました', 'ませんでした']
const polite = (s: Spot) => tenses(s, s.from, s.to, POLITE)

function plain(s: Spot): Blank {
  const verb = s.id === 'nai' || s.id === 'nakatta' ? s.from - 1 : s.from
  const f = formsAt(s.t, verb)
  return f && tenses(s, verb, s.to, [f.dict, f.not, f.ta, f.wasNot])
}

/** です, だ and their pasts and negatives after a noun, or a describing word with its ending. */
function being(s: Spot): Blank {
  const { t, from } = s
  const desu = at(t, s.to).text === 'です'
  const to = desu ? s.to + 1 : s.to
  const text = textOf(t, from, to)
  const adj = t[from].pos === '形容詞' ? adjForms(t[from]) : null
  if (adj) {
    if (/ありません/.test(text)) return tenses(s, from, to, [`${adj.is}です`, `${adj.root}くありません`, `${adj.was}です`, `${adj.root}くありませんでした`])
    return tenses(s, from, s.to, [adj.is, adj.not, adj.was, adj.wasNot])
      ?? (desu ? tenses(s, from, to, [adj.is, adj.not, adj.was, adj.wasNot].map((a) => `${a}です`)) : null)
  }
  // 高いです: です only makes it polite, and none of these can follow い.
  if (at(t, from - 1).pos === '形容詞') return s.id === 'desu' ? tenses(s, from, to, ['です', 'じゃありません', 'でした', 'だ']) : null
  const ja = text.startsWith('では') ? 'では' : 'じゃ'
  for (const all of [
    ['です', `${ja}ありません`, 'でした', `${ja}ありませんでした`],
    ['です', `${ja}ないです`, 'でした', `${ja}なかったです`],
    ['だ', `${ja}ない`, 'だった', `${ja}なかった`],
  ]) {
    if (all.includes(text)) return tenses(s, from, to, all)
  }
  return null
}

const NO_NO = /^(静か|きれい|綺麗|有名|親切|好き|大好き|便利|簡単|大切|大事|暇|賑やか|にぎやか|変|丈夫|複雑|素敵|立派|真面目|まじめ|嫌|不便)$/
const HAPPENS = /^(ある|いる|降る|咲く|鳴る|吹く|泣く|止まる|始まる|落ちる|死ぬ|来る)$/
const DO_AT = /^(食べる|飲む|勉強|買う|働く|遊ぶ|会う|読む|待つ|話す)$/
const TALK = /^(話す|話|会う|相談|電話|約束|結婚|離婚|質問)$/
const VEHICLE = /^(車|バス|タクシー|電車|自転車|船|飛行機|ロボット|人形|会社)$/
const FAMILY = /^(子供|子ども|兄弟|家族|妻|夫|客)$/

/** ある and いる in the same form: いる-ある, い(ます)-あり, い(た)-あっ. */
function existence(s: Spot): Blank {
  const { t, from } = s
  const verb = t[from]
  const next = at(t, s.to)
  let k = from - 1
  while (k > 0 && !(/^(が|は)$/.test(t[k].text) && t[k].pos === '助詞')) k--
  const who = at(t, k - 1)
  const alive = isPerson(who) || who.detail === '固有名詞'
  // The line has to make plain what it's about, and that it's clearly alive or clearly not.
  if (k < 1 || VEHICLE.test(who.text) || FAMILY.test(who.text) || isNegative(s.en) !== /^(ない|ませ)$/.test(next.text)) return null
  const is = verb.base === 'いる'
  if (is ? !alive : alive || at(t, k).text !== 'が' || !/\b(there|have|has|had)\b/.test(s.low)) return null
  const forms = next.base === 'ます' ? ['い', 'あり', 'し', 'なり'] : next.text === 'た' ? ['い', 'あっ', 'し', 'なっ'] : verb.text === verb.base && isLast(t, s.to) ? ['いる', 'ある', 'する', 'なる'] : []
  if (/^(音|鐘|ベル|電話|声|話|予定|味|匂い|におい|用事|番)$/.test(who.text)) forms.splice(2)
  return forms.includes(verb.text) ? blank(from, s.to, ...forms.filter((f) => f !== verb.text)) : null
}

/** What follows a verb in the 〜て or ない form, seen as a whole: 食べ+てもいいです. */
function whole(s: Spot, wrong: (f: VerbForms, isPolite: boolean) => string[]): Blank {
  const { t } = s
  const verb = s.from - 1
  const f = formsAt(t, verb)
  const to = at(t, s.to).text === 'です' ? s.to + 1 : s.to
  return f && isSingle(t) && isLast(t, to) ? blank(verb, to, ...wrong(f, /(です|ません|ください|下さい)$/.test(textOf(t, verb, to)))) : null
}

const BLANKS: Record<string, (s: Spot) => Blank> = {
  desu: being,
  da: being,
  datta: being,
  janai: being,
  kunai: being,
  katta: being,
  janakatta: being,
  masu: polite,
  masen: polite,
  mashita: polite,
  masendeshita: polite,
  dict: plain,
  nai: plain,
  ta: plain,
  nakatta: plain,

  wa: (s) => {
    const { t, from, to } = s
    const prev = at(t, from - 1)
    // Only "A は B です" and "A は 高い": with a verb, は may stand for が, を or a time.
    if (!isSingle(t) || t.slice(to).some((k) => isVerb(k) || /^(が|好き|大好き|嫌い|欲しい|ほしい|上手|下手|必要|は|も)$/.test(k.text))) return null
    if (prev.detail === '副詞可能' || prev.detail === '非自立' || isPlace(t, from - 1) || from > 3 || !/\b(is|am|are|was|were|isn't|aren't|wasn't)\b|'(m|s|re)\b/.test(s.low) || /\b(for|to) (me|you|him|her|us|them)\b/.test(s.low)) return null
    // それで残念だ is "and so it's a pity".
    return swap(s, 'を', 'に', /^[こそあ]れ$/.test(prev.text) ? 'へ' : 'で')
  },
  // The options leave out ね: "you're Tom, right?" is close to "are you Tom?".
  ka: (s) => (isSingle(s.t) && /\?$/.test(s.en.trim()) && !/^[？?]$/.test(at(s.t, s.to).text) && !/^(う|ん)$/.test(at(s.t, s.from - 1).text) ? blank(s.from, s.to, 'よ', 'から', 'けど') : null),
  no: (s) => (at(s.t, s.to).detail === '形容動詞語幹' ? null : swap(s, 'を', 'と', 'へ')),
  mo: (s) => (/\b(too|also|either|as well)\b/.test(s.low) ? swap(s, 'は', 'を', 'の') : null),
  ne: (s) =>
    /(isn't|aren't|wasn't|weren't|don't|doesn't|didn't|is|are|does|do|did) (it|you|he|she|they|we|there|that)\?$|, (right|huh)\?$/.test(s.low) && s.t[s.from - 1].text !== 'よ' ? blank(s.from, s.to, 'よ', 'から', 'けど') : null,
  // か after a plain form can be talking to oneself, so only after です and ます.
  yo: (s) => (!/\?/.test(s.en) && /^(です|ます)$/.test(at(s.t, s.from - 1).text) && at(s.t, s.to).text !== 'ね' ? blank(s.from, s.to, 'か', 'に', 'を') : null),
  'i-adj': (s) => {
    const f = adjForms(s.t[s.from])
    return f && blank(s.from, s.to, `${f.is}の`, `${f.is}な`, `${f.root}くな`)
  },
  // 普通の and 特別の are fine, so only words that never take の.
  'na-adj': (s) => (NO_NO.test(at(s.t, s.from - 1).text) ? blank(s.from, s.to, 'の', 'い', 'だ') : null),

  ga: (s) => {
    const { t, from } = s
    const prev = at(t, from - 1)
    if (isPlace(t, from - 1) || prev.detail === '副詞可能' || prev.detail === '非自立') return null
    const next = at(t, s.to)
    const verb = verbAfter(t, from)
    const ok = verb > 0 ? HAPPENS.test(t[verb].base) : next.pos === '形容詞' && !/^(怖い|恐い|欲しい|ほしい)$/.test(next.base)
    return ok ? swap(s, 'を', 'に', 'へ') : null
  },
  'ga-suki': (s) => (/\b(like|love|hate|want|good|bad|poor|understand|can|can't|speak|favou?rite|fond|dislike)/.test(s.low) ? swap(s, 'に', 'へ', 'と') : null),
  'aru-iru': existence,
  'ni-place': (s) => {
    const verb = at(s.t, verbAfter(s.t, s.from)).base
    // 学校で会議がある is right for events, so で isn't offered with ある.
    if (/^(いる|住む)$/.test(verb)) return swap(s, 'で', 'を', 'から')
    return /^(ある|座る)$/.test(verb) ? swap(s, 'を', 'から', 'と') : null
  },
  'ni-goal': (s) => goal(s, /^(行く|来る|帰る|着く|入る|乗る|戻る)$/),
  e: (s) => goal(s, /^(行く|来る|帰る|戻る|出かける)$/),
  'ni-time': (s) => {
    const verb = at(s.t, verbAfter(s.t, s.from)).base
    // 五時で終わる is fine too.
    return verb ? swap(s, 'を', 'が', /^(終わる|閉まる|始まる|終える|止める|やめる)$/.test(verb) ? 'と' : 'で') : null
  },
  'ni-person': (s) => {
    const verb = at(s.t, verbAfter(s.t, s.from)).base
    // 妹を教える and 友達を送る mean something else but exist, so the thing given has to be there.
    if (/^(教える|送る|紹介|見せる|頼む)$/.test(verb) && !s.t.some((k) => k.text === 'を')) return null
    return swap(s, 'を', 'で', 'が')
  },
  'de-place': (s) => {
    const verb = at(s.t, verbAfter(s.t, s.from)).base
    return DO_AT.test(verb) ? swap(s, 'を', 'へ', verb === '遊ぶ' ? 'から' : 'に') : null
  },
  'de-means': (s) => {
    const { t, from } = s
    const what = at(t, from - 1).text
    const verb = at(t, verbAfter(t, from)).base
    if (what === '手' || !/\b(by|in|with|on|using|take|took)\b/.test(s.low)) return null
    // 日本語を話す is "speak Japanese", too close to "speak in Japanese"; パソコンに書く is fine.
    if (LANGUAGE.test(what)) return swap(s, 'に', 'へ', 'と')
    return swap(s, 'を', 'へ', /^(書く|入れる|乗る)$/.test(verb) ? 'と' : 'に')
  },
  'to-with': (s) => {
    const verb = at(s.t, verbAfter(s.t, s.from)).base
    if (/^(家族|兄弟|みんな|皆|両親)$/.test(at(s.t, s.from - 1).text) || !/\b(with|together|to)\b/.test(s.low)) return null
    // 友達に話す and 友達に会う are fine, and へ is close to に.
    return swap(s, 'を', 'が', TALK.test(verb) ? 'で' : 'へ')
  },
  'to-and': (s) => (/ and /.test(s.low) ? swap(s, 'を', 'に', 'は') : null),
  'kara-from': (s) => {
    const verb = at(s.t, verbAfter(s.t, s.from)).base
    // バスを降りる and 家を出る are how you leave.
    return /\b(from|since)\b/.test(s.low) && !/^(出る|降りる|離れる|卒業)$/.test(verb) ? swap(s, 'まで', 'を', 'へ') : null
  },
  made: (s) => (/\b(until|till|to|as far as)\b/.test(s.low) ? swap(s, 'から', 'を', 'が') : null),
  o: (s) => {
    const { t, from, to } = s
    const verb = at(t, verbAfter(t, from))
    // 本が読みたい and 日本語が話せる are right too, and ドアが開く is what the door does.
    if (/^(できる|出来る|開く)$/.test(verb.base) || couldBeCan(verb.base) || t.slice(to).some((k) => /^(たい|れる|られる|せる|させる|ほしい|欲しい)$/.test(k.base) || /^(好き|大好き|嫌い|上手|下手)$/.test(k.text))) return null
    if (/^(これ|それ|あれ|どれ|何)$/.test(at(t, from - 1).text) && verb.base === 'する') return null
    // 紙が切れます is right in its own way, and many verbs in -eru have such a double.
    return /[えけせてねべめれげ]る$/.test(verb.base) ? swap(s, 'に', 'で', 'へ') : swap(s, 'に', 'が', 'へ')
  },
  yori: (s) => (/\b(than|prefer|to)\b/.test(s.low) ? swap(s, 'から', 'まで', 'を') : null),
  kudasai: (s) => {
    const verb = s.to - 1
    return isSingle(s.t) && isLast(s.t, s.to) && /\b(please|give|can i|could i|may i|i'd like|i'll have|i'll take)\b/.test(s.low) ? blank(verb, s.to, 'あげます', 'もらいました', 'あります') : null
  },

  tai: (s) => {
    const { t, from } = s
    const f = formsAt(t, from - 1)
    const desu = at(t, s.to).text === 'です'
    const to = desu ? s.to + 1 : s.to
    // As a question, 飲みますか and 飲みたくないですか offer much the same thing.
    if (!f || t[from].text !== 'たい' || !isSingle(t) || !isLast(t, to) || isAsking(t, to) || isNegative(s.en) || !/\b(want to|wants to|like to|love to|wish to)\b/.test(s.low)) return null
    return desu ? blank(from - 1, to, `${f.stem}たくないです`, `${f.stem}ました`, `${f.stem}ません`) : blank(from - 1, to, `${f.stem}たくない`, f.ta, f.not)
  },
  mashou: (s) => {
    if (!isSingle(s.t) || !isLast(s.t, s.to) || !/\blet's\b|\blet us\b|\bshall (we|i)\b/.test(s.low)) return null
    // 行きますか and 行きませんか can also mean "shall we go?".
    return isAsking(s.t, s.to) ? blank(s.from, s.to, 'ました', 'ませんでした', 'なさい') : blank(s.from, s.to, 'ました', 'ません', 'ます')
  },
  masenka: (s) => (isSingle(s.t) && /\b(let's|shall we|why don't|won't you|would you|how about|do you want)\b/.test(s.low) ? blank(s.from, s.to, 'ましたか', 'ませんでしたか', 'ましたね') : null),
  te: (s) => {
    const { t, from, to } = s
    const f = formsAt(t, from)
    // Before a noun, 読む and 読んだ would describe it.
    return f && isSingle(t) && textOf(t, from, to) === f.te && (at(t, to).text === '、' || isVerb(at(t, to))) && / and /.test(s.low) ? blank(from, to, f.dict, f.ta, f.not) : null
  },
  'te-kudasai': (s) => (isNegative(s.en) ? null : whole(s, (f) => [`${f.not}でください`, `${f.stem}たいです`, `${f.stem}ました`])),
  'naide-kudasai': (s) => (isNegative(s.en) ? whole(s, (f) => [`${f.te}ください`, `${f.stem}たいです`, `${f.wasNot}です`]) : null),
  'te-iru': (s) => {
    const { t } = s
    const verb = s.from - 1
    const f = formsAt(t, verb)
    // 知っている and 結婚している are "know" and "is married", where the past would mean nearly the same.
    if (!f || !isSingle(t) || isNegative(s.en) || !/(\b(am|is|are|was|were)|'(m|re|s))( \w+)? (?!going to)\w+ing\b/.test(s.low)) return null
    let to = s.to
    while (/^(ます|まし|た)$/.test(at(t, to).text)) to++
    if (!isLast(t, to)) return null
    const wrong: Record<string, string[]> = {
      ている: [f.ta, `${f.stem}たい`, f.let],
      ています: [`${f.stem}ました`, `${f.stem}たいです`, `${f.stem}ましょう`],
      ていた: [`${f.te}いる`, `${f.stem}たい`, f.let],
      ていました: [`${f.te}います`, `${f.stem}たいです`, `${f.stem}ましょう`],
    }
    const ending = `て${textOf(t, s.from, to).slice(1)}`
    const past = ending.endsWith('た')
    return wrong[ending] && tenseOf(s.en) === (past ? 'past' : 'present') ? blank(verb, to, ...wrong[ending]) : null
  },
  'te-kara': (s) => {
    const f = formsAt(s.t, s.from - 1)
    return f && isSingle(s.t) && !isLast(s.t, s.to) && /\b(after|before|then|once|first)\b/.test(s.low) ? blank(s.from - 1, s.to, `${f.dict}前に`, `${f.dict}まで`, `${f.ta}けど`) : null
  },
  'te-mo-ii': (s) =>
    /\b(may|can|could|okay|ok|all right|mind|allowed)\b/.test(s.low) && !isNegative(s.en)
      ? whole(s, (f, isPolite) => (isPolite ? [`${f.te}はいけません`, `${f.stem}ました`, `${f.stem}ませんでした`] : [`${f.te}はいけない`, f.ta, f.wasNot]))
      : null,
  'te-wa-ikenai': (s) =>
    /\b(must not|mustn't|can't|cannot|not allowed|may not|don't|do not|shouldn't|should not)\b/.test(s.low) && !/なかった|でした/.test(textOf(s.t, s.from, s.to))
      ? whole(s, (f, isPolite) =>
          isPolite ? [`${f.te}もいいです`, `${f.stem}たいです`, `${f.not.slice(0, -1)}ければいけません`] : [`${f.te}もいい`, `${f.stem}たい`, `${f.not.slice(0, -1)}ければいけない`],
        )
      : null,
  nakereba: (s) =>
    /\b(must|have to|has to|need to|needs to|should|got to|gotta)\b/.test(s.low) && !isNegative(s.en) && !/なかった|でした/.test(textOf(s.t, s.from, s.to))
      ? whole(s, (f, isPolite) => (isPolite ? [`${f.te}はいけません`, `${f.te}もいいです`, `${f.stem}たいです`] : [`${f.te}はいけない`, `${f.te}もいい`, `${f.stem}たい`]))
      : null,
  you: (s) => {
    const f = formsAt(s.t, s.from)
    return f && textOf(s.t, s.from, s.to) === f.let && isSingle(s.t) && isLast(s.t, s.to) && !isAsking(s.t, s.to) && /\blet's\b|\blet us\b/.test(s.low) ? blank(s.from, s.to, f.ta, f.not, `${f.stem}たい`) : null
  },

  'kara-because': (s) => (!isLast(s.t, s.to) && isReason(s) ? blank(s.from, s.to, 'けど', 'のに', 'まで') : null),
  node: (s) => (!isLast(s.t, s.to) && isReason(s) ? blank(s.from, s.to, 'けど', 'のに', 'まで') : null),
  kedo: (s) => (/\b(but|although|though|however)\b/.test(s.low) ? blank(s.from, s.to, 'から', 'ので', 'まで') : null),
  toki: (s) => (/\b(when|whenever)\b/.test(s.low) ? blank(s.from, s.to, '前', 'まで', 'ため') : null),
  'mae-ato': (s) => {
    const before = s.t[s.from].text === '前'
    if (!(before ? /\bbefore\b/ : /\bafter\b/).test(s.low)) return null
    return blank(s.from, s.from + 1, ...(before ? ['後', 'とき', 'ため'] : ['前', 'まで', 'ため']))
  },
  naru: (s) => {
    const f = adjForms(s.t[s.from])
    // 先生となる is right too, only bookish, so と isn't offered.
    return f ? blank(s.from, s.from + 1, f.is, `${f.is}に`, f.was) : at(s.t, s.from).text === 'に' ? blank(s.from, s.from + 1, 'を', 'で', 'の') : null
  },
  relative: (s) => {
    const { t, from } = s
    const f = formsAt(t, from)
    const noun = s.to - 1
    const text = textOf(t, from, noun)
    if (!f) return null
    const wrong: Record<string, string> = { [f.dict]: `${f.stem}ます`, [f.ta]: `${f.stem}ました`, [f.not]: `${f.stem}ません` }
    return wrong[text] ? blank(from, noun, `${text}の`, `${text}な`, wrong[text]) : null
  },
  'to-quote': (s) =>
    s.t[s.from].text === 'と' && s.t[s.from + 1].text !== 'は' && /^(助動詞|動詞|形容詞)$/.test(at(s.t, s.from - 1).pos) ? blank(s.from, s.from + 1, 'を', 'に', 'の') : null,
  tara: (s) => {
    const f = formsAt(s.t, s.from - 1)
    return f && f.ta + 'ら' === textOf(s.t, s.from - 1, s.to) && /\b(if|when|once|after|as soon as)\b/.test(s.low) ? blank(s.from - 1, s.to, `${f.ta}けど`, `${f.ta}のに`, `${f.dict}まで`) : null
  },

  'koto-no': (s) => (/ing\b|\bto\b/.test(s.low) ? blank(s.from, s.to, 'まで', 'から', 'と') : null),
  'koto-dekiru': (s) => closing(s, s.from - 1, /\b(can|able|possible)\b/, (w) => [w.want, w.did, w.mustNot]),
  can: (s) => closing(s, s.from, /\b(can|able)\b/, (w) => [w.want, w.did, w.mustNot], canOf(s.t, s.from)),
  'ta-koto': (s) => closing(s, s.from - 1, /\b(have|has|ever|once)\b|'(ve|s)\b/, (w) => [w.want, w.plan, w.mustNot]),
  tsumori: (s) => closing(s, s.from - 1, /\b(plan|plans|planning|intend|intends|going to|mean to)\b/, (w) => [w.did, w.have, w.mustNot]),
  'you-to-omou': (s) => closing(s, s.from, /\b(thinking (of|about)|planning|going to|think (i'll|i will))/, (w) => [w.did, w.have, w.mustNot]),
  'hou-ga-ii': (s) => (at(s.t, s.from + 1).text === 'ない' ? null : closing(s, s.from, /\b(should|better|ought)\b/, (w) => [w.did, w.plan, w.mustNot])),
  'nakute-mo-ii': (s) =>
    /\b(don't|doesn't|needn't|no need|not necessary|not have) ?(have|need|to)?\b/.test(s.low) && /\b(have to|need|needn't|necessary)\b/.test(s.low)
      ? whole(s, (f, isPolite) => (isPolite ? [`${f.te}はいけません`, `${f.not.slice(0, -1)}ければなりません`, `${f.stem}たくないです`] : [`${f.te}はいけない`, `${f.not.slice(0, -1)}ければならない`, `${f.stem}たくない`]))
      : null,
  'te-ageru': (s) => favour(s, /^(i|we|i'll|we'll)\b/),
  // Somebody who does it for me, not 母に: に would make them the one asked.
  'te-kureru': (s) => (/^(が|は)$/.test(at(s.t, personBefore(s.t, s.from) + 1).text) && !/^(私|僕|わたし|ぼく|俺)$/.test(at(s.t, personBefore(s.t, s.from)).text) ? favour(s, /\b(me|us|my|our)\b/) : null),
  'te-morau': (s) => (at(s.t, personBefore(s.t, s.from) + 1).text === 'に' ? favour(s, /^(i|we) (had|got|have|get|asked)\b|\bfor (me|us)\b/) : null),
  'te-miru': (s) => closing(s, s.from - 1, /\btry\b/, (w) => [w.mustNot, w.have, w.did]),
  nagara: (s) => {
    const f = formsAt(s.t, s.from - 1)
    return f && /\bwhile\b/.test(s.low) ? blank(s.from - 1, s.to, `${f.dict}前に`, `${f.ta}後で`, `${f.not}で`) : null
  },
  naide: (s) => {
    const f = formsAt(s.t, s.from - 1)
    return f && /\bwithout \w+ing\b/.test(s.low) ? blank(s.from - 1, s.to, f.te, `${f.stem}ながら`, `${f.ta}後で`) : null
  },
  sugiru: (s) => {
    const f = adjForms(at(s.t, s.from - 1))
    const polite = at(s.t, s.to).text === 'ます'
    const to = polite ? s.to + 1 : s.to
    if (!f || !isSingle(s.t) || !isLast(s.t, to) || isNegative(s.en) || !/\btoo\b/.test(s.low) || !(polite || s.t[s.from].text.endsWith('る'))) return null
    return blank(s.from - 1, to, ...[f.not, f.was, `${f.root}くなかった`].map((a) => (polite ? `${a}です` : a)))
  },
  'yasui-nikui': (s) => (s.t[s.from].text === s.t[s.from].base && /\b(easy|easily|hard|difficult)\b/.test(s.low) ? blank(s.from, s.to, s.t[s.from].text.endsWith('すい') ? 'にくい' : 'やすい', 'たい', 'たくない') : null),
  'you-ni-naru': (s) => (/\b(able|learned|now|started|become|became|come|came)\b/.test(s.low) ? blank(s.from, s.from + 1, 'ため', '前', 'まで') : null),

  ba: (s) => {
    const adj = adjForms(s.t[s.from])
    const f = adj ? null : formsAt(s.t, s.from)
    if (!/\bif\b/.test(s.low) || /\beven if\b/.test(s.low) || !(adj ?? f)) return null
    return adj ? blank(s.from, s.to, `${adj.is}けど`, `${adj.is}のに`, `${adj.is}から`) : blank(s.from, s.to, `${f!.dict}けど`, `${f!.dict}のに`, `${f!.dict}まで`)
  },
  'to-when': (s) => (/\b(when|whenever|if|every time)\b/.test(s.low) ? blank(s.from, s.to, 'けど', 'のに', 'まで') : null),
  noni: (s) => (/\b(although|though|but|despite)\b/.test(s.low) ? blank(s.from, s.to, 'ので', 'から', 'まで') : null),
  tame: (s) => (/\bto\b/.test(s.low) ? blank(s.from, s.to, '前に', 'まで', 'けど') : null),
  'ni-iku': (s) => (/\b(to|for)\b/.test(s.low) && isVerb(at(s.t, s.from - 1)) ? blank(s.from, s.from + 1, 'を', 'で', 'から') : null),
  kamoshirenai: (s) => (isVerb(at(s.t, s.from - 1)) && !isNegative(s.en) && /\b(might|may|maybe|perhaps|possibly)\b/.test(s.low) && isLast(s.t, s.to) ? (/ん$/.test(textOf(s.t, s.from, s.to)) ? blank(s.from, s.to, 'つもりです', 'ことができます', 'はずがありません') : blank(s.from, s.to, 'つもりだ', 'ことができる', 'はずがない')) : null),
  deshou: (s) => (isVerb(at(s.t, s.from - 1)) && !isNegative(s.en) && /\b(probably|likely|i think|i guess|i suppose)\b/.test(s.low) && isLast(s.t, s.to) ? (s.t[s.from].text === 'でしょ' ? blank(s.from, s.to, 'つもりです', 'ことができます', 'はずがありません') : blank(s.from, s.to, 'つもりだ', 'ことができる', 'はずがない')) : null),
  'sou-looks': (s) => {
    const f = adjForms(at(s.t, s.from - 1))
    // おいしいそう is what someone said, and おいしそう what you see.
    return f && /\b(looks?|seems?)\b/.test(s.low) && !isNegative(s.en) && isDesu(at(s.t, s.to)) ? blank(s.from - 1, s.to, `${f.is}そう`, `${f.root}くなさそう`, `${f.was}そう`) : null
  },
  'sou-hear': (s) => (/\b(i hear|i heard|they say|people say|apparently|i'm told|it is said)\b/.test(s.low) ? blank(s.from, s.to, 'つもり', 'まま', 'だけ') : null),
  hazu: (s) => (isVerb(at(s.t, s.from - 1)) && /\b(should|supposed|must|expected)\b/.test(s.low) ? blank(s.from, s.to, 'つもり', 'まま', 'だけ') : null),

  passive: (s) => turned(s, /\b(was|were|got|been)\b.*\bby\b/, (f) => [f.stem, f.make.slice(0, -1), `${f.stem}たかっ`]),
  causative: (s) => turned(s, /\b(made|let|had)\b/, (f) => [f.stem, f.done.slice(0, -1), `${f.stem}たかっ`]),
}

/** 褒められました: the same past with someone else doing it. `wrong` gives [active, the other voice, wanting], without their endings. */
function turned(s: Spot, en: RegExp, wrong: (f: VerbForms) => string[]): Blank {
  const { t } = s
  const f = formsAt(t, s.from)
  const polite = at(t, s.to).text === 'まし'
  const to = s.to + (polite ? 2 : 1)
  if (!f || at(t, to - 1).text !== 'た' || !isSingle(t) || !isLast(t, to) || isNegative(s.en) || !en.test(s.low)) return null
  const [active, other, wanted] = wrong(f)
  return blank(s.from, to, ...(polite ? [`${active}ました`, `${other}ました`, `${wanted}たです`] : [f.ta, `${other}た`, `${wanted}た`]))
}
/** The last person before `i` who has a particle, or -1 when there is none. */
function personBefore(t: Token[], i: number): number {
  for (let j = i - 1; j > 0; j--) if (/^(が|は|に)$/.test(t[j].text) && isPerson(t[j - 1])) return j - 1
  return -2
}
const isDesu = (k: Token) => k.pos === '助動詞' && (k.base === 'です' || k.base === 'だ')

/**
 * A verb with everything after it, to the end of the sentence: 読む+ことができます. Only for statements about now
 * that aren't a "not", so that the other endings differ in what they say and in nothing else.
 */
function closing(s: Spot, verb: number, en: RegExp, wrong: (w: Endings) => string[], forms = formsAt(s.t, verb)): Blank {
  const { t } = s
  let to = s.to
  while (at(t, to).pos === '助動詞' || at(t, to).text === 'いる' || (/^[てい]$/.test(at(t, to).text) && isVerb(at(t, to - 1)) !== (at(t, to).text === 'い'))) to++
  const text = textOf(t, verb, to)
  if (!forms || !isSingle(t) || !isLast(t, to) || !en.test(s.low) || isNegative(s.en) || /(た|たです|ん|ない|ないです|だろう|でしょう)$/.test(text)) return null
  const polite = /(です|ます)$/.test(text)
  const say = (plainly: string, politely: string) => (polite ? politely : plainly)
  return blank(verb, to, ...wrong({
    f: forms,
    want: `${forms.stem}たい${say('', 'です')}`,
    did: say(forms.ta, `${forms.stem}ました`),
    mustNot: `${forms.te}は${say('いけない', 'いけません')}`,
    mayDo: `${forms.te}もいい${say('', 'です')}`,
    plan: `${forms.dict}つもり${say('だ', 'です')}`,
    have: `${forms.ta}ことが${say('ある', 'あります')}`,
  }))
}
interface Endings { f: VerbForms; want: string; did: string; mustNot: string; mayDo: string; plan: string; have: string }

/** The verb "can" comes from: 話せる is 話す, 食べ|られる is 食べる. */
function canOf(t: Token[], i: number): VerbForms | null {
  if (at(t, i + 1).base === 'られる') return formsAt(t, i)
  const base = t[i].base.slice(0, -2) + ('うくぐすつぬぶむる'['えけげせてねべめれ'.indexOf(t[i].base.at(-2)!)] ?? '')
  return verbForms({ ...t[i], base, text: base, reading: '' })
}

/** あげる, くれる and もらう in the same form: who does it for whom is all they differ in. */
function favour(s: Spot, en: RegExp): Blank {
  const { t, from } = s
  const next = at(t, s.to)
  const rows = next.base === 'ます' ? ['あげ', 'くれ', 'もらい'] : /^[たて]$/.test(next.text) ? ['あげ', 'くれ', 'もらっ'] : isLast(t, s.to) ? ['あげる', 'くれる', 'もらう'] : []
  const verb = t[from + 1].text
  return isSingle(t) && en.test(s.low) && rows.includes(verb) ? blank(from + 1, s.to, ...rows.filter((r) => r !== verb)) : null
}

function goal(s: Spot, verbs: RegExp): Blank {
  const verb = verbAfter(s.t, s.from)
  // With 〜を in between, を would only be said twice; "from" is what から would mean.
  if (!verbs.test(at(s.t, verb).base) || s.t.slice(s.to, verb).some((k) => k.text === 'を') || /\bfrom\b/.test(s.low)) return null
  return swap(s, 'を', 'で', 'から')
}
const isReason = (s: Spot) => /\b(because|since)\b|[,;] so\b|^as\b/.test(s.low)

/** Points that can be asked as "what does this mean?", and what the English has to be saying. */
const MOODS: Record<string, Mood> = {
  ...Object.fromEntries(Object.keys(TENSES).filter((id) => id !== 'i-adj').map((id) => [id, 'plain' as const])),
  tai: 'want',
  'te-kudasai': 'please',
  'naide-kudasai': 'please',
  mashou: 'lets',
  you: 'lets',
  'te-mo-ii': 'may',
  'te-wa-ikenai': 'mustNot',
  nakereba: 'must',
}

/** Wrong translations of the whole line, or null when it isn't safe to make them up. */
function meanings(s: Spot): string[] | null {
  const mood = MOODS[s.id]
  const to = at(s.t, s.to).text === 'です' ? s.to + 1 : s.to
  if (!mood || !isSingle(s.t) || !isLast(s.t, to)) return null
  if (s.id === 'tai' && s.t[s.from].text !== 'たい') return null
  // 時間がなかった: the past of 無い, which the English says with a "not".
  if (s.id === 'katta' && /^(ない|無い)$/.test(s.t[s.from].base)) return null
  if (/^(nakereba|te-wa-ikenai)$/.test(s.id) && /なかった|でした/.test(textOf(s.t, s.from, s.to))) return null
  const clause = readClause(s.en)
  if (!clause || clause.mood !== mood) return null
  const [past, not] = TENSES[s.id] ?? [false, s.id === 'naide-kudasai']
  return clause.past === past && clause.not === not ? clause.others : null
}

function shuffled<T>(input: readonly T[], random: () => number): T[] {
  const a = [...input]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Everything that can be asked about one find. */
function askAbout(s: Spot, line: number, random: () => number): GrammarQuestion[] {
  const out: GrammarQuestion[] = []
  const add = (q: Omit<GrammarQuestion, 'id' | 'line' | 'en' | 'options'>, wrong: string[]) => {
    const options = [...new Set([q.answer, ...wrong])]
    if (options.length > 2) out.push({ id: s.id, line, ...q, options: shuffled(options, random), en: s.en })
  }
  const b = BLANKS[s.id]?.(s)
  if (b) add({ kind: 'fill', before: textOf(s.t, 0, b.from), after: textOf(s.t, b.to), answer: textOf(s.t, b.from, b.to) }, b.wrong)
  const m = meanings(s)
  if (m) add({ kind: 'meaning', before: textOf(s.t), after: '', answer: s.en }, m)
  return out
}

/** "What does this piece do?" for each find of a point, or for its example if the lines don't have it. */
function askUse(id: string, lines: Line[], random: () => number): GrammarQuestion[] {
  const point = GRAMMAR.find((p) => p.id === id)
  if (!point) return []
  const ask = (line: number, en: string, before: string, piece: string, after: string, alsoThere: string[]): GrammarQuestion => {
    const wrong = wrongLabels(id, alsoThere, (ids) => shuffled(ids, random))
    return { id, line, kind: 'use', before, piece, after, options: shuffled([point.short, ...wrong], random), answer: point.short, en }
  }
  const out = lines.flatMap(({ en, tokens: t }, line) => {
    const found = findGrammar(t)
    return found
      .filter((f) => f.id === id)
      .map((f) => {
        const same = found.filter((o) => o.from < f.to && o.to > f.from).map((o) => o.id)
        return ask(line, en, textOf(t, 0, f.from), textOf(t, f.from, f.to), textOf(t, f.to), same)
      })
  })
  if (out.length) return out
  // There's no tokenizer here, so the example says itself which piece it's about.
  const { ja, en, piece } = point.example
  const plain = ja.replace(/\[[^\]]*\]/g, '')
  const at = plain.indexOf(piece)
  return [ask(-1, en, plain.slice(0, at), piece, plain.slice(at + piece.length), [])]
}

/**
 * Up to `max` questions about the focus points, in random order of lines. Every point gets its first
 * question before any gets a second, and lines aren't reused while there are fresh ones. A point always
 * gets one: with nothing to fill in or translate, a single 'use' question.
 */
export function grammarQuestions(lines: Line[], focus: string[], max: number, random: () => number = Math.random): GrammarQuestion[] {
  const ids = [...new Set(focus)]
  const pool = new Map<string, GrammarQuestion[]>(ids.map((id) => [id, []]))
  lines.forEach(({ en, tokens: t }, line) => {
    const low = en.replace(/[’`]/g, "'").trim().toLowerCase()
    for (const found of findGrammar(t)) {
      if (pool.has(found.id)) pool.get(found.id)!.push(...askAbout({ ...found, t, en, low }, line, random))
    }
  })
  for (const id of ids) {
    const asked = pool.get(id)!
    pool.set(id, shuffled(asked.length ? asked : askUse(id, lines, random), random))
  }
  const out: GrammarQuestion[] = []
  const used = (line: number, id?: string) => out.filter((q) => q.line === line && (!id || q.id === id)).length
  while (out.length < max) {
    const before = out.length
    for (const id of ids) {
      // The same point in the same line is the same question, whichever way it's asked.
      const left = pool.get(id)!.filter((q) => !used(q.line, id) && !out.some((o) => o.id === id && o.kind === 'use'))
      const next = left.sort((a, b) => used(a.line) - used(b.line))[0]
      if (next && out.length < max) out.push(next)
    }
    if (out.length === before) break
  }
  return out
}
