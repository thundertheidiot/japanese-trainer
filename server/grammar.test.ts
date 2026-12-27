import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { isNegative, readClause, tenseOf } from './grammar-english.ts'
import { adjForms, verbForms } from './grammar-forms.ts'
import { wrongLabels } from './grammar-labels.ts'
import { chooseGrammar, findGrammar, GRAMMAR, grammarItemId, grammarQuestions, type GrammarQuestion, type Token } from './grammar.ts'
import { afterAnswer } from './schedule.ts'
import type { ItemStat } from './types.ts'

// Many questions over many seeds, which takes a slow CI machine about five seconds.
vi.setConfig({ testTimeout: 60_000 })

// The real tokenizer and dictionary: the rules are only as good as what IPADIC says.
const require = createRequire(import.meta.url)
interface Raw { surface_form: string; basic_form: string; pos: string; pos_detail_1: string; reading?: string }
let tokenize: (text: string) => Token[]

beforeAll(async () => {
  const dicPath = join(dirname(require.resolve('kuromoji/package.json')), 'dict')
  const tokenizer = await new Promise<{ tokenize(s: string): Raw[] }>((resolve, reject) =>
    require('kuromoji').builder({ dicPath }).build((e: unknown, t: { tokenize(s: string): Raw[] }) => (e ? reject(e) : resolve(t))),
  )
  tokenize = (text) =>
    tokenizer.tokenize(text).map((k) => ({ text: k.surface_form, base: k.basic_form, pos: k.pos, detail: k.pos_detail_1, reading: k.reading ?? '' }))
}, 30_000)

const plain = (ja: string) => ja.replace(/\[[^\]]*\]/g, '')
const ids = (ja: string) => findGrammar(tokenize(ja)).map((f) => f.id)
/** The sentence with every use of a point in brackets. */
function mark(id: string, ja: string): string {
  const t = tokenize(ja)
  const found = findGrammar(t).filter((f) => f.id === id)
  return t.map((k, i) => '['.repeat(found.filter((f) => f.from === i).length) + k.text + ']'.repeat(found.filter((f) => f.to === i + 1).length)).join('')
}

/** Sentences with the point in brackets, then near misses without it. */
const CASES: Record<string, { yes: string[]; no: string[] }> = {
  desu: { yes: ['兄は学生[です]。', 'この傘は高い[です]。', 'そう[です]か。'], no: ['兄は学生でした。', '海に行きたいです。', '雨が降るでしょう。', '行くんです。'] },
  wa: { yes: ['兄[は]学生です。', 'ここ[は]静かだ。'], no: ['学校では話しません。', '学生ではない。', '入ってはいけない。', 'では、また。'] },
  ka: { yes: ['駅はどこです[か]。', '明日来ます[か]？'], no: ['誰か来た。', '何か食べる。', 'いいじゃないか。'] },
  no: { yes: ['姉[の]傘です。', '机[の]上に本がある。'], no: ['赤いのをください。', '何をしているの。', 'この本です。', '読むのが好きです。'] },
  janai: { yes: ['私は医者[じゃない]。', '私は医者[じゃありません]。', 'ここは静か[ではない]。', '兄は学生[ではありません]。'], no: ['高くない。', '時間がない。', '医者じゃなかった。', 'いいじゃないか。', '学校では食べない。'] },
  da: { yes: ['今日は休み[だ]。', '猫が好き[だ]よ。'], no: ['本を読んだ。', '静かな部屋。', '休みだった。', 'だから行く。'] },
  mo: { yes: ['弟[も]学生です。', 'これ[も]買いました。'], no: ['食べてもいい。', '誰もいない。', '何も食べない。', 'もう帰る。', 'とても高い。', '一つもない。', '犬も猫も好きです。'] },
  ne: { yes: ['暑いです[ね]。', 'いい人だよ[ね]。'], no: ['また来てね。', '猫が寝ている。'] },
  yo: { yes: ['安いです[よ]。', '明日行く[よ]。'], no: ['早く行こうよ。', '見てよ。', '本を読む。', 'よく食べる。'] },
  'i-adj': { yes: ['[安い]傘を買いました。', '兄は[いい]人です。'], no: ['傘は安い。', '赤いのがいい。', 'お金がない人。', '寒い時は寝る。', '静かな部屋。'] },
  'na-adj': { yes: ['静か[な]部屋です。', '好き[な]本は何ですか。'], no: ['大きな犬です。', '雨なので帰ります。', '行くな。', 'ここは静かなので好きです。'] },
  datta: { yes: ['昨日は休み[でした]。', '部屋は静か[だった]。'], no: ['行きませんでした。', '休みだったら行く。', '本を読んだ。', '今日は休みです。'] },
  kunai: { yes: ['この傘は[高くない]。', '今日は[寒くありません]。', '[よくない]です。'], no: ['高くなかった。', '学生じゃない。', '行かない。', '高くないですか。', '時間が少ない。'] },
  katta: { yes: ['昨日は[寒かった]です。', '[よかった]ね。'], no: ['傘を買った。', '寒くなかった。', '安かったら買う。', '友達と会った。', '海に行きたかった。'] },
  janakatta: { yes: ['試験は[難しくなかった]。', '兄は学生[じゃなかった]。', '学生[ではありませんでした]。', '[寒くありませんでした]。'], no: ['行かなかった。', '時間がなかった。', '行きませんでした。', '難しくない。'] },

  ga: { yes: ['雨[が]降っています。', '公園に犬[が]いる。', '山[が]見える。'], no: ['猫が好きです。', '高いですが、買います。', '日本語が話せます。', '水が飲みたい。', '泳ぐことができます。'] },
  'ga-suki': { yes: ['猫[が]好きです。', '日本語[が]分かります。', '新しい車[が]ほしい。', 'テニス[が]とても上手です。'], no: ['兄が上手です。', '駅前に店ができました。', '雨が降る。', '好きな人がいます。'] },
  'aru-iru': { yes: ['公園に犬が[い]ます。', '机の上に本が[ある]。', '兄は家に[いる]。', '時間が[あり]ません。'], no: ['本を読んでいる。', 'これは本ではありません。', '高くありません。', 'お金がいる。', '日本に行ったことがある。', 'ある日、友達が来た。', '友達にあった。'] },
  'ni-place': { yes: ['兄は東京[に]住んでいます。', '机の上[に]本がある。', '家[に]います。'], no: ['家に帰る。', '七時に起きる。', '友達に会う。', '前に会った。', '先生になる。', '日曜日にパーティーがある。'] },
  masu: { yes: ['パンを食べ[ます]。', '水を飲んでい[ます]。'], no: ['食べました。', '食べません。', 'ありがとうございます。', 'お願いします。', '行きましょう。'] },
  o: { yes: ['手紙[を]書きます。', '日本語[を]勉強する。'], no: ['水をください。', '道を歩く。', '家を出る。'] },
  masen: { yes: ['肉を食べ[ません]。', '分かり[ません]よ。'], no: ['食べませんでした。', 'お茶を飲みませんか。', '学生じゃありません。', '寒くありません。', 'すみません。', '入ってはいけません。', '雨かもしれません。', '行かなければなりません。'] },
  mashita: { yes: ['映画を見[ました]。'], no: ['見ます。', '見ませんでした。', '見た。', 'ありがとうございました。', '見ましたら話します。'] },
  masendeshita: { yes: ['何も食べ[ませんでした]。'], no: ['食べません。', '休みでした。', '学生じゃありませんでした。', '寒くありませんでした。'] },
  'ni-goal': { yes: ['来年、日本[に]行きます。', '家[に]帰る。', '傘をかばん[に]入れました。', '駅[に]着いた。'], no: ['買い物に行きます。', '友達に会いに行く。', '一緒に行く。', '家にいる。', '三時に来る。', 'すぐに行く。', '前に行った。'] },
  e: { yes: ['駅[へ]行きます。'], no: ['父への手紙です。', '駅に行きます。', '部屋が広い。'] },
  'ni-time': { yes: ['七時[に]起きます。', '月曜日[に]会いましょう。', '六時半[に]帰る。', '夏[に]海へ行く。'], no: ['家に帰る。', '春になる。', '一週間に三回走る。', '三日前に来た。', '一年に一回行く。', '友達に会う。'] },
  'de-place': { yes: ['図書館[で]勉強します。', '公園[で]遊ぶ。', '家の前[で]待つ。', '本屋[で]辞書を買った。'], no: ['バスで行く。', '水を飲んで寝る。', '学校では話しません。', '後で行く。', '一人で食べる。', 'これは家で、あれは店です。', '静かで広い部屋。'] },
  'de-means': { yes: ['バス[で]学校に行きます。', '日本語[で]話します。', '箸[で]食べる。'], no: ['図書館で読む。', '本を読んで寝る。', '車で寝る。', '一人で行く。', '雨で休む。'] },
  'to-with': { yes: ['友達[と]昼ご飯を食べました。', '母[と]話します。', '彼女[と]一緒に行く。'], no: ['いいと思います。', '父と母がいます。', '春になると暖かい。', '行くと言った。', '卵と牛乳を買う。', 'これは彼と同じです。'] },
  'to-and': { yes: ['卵[と]牛乳を買いました。', '父[と]母がいます。'], no: ['友達と公園で遊ぶ。', 'いいと思う。', '友達と一緒に行く。', '夏になると暑い。'] },
  'kara-from': { yes: ['九時[から]働きます。', '東京[から]来ました。', '友達[から]手紙をもらった。'], no: ['寒いから帰る。', '雨だから行かない。', '食べてから寝る。', 'だから行かない。', '休みですから。'] },
  made: { yes: ['駅[まで]歩きました。', '五時[まで]働く。'], no: ['明日までに読む。', '雨がやむまで待つ。'] },
  'ni-person': { yes: ['母[に]花をあげました。', '友達[に]会う。', '先生[に]聞きました。'], no: ['家に電話がある。', '母に聞いてもらう。', '学校に行く。', '七時に会う。', '先生に言われた。'] },
  kudasai: { yes: ['水[をください]。', 'りんごを三つ[ください]。'], no: ['見てください。', 'お待ちください。', '来ないでください。'] },

  dict: { yes: ['私も[行く]。', '明日[帰る]よ。', '本を[読む]から、静かにして。'], no: ['行く人が多い。', '本がある。', '行くな。', '行きます。', '行くことが好きです。', '食べる前に手を洗って。'] },
  nai: { yes: ['野菜を食べ[ない]。', '分から[ない]よ。'], no: ['時間がない。', '高くない。', '食べないでください。', '行かなければならない。', '雨かもしれない。', '行かない？', '食べてはいけない。', '学生じゃない。', '時間が少ない。', 'つまらない。'] },
  ta: { yes: ['友達に[会った]。', '本を[読んだ]。', '昨日[買った]本。'], no: ['休みだ。', '食べたい。', '高かった。', '会いました。', '行かなかった。', '会ったら話す。', '行った方がいい。', '行ったことがある。', '休みだった。', 'また来る。'] },
  nakatta: { yes: ['何も買わ[なかった]。'], no: ['高くなかった。', '時間がなかった。', '学生じゃなかった。', '買わない。', '行かなければならなかった。'] },
  tai: { yes: ['海に行き[たい]です。', '帰り[たく]ない。', '水が飲み[たかっ]た。'], no: ['見た。', '食べた。', '頭がいたい。', '猫みたいだ。', '冷たい水。'] },
  mashou: { yes: ['帰り[ましょう]。', '帰り[ましょう]か。'], no: ['雨が降るでしょう。', '帰ろう。', '帰りました。'] },
  masenka: { yes: ['お茶を飲み[ませんか]。', '散歩し[ませんか]。'], no: ['分かりませんか。', '兄は来ませんか。', '飲みません。', '飲みましたか。'] },
  te: { yes: ['朝[起きて]、水を飲みます。', '手紙を[書いて]寝た。', '本を[読んで]寝ます。'], no: ['ペンで書きます。', '見てください。', '見ている。', '見てから寝る。', '見てもいい。', '寒くて眠い。', '寝てます。', '見て、お母さん！', '急いで、もう行くよ。', 'これは本で、あれはペンだ。'] },
  'te-kudasai': { yes: ['名前を書い[てください]。', '本を読ん[でください]。'], no: ['水をください。', '来ないでください。', '書いて。'] },
  'te-iru': { yes: ['新聞を読ん[でい]ます。', '猫が寝[ている]。', '猫が寝[てる]。', '寝[て]ます。', '東京に住ん[でいる]。'], no: ['家にいる。', '寝て、起きる。', '出る。', '捨てる。'] },
  'te-kara': { yes: ['手を洗っ[てから]食べます。'], no: ['寒いから帰る。', '寝ているから静かにして。', '洗ったから食べる。'] },
  'te-mo-ii': { yes: ['座っ[てもいい]ですか。', '飲ん[でもいい]。'], no: ['とてもいい。', '私もいいです。', '行かなくてもいい。', '食べてもおいしくない。'] },
  'te-wa-ikenai': { yes: ['写真を撮っ[てはいけません]。', '入っ[てはいけない]。', '見[ちゃだめ]。', '飲ん[じゃだめ]だ。'], no: ['行かなくてはいけない。', '行けない。', '猫はだめだ。'] },
  'naide-kudasai': { yes: ['ドアを開け[ないでください]。'], no: ['開けてください。', '開けないで寝る。'] },

  'kara-because': { yes: ['寒い[から]、窓を閉めます。', '雨だ[から]帰る。', '休みです[から]。'], no: ['駅から歩く。', '見てから帰る。', '今日から始まる。', 'だから帰る。', '会議はいつから？'] },
  node: { yes: ['雨な[ので]、家にいます。', '寒い[ので]帰ります。'], no: ['赤いのです。', 'ペンで書く。', '寒いから帰る。'] },
  kedo: { yes: ['高いです[が]、おいしいです。', '高い[けど]買う。', '行きました[けど]、休みでした。'], no: ['雨が降る。', '私が行きます。', 'ちょっと高いですが。', 'すみませんが、駅はどこですか。'] },
  toki: { yes: ['子供の[とき]、犬がいました。', '寝る[時]に電気を消す。', '暇な[とき]に読みます。', '若かった[時]、東京にいた。'], no: ['その時、雨が降った。', '七時に寝る。', '時々行く。', '時計を買う。', '時が過ぎた。'] },
  'mae-ato': { yes: ['寝る[前に]本を読みます。', '食べた[後で]寝ます。', '食事の[前に]手を洗う。'], no: ['家の前に車がある。', '三年前に来た。', '後で行く。', '前に会った。'] },
  naru: { yes: ['外が[暗くなり]ました。', '先生[になり]たいです。', '静か[になっ]た。'], no: ['気になる。', '家に帰る。', '行かなければならない。', '大きくする。', '早く寝る。', '日本に来て三年になる。'] },
  yori: { yes: ['電車はバス[より]速いです。', '犬[より]猫の方が好きです。'], no: ['駅から歩く。', 'もっと速い。'] },
  relative: { yes: ['昨日[買った本]を読みます。', '眼鏡を[かけている人]は兄です。', '肉を[食べない人]もいる。', '明日[来る友達]は誰ですか。'], no: ['食べる前に洗う。', '食べることが好きだ。', '寒い日です。', '静かな人。', '行くつもりです。', 'ある人が来た。', '行く時に買う。', '休みだった。'] },
  'to-quote': { yes: ['明日は晴れる[と思い]ます。', '行く[と言っ]た。', 'いい[とは思わ]ない。', '行く[って言っ]た。'], no: ['友達と行く。', 'そう思います。', '行こうと思います。', '母を思う。'] },
  tara: { yes: ['駅に着い[たら]電話します。', '安かっ[たら]買う。', '本を読ん[だら]寝る。', '休みだっ[たら]行く。'], no: ['着いた。', '薬を飲んだらどう？', '新しい皿を買う。', 'もしかしたら行く。', '見たらだめだ。'] },
  you: { yes: ['少し[休もう]。', '早く[食べよう]よ。', '[帰ろう]か。'], no: ['帰りましょう。', '雨が降るでしょう。', '行こうと思う。', '雨のようだ。', '雨だろう。'] },
  nakereba: { yes: ['早く起き[なければなりません]。', '行か[なければいけない]。', '行か[なくてはいけない]。', 'もう行か[なきゃ]。', '寝[なくちゃ]。', '行か[ないといけない]。'], no: ['行ってはいけない。', '行かない。', '行けなければ話して。', '行かなくてもいい。'] },
  'koto-no': { yes: ['本を読む[の]が好きです。', '泳ぐ[こと]は楽しい。', '猫が寝る[の]を見た。'], no: ['泳ぐことができます。', '日本に行ったことがある。', '赤いのがいい。', '姉の傘です。', '行くのに時間がかかる。'] },
  'koto-dekiru': { yes: ['日本語を話す[ことができ]ます。', '泳ぐ[ことができる]。'], no: ['日本語ができます。', '泳ぐことが好きです。', '行ったことがある。'] },
  can: { yes: ['漢字が[読め]ます。', '明日は[行け]ない。', '刺身が[食べられ]ます。', '早く[起きられ]なかった。'], no: ['パンを食べます。', '犬に食べられた。', '入ってはいけない。', '先生に褒められた。', '山が見える。', '電気をつける。'] },
  'ta-koto': { yes: ['日本に行っ[たことがある]。', '山に登っ[たことがあり]ません。', 'この本を読ん[だことがある]。'], no: ['行くことがある。', '面白いことがある。', '行ったことを話す。'] },
  tsumori: { yes: ['日本に行く[つもり]です。', '行かない[つもり]だ。'], no: ['雪が積もりました。', '行く予定です。'] },
  'you-to-omou': { yes: ['日本に[行こうと思っ]ています。', '本を[読もうと思う]。'], no: ['いいと思う。', '行こうとした。', '行こう。'] },
  'hou-ga-ii': { yes: ['早く[寝た方がいい]です。', '[行かないほうがいい]。'], no: ['犬の方がいい。', '寝てもいい。', '猫の方が好き。'] },
  'nakute-mo-ii': { yes: ['行か[なくてもいい]です。', '食べ[なくても大丈夫]。'], no: ['行ってもいい。', '行かなくてはいけない。', '高くなくてもいい。'] },
  'te-ageru': { yes: ['本を読ん[であげ]た。', '手伝っ[てあげる]。'], no: ['花をあげました。', '手を上げる。'] },
  'te-kureru': { yes: ['友達が手伝っ[てくれ]ました。', '姉が作っ[てくれる]。'], no: ['本をくれた。', '見てください。', '日が暮れる。'] },
  'te-morau': { yes: ['母に作っ[てもらい]ました。', '友達に来[てもらう]。'], no: ['本をもらいました。', '手伝ってくれた。'] },
  'te-miru': { yes: ['行っ[てみ]ます。', '食べ[てみ]たい。', '読ん[でみる]。'], no: ['座って見る。', '映画を見た。'] },
  'te-shimau': { yes: ['財布を忘れ[てしまい]ました。', '全部食べ[ちゃっ]た。', '本を読ん[でしまっ]た。'], no: ['店が閉まりました。', '見ちゃだめだ。', '赤ちゃんが寝た。'] },
  'te-oku': { yes: ['切符を買っ[ておき]ます。', '読ん[でおい]た。'], no: ['ここに置く。', '机に置いた。'] },
  nagara: { yes: ['音楽を聞き[ながら]勉強する。'], no: ['残念ながら行けない。', '聞いて勉強する。'] },
  naide: { yes: ['朝ご飯を食べ[ないで]出かけた。'], no: ['食べないでください。', '行かないで！', '見ないでね。', '食べない。'] },
  tari: { yes: ['本を読ん[だり]散歩し[たり]します。'], no: ['読んだ。', '足りない。', '二人で行く。'] },
  sugiru: { yes: ['この部屋は広[すぎ]ます。', '食べ[すぎ]た。', '静か[すぎる]。'], no: ['八時過ぎに行く。', '夏が過ぎた。'] },
  'yasui-nikui': { yes: ['この字は読み[やすい]です。', '歩き[にくい]靴だ。', '使い[やすかっ]た。'], no: ['この店は安い。', '肉が食べたい。', '難しい。'] },
  'you-ni-naru': { yes: ['漢字が読める[ようになり]ました。', '毎日走る[ようになっ]た。'], no: ['静かになった。', '行くことになった。', '夢のようになった。', '歩くようにする。'] },
  ba: { yes: ['[安ければ]買います。', '春に[なれば]咲く。', '薬を[飲めば]治る。'], no: ['行かなければならない。', '行けばいい。', '場所はどこ。', '例えば犬だ。'] },
  'to-when': { yes: ['春になる[と]暖かい。', 'ボタンを押す[と]、ドアが開く。'], no: ['いいと思う。', '行くと言った。', '友達と行く。', '行かないといけない。', '行くといい。', '行こうとする。'] },
  noni: { yes: ['雨な[のに]、出かけた。', '安い[のに]買わない。', '勉強した[のに]分からない。'], no: ['この本は切るのに使う。'] },
  shi: { yes: ['安い[し]、おいしいです。', '雨だ[し]、帰ろう。'], no: ['電話した。', '話します。', '少し食べる。'] },
  tame: { yes: ['日本語を話す[ために]練習する。'], no: ['母のために作る。', '雨のため休みです。', '雨が降ったために休む。'] },
  'ni-iku': { yes: ['友達に会い[に行き]ます。', '本を買い[に来]た。', '買い物[に行く]。'], no: ['学校に行く。', '友達に会う。', '一緒に行く。', 'すぐに来る。'] },
  kamoshirenai: { yes: ['雨が降る[かもしれません]。', '兄は学生[かもしれない]。'], no: ['そうかも。', '知れない。', '何も知らない。'] },
  deshou: { yes: ['明日は晴れる[でしょう]。', '兄は学生[だろう]。'], no: ['行きましょう。', '帰ろう。', '学生です。'] },
  'sou-looks': { yes: ['この料理はおいし[そう]です。', '雨が降り[そう]だ。', '元気[そう]ですね。'], no: ['雨だそうです。', '来るそうだ。', 'おいしいそうです。', 'そうです。', 'そう思う。'] },
  'sou-hear': { yes: ['明日は雨だ[そう]です。', '兄は来る[そう]だ。', 'この店はおいしい[そう]です。'], no: ['おいしそうです。', 'そうですか。', '雨が降りそうだ。'] },
  hazu: { yes: ['バスは来る[はず]です。', '店は安い[はず]だ。'], no: ['来るはずがない。', '恥ずかしい。', '外す。'] },
  passive: { yes: ['先生に[褒められ]ました。', '雨に[降られ]た。', '犬に[食べられ]た。', '名前を[呼ばれる]。'], no: ['刺身が食べられます。', '漢字が読める。', '雪に触れる。', '本を忘れた。'] },
  causative: { yes: ['子供に野菜を[食べさせ]ます。', '学生に本を[読ませる]。'], no: ['母に見せる。', '友達に知らせる。', '話せます。'] },
}

describe('syllabus', () => {
  it('has unique ids, and teaches what a point needs before the point', () => {
    const seen = new Set<string>()
    for (const p of GRAMMAR) {
      expect(seen.has(p.id), p.id).toBe(false)
      for (const need of p.needs ?? []) expect(seen.has(need), `${p.id} needs ${need}`).toBe(true)
      seen.add(p.id)
    }
  })
  it('shows each point in its own example, with readings on every kanji', () => {
    for (const p of GRAMMAR) {
      expect(ids(plain(p.example.ja)), p.id).toContain(p.id)
      expect(p.example.ja.replace(/[\p{Script=Han}々]+\[[ぁ-ゖ]+\]/gu, ''), p.id).not.toMatch(/\p{Script=Han}|\[/u)
    }
  })
})

describe('findGrammar', () => {
  it('has cases for every point', () => {
    expect(Object.keys(CASES).sort()).toEqual(GRAMMAR.map((p) => p.id).sort())
  })
  it.each(Object.entries(CASES))('finds %s, and not what looks like it', (id, { yes, no }) => {
    for (const ja of yes) expect(mark(id, ja.replace(/[[\]]/g, ''))).toBe(ja)
    for (const ja of no) expect(mark(id, ja)).toBe(ja)
  })
  it('gives nested ranges, outer first', () => {
    const t = tokenize('昨日買った本を読みます。')
    const found = findGrammar(t).filter((f) => ['relative', 'ta'].includes(f.id))
    expect(found.map((f) => [f.id, t.slice(f.from, f.to).map((k) => k.text).join('')])).toEqual([['relative', '買った本'], ['ta', '買った']])
  })
  it('copes with nothing, noise and unknown words', () => {
    expect(findGrammar([])).toEqual([])
    for (const ja of ['。', 'です', 'は', 'た', 'ABC 123', 'ググる。', 'ないないない', 'もももも', 'てもいい']) expect(() => ids(ja)).not.toThrow()
  })
})

describe('chooseGrammar', () => {
  const now = Date.UTC(2026, 0, 10)
  const day = 24 * 60 * 60 * 1000
  const stat = (box: number, due: number, last = now - day): ItemStat => ({ box, due, seen: 3, misses: 0, last })
  const known = (...points: string[]) => Object.fromEntries(points.map((id) => [grammarItemId(id), stat(4, now + 5 * day)]))

  it('starts at the beginning and goes in order', () => {
    expect(chooseGrammar({}, now)).toMatchObject({ introduce: { id: 'desu' }, practise: [] })
    expect(chooseGrammar(known('desu'), now).introduce?.id).toBe('wa')
  })
  it('skips points whose needs are not met yet, or were forgotten', () => {
    // か needs です; の needs nothing.
    expect(chooseGrammar({ ...known('wa'), 'grammar:desu': stat(0, now) }, now).introduce?.id).toBe('no')
  })
  it('introduces nothing while three points are shaky', () => {
    const shaky = { 'grammar:desu': stat(1, now + day), 'grammar:wa': stat(1, now + day), 'grammar:ka': stat(1, now + day) }
    expect(chooseGrammar(shaky, now).introduce).toBeNull()
    expect(chooseGrammar({ ...shaky, 'grammar:ka': stat(2, now + 2 * day) }, now).introduce?.id).toBe('no')
  })
  it('practises what is due, missed ones first, then shaky ones, at most four', () => {
    const missed = afterAnswer(stat(4, now - day, now - 5 * day), false, now - 2 * day)
    const stats = {
      ...known('mo'),
      'grammar:desu': stat(1, now + day),
      'grammar:wa': stat(3, now - day),
      'grammar:no': missed,
    }
    expect(chooseGrammar(stats, now).practise.map((p) => p.id)).toEqual(['no', 'wa', 'desu'])
    const all = Object.fromEntries(GRAMMAR.map((p) => [grammarItemId(p.id), stat(3, now - day)]))
    expect(chooseGrammar(all, now)).toMatchObject({ introduce: null })
    expect(chooseGrammar(all, now).practise).toHaveLength(4)
  })
})

describe('conjugation', () => {
  const verb = (ja: string) => tokenize(ja).find((k) => k.pos === '動詞')!
  it('conjugates each kind of verb', () => {
    const table: [string, string][] = [
      ['会います', '会う 会わない 会って 会った 会おう'],
      ['書きます', '書く 書かない 書いて 書いた 書こう'],
      ['行きます', '行く 行かない 行って 行った 行こう'],
      ['泳ぎます', '泳ぐ 泳がない 泳いで 泳いだ 泳ごう'],
      ['話します', '話す 話さない 話して 話した 話そう'],
      ['待ちます', '待つ 待たない 待って 待った 待とう'],
      ['死にます', '死ぬ 死なない 死んで 死んだ 死のう'],
      ['遊びます', '遊ぶ 遊ばない 遊んで 遊んだ 遊ぼう'],
      ['飲みます', '飲む 飲まない 飲んで 飲んだ 飲もう'],
      ['作ります', '作る 作らない 作って 作った 作ろう'],
      ['帰る', '帰る 帰らない 帰って 帰った 帰ろう'],
      ['入る', '入る 入らない 入って 入った 入ろう'],
      ['見ます', '見る 見ない 見て 見た 見よう'],
      ['食べる', '食べる 食べない 食べて 食べた 食べよう'],
      ['寝る', '寝る 寝ない 寝て 寝た 寝よう'],
      ['来ます', '来る 来ない 来て 来た 来よう'],
      ['します', 'する しない して した しよう'],
    ]
    for (const [ja, want] of table) {
      const f = verbForms(verb(ja))!
      expect([f.dict, f.not, f.te, f.ta, f.let].join(' ')).toBe(want)
    }
    expect(verbForms(verb('本がある'))).toMatchObject({ not: 'ない', wasNot: 'なかった', ta: 'あった' })
    expect(verbForms(verb('水をください'))).toBeNull()
  })
  it('knows that いい changes as よい', () => {
    expect(adjForms(tokenize('いい')[0])).toMatchObject({ is: 'いい', not: 'よくない', was: 'よかった' })
    expect(adjForms(tokenize('時間がない').at(-1)!)).toBeNull()
  })
})

describe('reading the English', () => {
  it('tells the tense, or says it cannot', () => {
    for (const s of ['I ate bread.', "He's already gone home.", "I didn't go.", 'Did you see it?', 'She was tired.', 'We have finished.']) expect(tenseOf(s), s).toBe('past')
    for (const s of ['I eat bread.', "I'm tired.", "It's cold, isn't it?", 'I will go.', 'I have a dog.', 'The shop is closed.']) expect(tenseOf(s), s).toBe('present')
    for (const s of ['I read a book.', 'I think he left.', 'I put it here.', 'I would go.']) expect(tenseOf(s), s).toBeNull()
  })
  it('sees a "not", but not in "isn\'t it?"', () => {
    expect(isNegative("I don't know.")).toBe(true)
    expect(isNegative('Nobody came.')).toBe(true)
    expect(isNegative("It's hot, isn't it?")).toBe(false)
  })
  it('rewrites short sentences only', () => {
    expect(readClause('My brother went to school.')).toMatchObject({
      past: true,
      others: ['My brother goes to school.', "My brother doesn't go to school.", "My brother didn't go to school."],
    })
    expect(readClause("I'm not a doctor.")?.others).toEqual(["I'm a doctor.", 'I was a doctor.', "I wasn't a doctor."])
    expect(readClause('I want to go home.')).toMatchObject({ mood: 'want', others: ["I don't want to go home.", 'I went home.', "I won't go home."] })
    for (const s of ['I went home because it was late.', 'I went yesterday.', "I didn't eat anything.", 'Please tell me your name.', "I think he'll come.", 'I blorped it.', 'He used to be quiet.', 'Is it far?']) {
      expect(readClause(s), s).toBeNull()
    }
  })
})

describe('grammarQuestions', () => {
  const line = (ja: string, en: string) => ({ ja, en, tokens: tokenize(ja) })
  /** Random numbers that are the same on every run. */
  const seeded = (seed = 1) => () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const ask = (id: string, ja: string, en: string) => grammarQuestions([line(ja, en)], [id], 5, seeded())
  /** Questions over many seeds, since fill and meaning compete for the same line. */
  const kinds = (id: string, ja: string, en: string): Partial<Record<GrammarQuestion['kind'], GrammarQuestion>> => {
    const out: Partial<Record<GrammarQuestion['kind'], GrammarQuestion>> = {}
    for (let i = 1; i < 20; i++) for (const q of grammarQuestions([line(ja, en)], [id], 1, seeded(i * 7919))) out[q.kind] = q
    return out
  }

  const LINES: [ja: string, en: string][] = [
    ['姉は医者です。', 'My sister is a doctor.'],
    ['昨日は休みでした。', 'Yesterday was a day off.'],
    ['弟も学生です。', 'My brother is a student too.'],
    ['毎朝七時に起きます。', 'I get up at seven every morning.'],
    ['図書館で本を読みました。', 'I read a book at the library.'],
    ['友達と海に行きました。', 'I went to the sea with a friend.'],
    ['水を飲みたいです。', 'I want to drink water.'],
    ['ここに名前を書いてください。', 'Please write your name here.'],
    ['寒いから、窓を閉めます。', "It's cold, so I'll close the window."],
    ['寝る前に本を読む。', 'I read a book before I go to bed.'],
    ['昨日買った傘は安くなかった。', "The umbrella I bought yesterday wasn't cheap."],
    ['父は新聞を読んでいます。', 'My father is reading the newspaper.'],
    ['早く帰らなければなりません。', 'I have to go home early.'],
    ['駅に着いたら電話します。', "I'll call when I get to the station."],
  ]

  it('gives well-formed questions with exactly one right option', () => {
    for (let seed = 1; seed < 30; seed++) {
      const questions = grammarQuestions(LINES.map(([ja, en]) => line(ja, en)), GRAMMAR.map((p) => p.id), 99, seeded(seed * 104729))
      expect(questions.length).toBeGreaterThan(20)
      for (const q of questions) {
        if (q.line < 0) continue // the syllabus's own example, tested below
        const [ja, en] = LINES[q.line]
        expect(q.en).toBe(en)
        expect(q.options.filter((o) => o === q.answer), JSON.stringify(q)).toHaveLength(1)
        expect(new Set(q.options).size).toBe(q.options.length)
        expect(q.options.length).toBeGreaterThanOrEqual(3)
        if (q.kind === 'fill') expect(q.before + q.answer + q.after).toBe(ja)
        else if (q.kind === 'meaning') expect([q.before, q.after, q.answer]).toEqual([ja, '', en])
        else expect(q.before + q.piece + q.after).toBe(ja)
        // は/が, に/へ and から/ので are often both fine.
        for (const pair of [['は', 'が'], ['に', 'へ'], ['から', 'ので'], ['けど', 'が'], ['とき', 'たら']]) {
          if (pair.includes(q.answer)) expect(q.options.filter((o) => pair.includes(o)), JSON.stringify(q)).toHaveLength(1)
        }
      }
    }
  })
  it('conjugates the whole word for endings that change it', () => {
    expect(ask('ta', '友達に会った。', 'I met a friend.')[0]).toBeDefined()
    expect(kinds('ta', '友達に会った。', 'I met a friend.').fill?.options.toSorted()).toEqual(['会う', '会った', '会わない', '会わなかった'].toSorted())
    expect(ask('te-mo-ii', 'ここに座ってもいいですか。', 'Is it okay to sit here?')[0].options).toContain('座ってはいけません')
  })
  it('asks what a line means', () => {
    const q = kinds('tai', '家に帰りたいです。', 'I want to go home.').meaning
    expect(q?.options.toSorted()).toEqual(['I want to go home.', "I don't want to go home.", 'I went home.', "I won't go home."].toSorted())
  })
  it('asks no fill or meaning where the English does not settle it', () => {
    // "I'm tired" for a past form, "Don't you…?" for a plain question, a tense English hides.
    for (const [id, ja, en] of [
      ['ta', '疲れた。', "I'm tired."],
      ['ta', '本を読んだ。', 'I read a book.'],
      ['masu', '明日来ますか。', "Aren't you coming tomorrow?"],
      ['mashita', '分かりました。', 'I see.'],
      ['mo', '私も行きます。', "I'm going."],
      ['te-iru', '兄は結婚しています。', 'My brother is married.'],
      ['wa', '日曜日は休みです。', 'Sunday is a day off.'],
    ]) {
      expect(ask(id, ja, en).map((q) => q.kind), ja).toEqual(['use'])
    }
  })
  it('leaves out options that could be right as well', () => {
    expect(ask('masu', '音が聞こえますか。', 'Do you hear the sound?')[0].options).not.toContain('ません')
    expect(ask('ni-place', '机の上に本がある。', 'There is a book on the desk.')[0].options).not.toContain('で')
    expect(ask('de-means', '日本語で話します。', 'I speak in Japanese.')[0].options).not.toContain('を')
    expect(ask('ni-time', '五時に終わります。', 'It ends at five.')[0].options).not.toContain('で')
    expect(ask('to-with', '友達と話しました。', 'I talked with a friend.')[0].options).not.toContain('に')
  })
  it('falls back on what the piece does, once, preferring a line of the story', () => {
    const story = [line('兄は学生です。', 'My brother is a student.'), line('疲れた。', "I'm tired.")]
    const [q, ...more] = grammarQuestions(story, ['ta'], 5, seeded())
    expect(more).toEqual([])
    expect(q).toMatchObject({ id: 'ta', line: 1, kind: 'use', before: '', piece: '疲れた', after: '。', answer: 'did (casual)', en: "I'm tired." })
    expect(grammarQuestions(story, ['toki'], 5, seeded())).toMatchObject([{ id: 'toki', line: -1, kind: 'use', before: '子供の', piece: 'とき', answer: 'when' }])
    // Not when there's something better to ask.
    expect(grammarQuestions(story, ['desu'], 5, seeded()).map((x) => x.kind)).not.toContain('use')
  })
  it('keeps the order of focus when there are more points than max', () => {
    expect(grammarQuestions([line('兄は学生です。', 'My brother is a student.')], ['toki', 'desu', 'node', 'kedo'], 3, seeded()).map((q) => q.id)).toEqual(['toki', 'desu', 'node'])
  })
  it('has a question for every point, with or without a line for it', () => {
    const byShort = new Map(GRAMMAR.map((p) => [p.short, p.id]))
    expect(byShort.size).toBe(GRAMMAR.length)
    for (const p of GRAMMAR) {
      const ja = plain(p.example.ja)
      const t = tokenize(ja)
      const found = findGrammar(t)
      const own = found.find((f) => f.id === p.id)!
      const text = (from: number, to: number) => t.slice(from, to).map((k) => k.text).join('')
      const there = found.filter((f) => f.id !== p.id && f.from < own.to && f.to > own.from).map((f) => f.id)
      for (let seed = 1; seed < 15; seed++) {
        const alone = grammarQuestions([], [p.id], 5, seeded(seed * 7919))
        expect(alone, p.id).toHaveLength(1)
        const [q] = alone
        expect(q).toMatchObject({ id: p.id, line: -1, kind: 'use', answer: p.short, en: p.example.en })
        // The syllabus names the same piece as the finder does.
        expect([q.before, q.piece, q.after]).toEqual([text(0, own.from), text(own.from, own.to), text(own.to, t.length)])
        expect(q.options).toHaveLength(4)
        expect(new Set(q.options).size).toBe(4)
        expect(q.options.filter((o) => o === p.short)).toHaveLength(1)
        for (const o of q.options) expect(there, `${p.id}: ${o}`).not.toContain(byShort.get(o))
        const inStory = grammarQuestions([line(ja, p.example.en)], [p.id], 5, seeded(seed * 7919))
        expect(inStory.length, p.id).toBeGreaterThan(0)
        for (const s of inStory) expect([s.id, s.line]).toEqual([p.id, 0])
      }
    }
  })
  it('never offers labels that come to the same thing, or belong to the same tokens', () => {
    const pairs = [['kara-because', 'node'], ['ni-goal', 'e'], ['masu', 'dict'], ['mashou', 'you'], ['ni-place', 'de-place'], ['mashita', 'ta'], ['toki', 'tara'], ['wa', 'ga'], ['aru-iru', 'datta'], ['ni-person', 'o']]
    const short = (id: string) => GRAMMAR.find((p) => p.id === id)!.short
    for (const [a, b] of [...pairs, ...pairs.map(([x, y]) => [y, x])]) {
      for (let seed = 1; seed < 60; seed++) expect(grammarQuestions([], [a], 1, seeded(seed * 7919))[0].options, a).not.toContain(short(b))
    }
    // Whatever else the finder sees on the same tokens is left out too.
    const all = GRAMMAR.map((p) => p.id)
    expect(wrongLabels('desu', [], (ids) => ids)).toHaveLength(3)
    expect(wrongLabels('desu', all.filter((id) => id !== 'mashou'), (ids) => ids)).toEqual([short('mashou')])
  })

  /** One story a day: learns what chooseGrammar says, asked by grammarQuestions, without any story lines. */
  function study(days: number, max: number, right: (day: number) => boolean) {
    const stats: Record<string, ItemStat | undefined> = {}
    const introducedOn: number[] = []
    let idle = 0
    for (let day = 0; day < days; day++) {
      const now = Date.UTC(2026, 0, 1) + day * 24 * 60 * 60 * 1000
      const { introduce, practise } = chooseGrammar(stats, now)
      if (introduce) introducedOn.push(day)
      const focus = [...(introduce ? [introduce] : []), ...practise].map((p) => p.id)
      const questions = grammarQuestions([], focus, max, seeded(day + 1))
      expect(questions.map((q) => q.id)).toEqual(focus.slice(0, max))
      if (!focus.length && introducedOn.length < GRAMMAR.length) idle++
      for (const q of questions) stats[grammarItemId(q.id)] = afterAnswer(stats[grammarItemId(q.id)], right(day), now)
    }
    return { met: Object.keys(stats).length, introducedOn, idle, stats }
  }
  it('takes a perfect learner through the whole syllabus', () => {
    for (const max of [3, 5]) {
      const { met, introducedOn, idle } = study(200, max, () => true)
      expect(met).toBe(GRAMMAR.length)
      // Nothing is introduced twice, and there's no day without anything to do on the way.
      expect(introducedOn).toHaveLength(GRAMMAR.length)
      expect(idle).toBe(0)
    }
  })
  it('never leaves a learner who often misses without a way on', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const random = seeded(seed * 104729)
      const { met, idle } = study(1500, 5, () => random() < 0.7)
      expect(met).toBe(GRAMMAR.length)
      expect(idle).toBe(0)
      // Even wrong for months, then right: the way on opens again.
      const late = study(400, 5, (day) => day > 120)
      expect(late.met).toBe(GRAMMAR.length)
      expect(late.idle).toBe(0)
    }
  })
  it('spreads over the focus points and lines, and stops at max', () => {
    const lines = LINES.map(([ja, en]) => line(ja, en))
    const some = grammarQuestions(lines, ['desu', 'o', 'ni-time'], 4, seeded())
    expect(some.slice(0, 3).map((q) => q.id)).toEqual(['desu', 'o', 'ni-time'])
    expect(some).toHaveLength(4)
    expect(new Set(some.map((q) => `${q.id} ${q.line}`)).size).toBe(4)
    expect(grammarQuestions(lines, ['nope'], 5)).toEqual([])
    expect(grammarQuestions(lines, ['desu'], 0)).toEqual([])
    expect(some).toEqual(grammarQuestions(lines, ['desu', 'o', 'ni-time'], 4, seeded()))
  })
})

describe('found in review', () => {
  const fills = (id: string, ja: string, en: string) => grammarQuestions([{ ja, en, tokens: tokenize(ja) }], [id], 5).filter((q) => q.kind === 'fill')
  it("doesn't call が wrong with verbs that mean can", () => {
    expect(fills('o', '日本語を話せます。', 'I can speak Japanese.')).toEqual([])
    expect(fills('o', 'この漢字を読めます。', 'I can read this kanji.')).toEqual([])
    expect(fills('o', 'この紙を切れますか。', 'Can you cut this paper?').flatMap((q) => q.options)).not.toContain('が')
    expect(fills('o', '本を読みます。', 'I read a book.')).toHaveLength(1)
  })
  it('asks who does what for whom, and what you see or hear', () => {
    const options = (id: string, ja: string, en: string) => fills(id, ja, en)[0]?.options.toSorted()
    expect(options('te-kureru', '友達が手伝ってくれました。', 'My friend helped me.')).toEqual(['あげ', 'くれ', 'もらい'].toSorted())
    // 母に手伝ってくれた would need somebody else who helped her.
    expect(options('te-kureru', '手伝ってくれました。', 'He helped me.')).toBeUndefined()
    expect(options('sou-looks', 'このケーキはおいしそうです。', 'This cake looks delicious.')).toContain('おいしいそう')
    expect(options('can', '漢字が読めます。', 'I can read kanji.')).toEqual(['読めます', '読みたいです', '読みました', '読んではいけません'].toSorted())
    // Not when the English says something else than the ending offers.
    expect(options('can', '漢字が読めました。', 'I could read the kanji.')).toBeUndefined()
    expect(options('passive', '先生に褒められました。', 'My teacher praised me.')).toBeUndefined()
  })
  it('takes a vehicle for the means only when it gets you somewhere', () => {
    for (const ja of ['電車で本を読みました。', 'バスでパンを食べた。', '電車でメールを送りました。']) expect(ids(ja)).not.toContain('de-means')
    for (const ja of ['電車で学校に行きます。', 'バスで帰った。', '車で旅行します。', 'ペンで名前を書きます。']) expect(ids(ja)).toContain('de-means')
  })
})
