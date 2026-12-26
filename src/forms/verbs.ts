import { verbForms, type VerbForms } from '../../server/grammar-forms'
import { alignFurigana, type Segment } from '../lib/japanese/furigana'

export interface Verb {
  dict: string
  reading: string
  meaning: string
  /** What it changes like: 'ru' for 食べる, its last kana for 飲む and the like, 'irregular' for する and 来る. */
  kind: string
}

/** Common verbs of every kind. Beginner ones come first, for when there are no cards to go by. */
const LIST = `食べる たべる to eat|飲む のむ to drink|行く いく to go|見る みる to see|読む よむ to read|書く かく to write|話す はなす to speak|聞く きく to listen, ask|買う かう to buy|待つ まつ to wait
する する to do|来る くる to come|寝る ねる to sleep|起きる おきる to get up|帰る かえる to go home|泳ぐ およぐ to swim|遊ぶ あそぶ to play|作る つくる to make|入る はいる to go in|死ぬ しぬ to die
会う あう to meet|使う つかう to use|歌う うたう to sing|洗う あらう to wash|払う はらう to pay|手伝う てつだう to help|習う ならう to learn|笑う わらう to laugh|働く はたらく to work|歩く あるく to walk
弾く ひく to play (an instrument)|置く おく to put|急ぐ いそぐ to hurry|脱ぐ ぬぐ to take off|貸す かす to lend|消す けす to turn off|出す だす to take out|探す さがす to look for|直す なおす to fix|返す かえす to give back
持つ もつ to hold|立つ たつ to stand|勝つ かつ to win|呼ぶ よぶ to call|選ぶ えらぶ to choose|運ぶ はこぶ to carry|休む やすむ to rest|頼む たのむ to ask for|住む すむ to live (somewhere)|踏む ふむ to step on
乗る のる to get on|座る すわる to sit down|送る おくる to send|取る とる to take|走る はしる to run|切る きる to cut|知る しる to get to know|登る のぼる to climb|触る さわる to touch|売る うる to sell
出る でる to go out|教える おしえる to teach|覚える おぼえる to memorise|忘れる わすれる to forget|開ける あける to open|閉める しめる to close|着る きる to wear|借りる かりる to borrow|考える かんがえる to think|捨てる すてる to throw away
見せる みせる to show|止める とめる to stop|始める はじめる to begin|集める あつめる to collect|調べる しらべる to look up|信じる しんじる to believe|降りる おりる to get off|入れる いれる to put in|助ける たすける to help, save|決める きめる to decide`

const katakana = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
const formsOf = (dict: string, reading: string): VerbForms => verbForms({ text: dict, base: dict, pos: '動詞', detail: '自立', reading: katakana(reading) })!

function kindOf(dict: string, reading: string): string {
  if (/^(する|来る)$/.test(dict)) return 'irregular'
  return formsOf(dict, reading).stem === dict.slice(0, -1) ? 'ru' : dict.slice(-1)
}

export const VERBS: Verb[] = LIST.split(/[|\n]/).map((line) => {
  const [, dict, reading, meaning] = /^(\S+) (\S+) (.+)$/.exec(line)!
  return { dict, reading, meaning, kind: kindOf(dict, reading) }
})

/** Every kind there is, with its verbs. */
export const KINDS = new Map([...new Set(VERBS.map((v) => v.kind))].map((kind) => [kind, VERBS.filter((v) => v.kind === kind)]))

/** These look like 食べる and change like 作る. */
export const looksLikeRu = (v: Verb): boolean => v.kind === 'る' && /[いきぎしじちにひびみりえけげせぜてでねへべめれ]る$/.test(v.reading)

/** One form of a verb, as it's written and as it's read. */
export function conjugate(v: Verb, form: (f: VerbForms) => string): { text: string; reading: string; segments: Segment[] } {
  const text = form(formsOf(v.dict, v.reading))
  let reading: string
  if (v.dict === '来る') reading = form(formsOf('くる', 'くる'))
  else {
    let same = 0
    while (same < v.dict.length && v.dict.at(-1 - same) === v.reading.at(-1 - same)) same++
    reading = v.reading.slice(0, v.reading.length - same) + text.slice(v.dict.length - same)
  }
  return { text, reading, segments: alignFurigana(text, reading) }
}
