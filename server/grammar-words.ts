/**
 * Words that settle what a particle does, for the finder and the questions. IPADIC doesn't say that
 * 図書館 is a place or バス something to ride, so で after them can't be told apart without a list.
 * A word that's missing here only means a use goes unnoticed.
 */

const words = (s: string) => new Set(s.split(' '))

export const TIME = /^(.*曜日?|週末|誕生日|正月|お正月|クリスマス|春|夏|秋|冬|春休み|夏休み|冬休み|一月|二月|三月|四月|五月|六月|七月|八月|九月|十月|十一月|十二月|一時|二時|正午)$/
/** Counters that name a point in time after a number. 時間 and 週間 are lengths. */
export const CLOCK = /^(時|時半|分|日|月|年|世紀)$/
export const PLACE = words(
  'ここ そこ あそこ どこ 家 うち 学校 大学 高校 教室 図書館 駅 店 レストラン 喫茶店 カフェ 部屋 台所 公園 病院 銀行 会社 事務所 町 街 村 市 国 海 川 山 森 庭 プール ホテル トイレ スーパー デパート コンビニ 映画館 美術館 空港 郵便局 塾 教会 神社 温泉 動物園 歯医者 建物 場所 道 橋 駐車場 スタジアム ビーチ 食堂 世界 外国 田舎 外 日本 東京 京都 大阪 アメリカ イギリス 中国 韓国 フランス ドイツ',
)
/** 本屋, 動物園, 会議室; not the 長所 and 立場 that sound alike. */
export const PLACE_END = /[^長短立](屋|館|園|駅|店|室|場|所|院|校|寺|村|町|島|県|市|港)$/
/** After "X の": 机の上, 家の中. */
export const SPOT = words('上 下 中 前 後ろ 隣 となり 横 間 そば 近く 外 裏 右 左 向こう')
/** Things to ride, and what they are the means of. */
export const VEHICLE = words('バス 電車 車 自動車 自転車 タクシー 船 飛行機 地下鉄 新幹線 バイク')
export const TRAVEL = words('行く いく 来る くる 帰る かえる 着く つく 戻る もどる 向かう 出かける 通う 運ぶ 回る 旅行 移動 通勤 通学 出勤')
export const MEANS = words(
  'バス 電車 車 自動車 自転車 タクシー 船 飛行機 地下鉄 新幹線 バイク 箸 はし フォーク スプーン ナイフ ペン 鉛筆 えんぴつ はさみ パソコン コンピューター 電話 携帯 スマホ メール 手 歩き',
)
/** 日本語, 英語. 国語 and 単語 aren't things you speak in, but nobody writes those with で. */
export const LANGUAGE = /.語$/
export const PERSON = words(
  '私 わたし 僕 ぼく 俺 あなた 君 彼 彼女 彼ら 誰 だれ みんな 皆 皆さん 友達 友だち 先生 学生 医者 母 父 お母さん お父さん 兄 姉 弟 妹 お兄さん お姉さん 両親 親 家族 兄弟 息子 娘 夫 妻 子供 子ども 女の子 男の子 赤ちゃん 恋人 おじいさん おばあさん 犬 猫 人 警察 店員',
)
export const BE_THERE = words('ある いる 住む')
export const STAY = words('座る すわる 泊まる 立つ')
export const GO = words('行く いく 来る くる 帰る かえる 着く つく 入る はいる 戻る もどる 乗る のる 向かう 登る 上がる 出かける 置く 入れる 引っ越す')
/** With these a に may also say what for: 狩りに行く, スキーに行く. */
export const ERRAND = words('行く いく 来る くる 出かける')
export const TO_PERSON = words('あげる 会う あう 聞く 話す 教える 言う 見せる 貸す 送る 渡す 頼む 答える 返す 電話 紹介 質問 相談')
/** With these, を marks what you go along or leave, not what is acted on. */
export const ALONG = words('歩く 出る 渡る 通る 走る 飛ぶ 泳ぐ 曲がる 降りる 下りる 離れる 過ぎる 行く 来る 帰る 散歩 卒業 出発 登る 上がる 回る 旅行')
/** Things you do together, so asking 〜ませんか about them is an invitation. */
export const TOGETHER = words('行く いく 食べる 飲む 見る 遊ぶ 帰る 来る 入る 座る 休む 歩く 踊る 歌う 会う')
export const LIKED = words('好き 大好き 嫌い 大嫌い 上手 下手 得意 苦手 欲しい ほしい 分かる わかる できる 出来る')
export const SKILL = words('上手 下手 得意 苦手 分かる わかる できる 出来る')
/** Things you need rather than have, when kana いる may be 要る. */
export const NEEDED = words('お金 金 時間 助け 手伝い 許可 切符 券 ビザ 傘 勇気 必要 準備 予約')

/** Nouns that turn the description before them into another pattern: 食べる前, 行く時間. */
export const NOT_DESCRIBED = words('方 ほう 前 後 あと 途中 通り 度 間 限り 代わり 他 予定 場合 うち 所 ところ 訳 わけ はず 時 とき 頃 ころ 為 上 中 以上 くせ 時間 結果 気 一方 必要 つもり 際 理由 可能 番 音 甲斐 意味 声 匂い')

/** "Can" as one word, of verbs like 話す: 話せる. Ones that are also a verb of their own, such as 入れる, are left out. */
export const CAN = words(
  '読める 話せる 書ける 行ける 会える 買える 飲める 泳げる 歩ける 使える 作れる 乗れる 帰れる 待てる 持てる 遊べる 走れる 言える 歌える 払える 直せる 探せる 選べる 登れる 運べる 貸せる 送れる 座れる 眠れる 働ける 聞ける 弾ける',
)
/** Verbs like 食べる that are commonly said with "can". Their 〜られる is also the passive. */
export const CAN_RARERU = words('食べる 寝る 起きる 見る 出る 来る 覚える 借りる 着る 信じる 決める やめる 開ける 閉める 考える 降りる 教える 変える')

/** Verbs that sound like 話せる and 読める but don't mean "can". */
export const NOT_CAN = words(
  '食べる 見える 聞こえる 消える 生える 増える 冷える 燃える 終える 考える 教える 覚える 答える 変える 迎える 伝える 開ける つける 付ける 続ける 出かける 助ける 負ける 逃げる 上げる あげる 投げる 見せる 乗せる 寝る 出る 捨てる 立てる 建てる 育てる 始める 決める 止める やめる 集める 閉める 褒める 辞める 晴れる 生まれる 遅れる 忘れる 疲れる 壊れる 汚れる 倒れる 濡れる 流れる 別れる 揺れる 入れる くれる 慣れる 離れる 隠れる 現れる 売れる 切れる 折れる 割れる 溶ける 避ける 届ける 見つける 調べる 比べる 並べる 痩せる 似る 混ぜる 当てる 訪れる',
)
