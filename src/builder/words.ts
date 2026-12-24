/** The words sentences are built from. `ja` uses 漢字[かんじ] furigana markup. */

export interface Noun {
  /** As written, without markup. Also how it's found among the studied words. */
  id: string
  ja: string
  /** For the label under a word you haven't studied. */
  gloss: string
  /** What it can be used as, see the slots in frames.ts. */
  tags: string[]
  /** "the teacher", as a subject or object. */
  en: string
  /** "me", where it differs from `en`. */
  object?: string
  /** "a teacher", after "there is". */
  some?: string
  /** "dogs", after "like". */
  any?: string
  /** "my friend's". Only these can own something. */
  whose?: string
  /** "book", after "my friend's". Only these can be owned. */
  bare?: string
  /** Places: "at the station", "to the station", "from the station". */
  at?: string
  to?: string
  from?: string
  plural?: boolean
}

const noun = (ja: string, gloss: string, tags: string, en: string, more: Partial<Noun> = {}): Noun => ({
  id: ja.replace(/\[[^\]]*\]/g, ''), ja, gloss, tags: tags.split(' '), en, ...more,
})
const place = (ja: string, gloss: string, tags: string, en: string, at = `at ${en}`, to = `to ${en}`, from = `from ${en}`, more: Partial<Noun> = {}) =>
  noun(ja, gloss, tags, en, { at, to, from, ...more })

export const NOUNS: Noun[] = [
  noun('私[わたし]', 'I', 'who me', 'I', { object: 'me', whose: 'my' }),
  noun('父[ちち]', 'my father', 'who person', 'my father', { whose: "my father's" }),
  noun('母[はは]', 'my mother', 'who person', 'my mother', { whose: "my mother's" }),
  noun('兄[あに]', 'my older brother', 'who person', 'my older brother', { whose: "my older brother's" }),
  noun('姉[あね]', 'my older sister', 'who person', 'my older sister', { whose: "my older sister's" }),
  noun('友達[ともだち]', 'friend', 'who person asked', 'my friend', { whose: "my friend's" }),
  noun('先生[せんせい]', 'teacher', 'who person asked there job', 'the teacher', { whose: "the teacher's", some: 'a teacher' }),
  noun('彼[かれ]', 'he', 'who person asked', 'he', { object: 'him', whose: 'his' }),
  noun('彼女[かのじょ]', 'she', 'who person asked', 'she', { object: 'her', whose: 'her' }),
  noun('田中[たなか]さん', 'Tanaka (a name)', 'who person asked', 'Tanaka', { whose: "Tanaka's" }),
  noun('医者[いしゃ]', 'doctor', 'job there', 'the doctor', { some: 'a doctor' }),
  noun('犬[いぬ]', 'dog', 'animal liked wanted', 'the dog', { some: 'a dog', any: 'dogs' }),
  noun('猫[ねこ]', 'cat', 'animal liked wanted', 'the cat', { some: 'a cat', any: 'cats' }),

  place('学校[がっこう]', 'school', 'place goal come meet building work walk', 'the school', 'at school', 'to school', 'from the school', { some: 'a school' }),
  place('家[いえ]', 'house, home', 'place goal back room', 'the house', 'at home', 'home', 'from home', { bare: 'house' }),
  place('日本[にほん]', 'Japan', 'place goal back come live liked study', 'Japan', 'in Japan', 'to Japan', 'from Japan', { any: 'Japan' }),
  place('町[まち]', 'town', 'place goal back come live meet shop district', 'the town', 'in town', 'to town', 'from town'),
  place('東京[とうきょう]', 'Tokyo', 'goal back come live meet shop', 'Tokyo', 'in Tokyo', 'to Tokyo', 'from Tokyo'),
  place('ここ', 'here', 'come spot live meet', 'here', 'here', 'here', 'from here'),
  place('そこ', 'there', 'spot meet goal', 'there', 'there', 'there', 'from there'),
  place('あそこ', 'over there', 'meet goal shop yonder', 'over there', 'over there', 'over there', 'from over there'),
  place('駅[えき]', 'station', 'goal come meet building shop walk stop', 'the station', undefined, undefined, undefined, { some: 'a station' }),
  place('店[みせ]', 'shop', 'goal building meet work shop', 'the shop', undefined, undefined, undefined, { some: 'a shop' }),
  place('公園[こうえん]', 'park', 'goal meet eat outside walk', 'the park', 'in the park'),
  place('図書館[としょかん]', 'library', 'goal meet study building walk', 'the library', undefined, undefined, undefined, { some: 'a library' }),
  place('部屋[へや]', 'room', 'room enter study', 'the room', 'in the room'),
  place('テーブル', 'table', 'surface', 'the table', 'on the table'),
  place('椅子[いす]', 'chair', 'seat', 'the chair', 'on the chair'),

  noun('本[ほん]', 'book', 'read gift small liked wanted bought', 'a book', { bare: 'book', some: 'a book', any: 'books' }),
  noun('手紙[てがみ]', 'letter', 'read written gift small', 'a letter', { bare: 'letter', some: 'a letter' }),
  noun('写真[しゃしん]', 'photo', 'looked gift small', 'a photo', { bare: 'photo', some: 'a photo' }),
  noun('花[はな]', 'flower', 'looked gift small liked bought', 'flowers', { some: 'flowers', any: 'flowers', plural: true }),
  noun('傘[かさ]', 'umbrella', 'gift small used wanted bought', 'an umbrella', { bare: 'umbrella', some: 'an umbrella' }),
  noun('車[くるま]', 'car', 'looked used wanted vehicle bought', 'a car', { bare: 'car', some: 'a car' }),
  noun('電車[でんしゃ]', 'train', 'vehicle ridden awaited', 'the train'),
  noun('バス', 'bus', 'vehicle ridden awaited', 'the bus'),
  noun('映画[えいが]', 'movie', 'watched liked', 'a movie', { any: 'movies' }),
  noun('テレビ', 'TV', 'watched', 'TV'),
  noun('名前[なまえ]', 'name', 'said told', 'the name', { bare: 'name' }),
  noun('話[はなし]', 'story', 'heard grasped', 'the story', { bare: 'story' }),
  noun('日本語[にほんご]', 'Japanese', 'language liked grasped', 'Japanese', { any: 'Japanese' }),
  noun('英語[えいご]', 'English', 'language liked grasped', 'English', { any: 'English' }),
  noun('道[みち]', 'way, road', 'told', 'the way'),
  noun('ペン', 'pen', 'pen small used', 'a pen', { bare: 'pen', some: 'a pen' }),
  noun('パン', 'bread', 'food bought', 'bread', { any: 'bread' }),
  noun('魚[さかな]', 'fish', 'food liked bought', 'fish', { any: 'fish' }),
  noun('卵[たまご]', 'egg', 'food bought', 'eggs', { any: 'eggs', plural: true }),
  noun('水[みず]', 'water', 'drink small wanted', 'water', { some: 'water', any: 'water' }),
  noun('お茶[ちゃ]', 'tea', 'drink liked', 'tea', { any: 'tea' }),
]

export interface Time {
  id: string
  ja: string
  gloss: string
  en: string
  /** `bare` times take no particle; a clock needs に; a day may have it. */
  kind: 'bare' | 'clock' | 'day'
  /** The tense it forces. */
  tense?: 'now' | 'past' | 'future'
}
const time = (ja: string, gloss: string, en: string, kind: Time['kind'], tense?: Time['tense']): Time => ({ id: ja.replace(/\[[^\]]*\]/g, ''), ja, gloss, en, kind, tense })

export const TIMES: Time[] = [
  time('昨日[きのう]', 'yesterday', 'yesterday', 'bare', 'past'),
  time('明日[あした]', 'tomorrow', 'tomorrow', 'bare', 'future'),
  time('毎日[まいにち]', 'every day', 'every day', 'bare', 'now'),
  time('日曜日[にちようび]', 'Sunday', 'on Sunday', 'day', 'past'),
  time('七時[しちじ]', "seven o'clock", 'seven', 'clock'),
  time('九時[くじ]', "nine o'clock", 'nine', 'clock'),
  time('五時[ごじ]', "five o'clock", 'five', 'clock'),
]

export const ASKED = {
  what: { id: '何', ja: '何[なに]', gloss: 'what' },
  where: { id: 'どこ', ja: 'どこ', gloss: 'where' },
  who: { id: '誰', ja: '誰[だれ]', gloss: 'who' },
}
