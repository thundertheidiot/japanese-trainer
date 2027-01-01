/** The syllabus: what each piece of grammar does, in teaching order. Import it through grammar.ts. */

export interface GrammarPoint {
  id: string
  name: string
  /** A few words, for a label. */
  short: string
  /** One to three plain sentences for a beginner. */
  explain: string
  /** `ja` uses 漢字[かんじ] furigana markup. `piece` is the point in it, without markup. */
  example: { ja: string; en: string; piece: string }
  /** Points to have answered right before this one is introduced. */
  needs?: string[]
}

const point = (id: string, name: string, short: string, explain: string, ja: string, piece: string, en: string, needs?: string[]): GrammarPoint => ({
  id,
  name,
  short,
  explain,
  example: { ja, en, piece },
  ...(needs && { needs }),
})

/** Headings for the list, each with the point it starts at. */
export const GRAMMAR_SECTIONS: { title: string; from: string }[] = [
  { title: 'Saying what something is', from: 'desu' },
  { title: 'Being and doing', from: 'ga' },
  { title: 'Plain forms', from: 'dict' },
  { title: 'Asking, wanting, suggesting', from: 'tai' },
  { title: 'Joining sentences', from: 'kara-because' },
  { title: 'Can, have done, plan to', from: 'koto-no' },
  { title: 'Doing things for each other', from: 'te-ageru' },
  { title: 'Adding to a verb', from: 'te-miru' },
  { title: 'Conditions, reasons and guesses', from: 'ba' },
  { title: 'Who does it to whom', from: 'passive' },
]

/** Uses of particles practiced by building sentences, in the order they are brought in there: by how much can be said with them. */
export const PARTICLE_POINTS = ['wa', 'o', 'ni-goal', 'de-place', 'ni-person', 'to-with', 'ni-place', 'ga', 'no', 'ni-time', 'de-means', 'ga-suki', 'mo', 'kara-from', 'made', 'to-and', 'naru']
/** Verb forms to practice, in the order they are brought in. */
export const FORM_POINTS = ['masu', 'masen', 'mashita', 'nai', 'te', 'ta', 'nakatta', 'tai', 'you', 'ba', 'can', 'passive', 'causative']

/** Particles get one entry per job, since that's what has to be learned: に does four things here. */
export const GRAMMAR: GrammarPoint[] = [
  // Saying what something is
  point('desu', '〜です', 'is, am, are (polite)', 'Goes at the end and says what something is, like "is", "am" or "are". It also makes a sentence polite, which is why it can follow words like 高い that need no "is".', '姉[あね]は医者[いしゃ]です。', 'です', 'My older sister is a doctor.'),
  point('wa', 'は (topic)', 'what we are talking about', 'Marks what the sentence is about; the rest says something about it. It is written は but said "wa".', '田中[たなか]さんは学生[がくせい]です。', 'は', 'Tanaka is a student.', ['desu']),
  point('ka', '〜か', 'makes a question', 'Put at the end, it turns a sentence into a question. The word order stays the same.', '駅[えき]はどこですか。', 'か', 'Where is the station?', ['desu']),
  point('no', 'の (linking nouns)', "of, 's", 'Links two nouns: the first one says whose, what kind or which. In "A の B" the main thing is B.', 'これは姉[あね]の傘[かさ]です。', 'の', "This is my older sister's umbrella."),
  point('janai', '〜じゃない', 'is not', 'Says that something is not so, after a noun or a word like 静か. The polite form is じゃありません, and では can stand in for じゃ in either one.', '私[わたし]は医者[いしゃ]じゃありません。', 'じゃありません', "I'm not a doctor.", ['desu']),
  point('da', '〜だ', 'is, am, are (casual)', 'The casual です. Use it after a noun or a word like 静か, but not after words like 高い.', '今日[きょう]は休[やす]みだ。', 'だ', "Today is a day off.", ['desu']),
  point('mo', 'も', 'too, also', 'Says that the same goes for this one too. It takes the place of は, が or を.', '弟[おとうと]も学生[がくせい]です。', 'も', 'My younger brother is a student too.', ['wa']),
  point('ne', '〜ね', "isn't it?, right?", 'At the end, it looks for agreement, like "isn\'t it?" or "right?".', '今日[きょう]は暑[あつ]いですね。', 'ね', "It's hot today, isn't it?"),
  point('yo', '〜よ', 'telling you something', 'At the end, it says "I\'m telling you this": something the listener may not know or should notice. English often has no word for it.', 'この店[みせ]は安[やす]いですよ。', 'よ', 'This shop is cheap, you know.'),
  point('i-adj', '〜い + noun', 'describing with an い word', 'Describing words that end in い go right in front of the noun, with nothing in between.', '安[やす]い傘[かさ]を買[か]いました。', '安い', 'I bought a cheap umbrella.'),
  point('na-adj', '〜な + noun', 'describing with な', 'Another group of describing words, like 静か and きれい, needs な before the noun.', '静[しず]かな部屋[へや]ですね。', 'な', "It's a quiet room, isn't it?", ['i-adj']),
  point('datta', '〜でした・〜だった', 'was, were', 'The past of です is でした, and the past of だ is だった. Both say what something was.', '昨日[きのう]は休[やす]みでした。', 'でした', 'Yesterday was a day off.', ['desu', 'da']),
  point('kunai', '〜くない', 'is not (い words)', 'For describing words in い, change い to くない to say "not". いい becomes よくない.', 'この傘[かさ]は高[たか]くない。', '高くない', "This umbrella isn't expensive.", ['i-adj', 'janai']),
  point('katta', '〜かった', 'was (い words)', 'For describing words in い, change い to かった to talk about the past. いい becomes よかった. Add です to be polite.', '昨日[きのう]は寒[さむ]かったです。', '寒かった', 'It was cold yesterday.', ['i-adj', 'datta']),
  point('janakatta', '〜じゃなかった・〜くなかった', 'was not', 'ない itself changes to なかった for the past. So じゃない becomes じゃなかった, and くない becomes くなかった.', '試験[しけん]は難[むずか]しくなかった。', '難しくなかった', "The exam wasn't difficult.", ['janai', 'kunai', 'katta']),

  // Being and doing
  point('ga', 'が (subject)', 'who or what does it', 'Marks who or what does something or is a certain way, often when that is the new information. は marks a topic you are already talking about.', '雨[あめ]が降[ふ]っています。', 'が', "It's raining.", ['wa']),
  point('ga-suki', 'が with 好き, 分かる…', 'what you like, want, understand', 'With words like 好き, 上手, ほしい, 分かる and できる, the thing you like, want or understand takes が. English makes it the object: "I like cats".', '私[わたし]は猫[ねこ]が好[す]きです。', 'が', 'I like cats.', ['ga']),
  point('aru-iru', 'ある・いる', 'there is, to have', 'Both say that something exists, is somewhere, or that you have it. Use いる for people and animals, ある for things and plants.', '公園[こうえん]に犬[いぬ]がいます。', 'い', "There's a dog in the park.", ['ga']),
  point('ni-place', 'に (where it is)', 'in, at, on', 'Marks where someone or something is. It goes with words like いる, ある and 住む (to live).', '兄[あに]は東京[とうきょう]に住[す]んでいます。', 'に', 'My older brother lives in Tokyo.', ['aru-iru']),
  point('masu', '〜ます', 'do, will do (polite)', 'The polite ending for actions. It covers both what you do regularly and what you will do.', '毎朝[まいあさ]パンを食[た]べます。', 'ます', 'I eat bread every morning.'),
  point('o', 'を', 'what the action is done to', 'Marks the thing the action is done to: what you eat, read or buy. It is said "o".', '手紙[てがみ]を書[か]きます。', 'を', 'I will write a letter.', ['masu']),
  point('masen', '〜ません', "don't, won't (polite)", 'Change ます to ません to say that someone does not or will not do something.', '私[わたし]は肉[にく]を食[た]べません。', 'ません', "I don't eat meat.", ['masu']),
  point('mashita', '〜ました', 'did (polite)', 'Change ます to ました to say that something happened or was done.', '昨日[きのう]、映画[えいが]を見[み]ました。', 'ました', 'I watched a movie yesterday.', ['masu']),
  point('masendeshita', '〜ませんでした', "didn't (polite)", 'Add でした to ません to say that someone did not do something.', '朝[あさ]ご飯[はん]を食[た]べませんでした。', 'ませんでした', "I didn't eat breakfast.", ['masen', 'mashita']),
  point('ni-goal', 'に (where it ends up)', 'to, into, onto', 'Marks the place you go to, arrive at or get into, or where you put something.', '来年[らいねん]、日本[にほん]に行[い]きます。', 'に', "I'm going to Japan next year.", ['masu']),
  point('e', 'へ', 'to, towards', 'Marks the direction you are heading in. With words like 行く it can nearly always be swapped with に. It is said "e".', '駅[えき]へ行[い]きます。', 'へ', "I'm going to the station.", ['ni-goal']),
  point('ni-time', 'に (when)', 'at, on, in a time', 'Marks a time you can point to on a clock or calendar: 七時に, 月曜日に. Words like 今日, 明日 and 毎日 do not take it.', '七時[しちじ]に起[お]きます。', 'に', 'I get up at seven.', ['masu']),
  point('de-place', 'で (where it happens)', 'at, in', 'Marks the place where someone does something. For where something simply is, use に.', '図書館[としょかん]で勉強[べんきょう]します。', 'で', 'I study at the library.', ['ni-place', 'masu']),
  point('de-means', 'で (what you use)', 'by, with, in', 'Marks what you use to do something: a vehicle, a tool or a language.', 'バスで学校[がっこう]に行[い]きます。', 'で', 'I go to school by bus.', ['masu']),
  point('to-with', 'と (together with)', 'with someone', 'Marks the person you do something with.', '友達[ともだち]と昼[ひる]ご飯[はん]を食[た]べました。', 'と', 'I had lunch with a friend.', ['masu']),
  point('to-and', 'と (listing)', 'and', 'Joins nouns into a complete list, like "and". It only joins nouns, not sentences.', '卵[たまご]と牛乳[ぎゅうにゅう]を買[か]いました。', 'と', 'I bought eggs and milk.', ['no']),
  point('kara-from', 'から (from)', 'from, since', 'After a noun, it marks where or when something starts.', '九時[くじ]から働[はたら]きます。', 'から', 'I work from nine.', ['masu']),
  point('made', 'まで', 'until, as far as', 'Marks where or when something ends. It often pairs up with から.', '駅[えき]まで歩[ある]きました。', 'まで', 'I walked to the station.', ['kara-from']),
  point('ni-person', 'に (to a person)', 'to someone', 'Marks the person you give, tell, show or ask something. You also "meet to" a person: 友達に会う.', '母[はは]に花[はな]をあげました。', 'に', 'I gave flowers to my mother.', ['o']),
  point('kudasai', '〜をください', 'please give me', 'Asks for a thing, for example in a shop.', '水[みず]をください。', 'をください', 'Water, please.', ['o']),

  // Plain forms
  point('dict', 'plain form', 'do, will do (casual)', 'The form you find in a dictionary. Used at the end, it is the casual ます. It is also the form many other patterns build on.', '私[わたし]も行[い]く。', '行く', "I'm going too.", ['masu']),
  point('nai', '〜ない', "don't, won't (casual)", 'The casual ません. It says that someone does not or will not do something: 食べる becomes 食べない, 飲む becomes 飲まない.', '弟[おとうと]は野菜[やさい]を食[た]べない。', 'ない', "My younger brother doesn't eat vegetables.", ['dict', 'masen']),
  point('ta', '〜た', 'did (casual)', 'The casual ました. For some verbs the sound changes on the way: 飲む becomes 飲んだ, 書く becomes 書いた.', '昨日[きのう]、友達[ともだち]に会[あ]った。', '会った', 'I met a friend yesterday.', ['dict', 'mashita']),
  point('nakatta', '〜なかった', "didn't (casual)", 'The casual ませんでした. ない changes to なかった for the past.', '昨日[きのう]は何[なに]も買[か]わなかった。', 'なかった', "I didn't buy anything yesterday.", ['nai', 'ta']),

  // Asking, wanting, suggesting
  point('tai', '〜たい', 'want to', 'Swap ます for たい to say what you want to do. From then on it changes like 高い: たくない, たかった.', '海[うみ]に行[い]きたいです。', 'たい', 'I want to go to the sea.', ['masu', 'kunai']),
  point('mashou', '〜ましょう', "let's, shall we", 'Suggests doing something together. With か it asks "shall we?" or "shall I?".', '一緒[いっしょ]に帰[かえ]りましょう。', 'ましょう', "Let's go home together.", ['masu']),
  point('masenka', '〜ませんか', "won't you?, shall we?", 'Invites someone politely. It looks like "don\'t you?", but asking it this way leaves room to say no.', 'お茶[ちゃ]を飲[の]みませんか。', 'ませんか', 'Would you like to have some tea?', ['masen', 'ka']),
  point('te', '〜て (linking)', 'and, and then', 'Links one action to the next, like "and" or "and then". Only the last verb shows whether it is past. The sound changes just like in 〜た: 飲んで, 書いて.', '朝[あさ]起[お]きて、水[みず]を飲[の]みます。', '起きて', 'I get up in the morning and drink water.', ['ta']),
  point('te-kudasai', '〜てください', 'please do', 'Asks someone to do something. Among friends ください is often dropped.', 'ここに名前[なまえ]を書[か]いてください。', 'てください', 'Please write your name here.', ['te', 'kudasai']),
  point('te-iru', '〜ている', 'is doing, or a lasting state', 'Says that an action is going on now, or that its result still holds. 食べている is "is eating", but 知っている is "know" and 結婚している is "is married". In speech it shrinks to てる.', '父[ちち]は新聞[しんぶん]を読[よ]んでいます。', 'でい', 'My father is reading the newspaper.', ['te', 'aru-iru']),
  point('te-kara', '〜てから', 'after doing', 'Says that one thing happens after another is done: first this, then that.', '手[て]を洗[あら]ってから食[た]べます。', 'てから', 'I eat after washing my hands.', ['te', 'kara-from']),
  point('te-mo-ii', '〜てもいい', 'may, it is okay to', 'Says that doing something is allowed. As a question, it asks for permission.', 'ここに座[すわ]ってもいいですか。', 'てもいい', 'May I sit here?', ['te', 'mo']),
  point('te-wa-ikenai', '〜てはいけない', 'must not', 'Says that doing something is not allowed. In speech ては shrinks to ちゃ, and だめ can replace いけない.', 'ここで写真[しゃしん]を撮[と]ってはいけません。', 'てはいけません', 'You must not take pictures here.', ['te-mo-ii']),
  point('naide-kudasai', '〜ないでください', "please don't", 'Asks someone not to do something: the ない form plus でください.', 'ドアを開[あ]けないでください。', 'ないでください', "Please don't open the door.", ['nai', 'te-kudasai']),

  // Joining sentences
  point('kara-because', '〜から (because)', 'because, so', 'After a whole statement, it gives the reason. The reason comes first: "A から B" is "A, so B". After a noun you need だ or です before it.', '寒[さむ]いから、窓[まど]を閉[し]めます。', 'から', "It's cold, so I'll close the window.", ['kara-from', 'da']),
  point('node', '〜ので', 'because, so (softer)', 'Gives a reason like から, but sounds softer and more polite. After a noun it becomes なので.', '雨[あめ]なので、家[いえ]にいます。', 'ので', "It's raining, so I'm staying at home.", ['kara-because']),
  point('kedo', '〜けど・〜が', 'but', 'Joins two statements with "but". けど is casual, and が after a whole statement does the same more formally. It is not the が that follows a noun.', 'この店[みせ]は高[たか]いですが、おいしいです。', 'が', 'This restaurant is expensive, but the food is good.', ['ga', 'i-adj']),
  point('toki', '〜とき', 'when', 'Says when something happens or happened. Put it after a verb or describing word; after a noun, use のとき.', '子供[こども]のとき、犬[いぬ]がいました。', 'とき', 'I had a dog when I was a child.', ['no', 'dict']),
  point('mae-ato', '〜前に・〜た後で', 'before, after', '前に is "before" and follows the dictionary form, even about the past. 後で is "after" and follows 〜た. With a noun, use の: 食事の前に.', '寝[ね]る前[まえ]に本[ほん]を読[よ]みます。', '前に', 'I read a book before going to bed.', ['toki', 'ta']),
  point('naru', '〜くなる・〜になる', 'become, get', 'Says that something changes. い words swap い for く, while nouns and words like 静か take に.', '外[そと]が暗[くら]くなりました。', '暗くなり', 'It got dark outside.', ['i-adj', 'mashita']),
  point('yori', 'より', 'than', 'Marks what you compare with. "AはBより大きい" is "A is bigger than B". The describing word itself does not change.', '電車[でんしゃ]はバスより速[はや]いです。', 'より', 'The train is faster than the bus.', ['i-adj', 'wa']),
  point('relative', 'verb + noun', 'the … that …', 'A plain verb right in front of a noun describes it, as in "the book that I bought". Japanese puts the whole description first and needs no word for "that".', '昨日[きのう]買[か]った本[ほん]を読[よ]んでいます。', '買った本', "I'm reading the book I bought yesterday.", ['ta', 'i-adj']),
  point('to-quote', '〜と思う・〜と言う', 'think that, say that', 'と marks what someone thinks or says, like "that" in "I think that…". The part before it is in the plain form.', '明日[あした]は晴[は]れると思[おも]います。', 'と思い', "I think it'll be sunny tomorrow.", ['dict', 'da']),
  point('tara', '〜たら', 'if, when (once)', 'Take the 〜た form and add ら: "if this happens" or "once this has happened". What follows comes after it.', '駅[えき]に着[つ]いたら電話[でんわ]します。', 'たら', "I'll call when I get to the station.", ['ta']),
  point('you', '〜よう・〜おう', "let's (casual)", 'The casual ましょう: 食べよう, 行こう. It suggests doing something, or says what you have just decided to do.', '少[すこ]し休[やす]もう。', '休もう', "Let's rest a little.", ['mashou', 'dict']),
  point('nakereba', '〜なければならない', 'must, have to', 'Says that something has to be done. Word for word it is "it won\'t do if you don\'t". いけない can replace ならない, and なくてはいけない means the same.', '明日[あした]早[はや]く起[お]きなければなりません。', 'なければなりません', 'I have to get up early tomorrow.', ['nai', 'te-wa-ikenai']),

  // Can, have done, plan to
  point('koto-no', 'verb + の・こと', 'doing something, as a thing', 'の or こと after a plain verb turns the whole action into a thing you can talk about, like "reading" in "I like reading".', '本[ほん]を読[よ]むのが好[す]きです。', 'の', 'I like reading books.', ['dict', 'ga-suki']),
  point('koto-dekiru', '〜ことができる', 'can, be able to', 'Says that someone is able to do something, or that it is possible. It follows the dictionary form and sounds a little formal.', '私[わたし]は漢字[かんじ]を読[よ]むことができます。', 'ことができ', 'I can read kanji.', ['koto-no']),
  point('can', '〜える・〜られる', 'can (one word)', 'The shorter way to say "can": 話す becomes 話せる, and 食べる becomes 食べられる. する becomes できる. What you can do often takes が instead of を.', '私[わたし]は日本語[にほんご]が話[はな]せます。', '話せ', 'I can speak Japanese.', ['koto-dekiru']),
  point('ta-koto', '〜たことがある', 'have ever done', 'Says that you have the experience of doing something, at some time in your life. With ない it is "have never".', '日本[にほん]に行[い]ったことがあります。', 'たことがあり', 'I have been to Japan.', ['ta', 'aru-iru']),
  point('tsumori', '〜つもり', 'plan to', 'Says what you intend to do, already decided. For what you intend not to do, use ない before it: 行かないつもり.', '来年[らいねん]、車[くるま]を買[か]うつもりです。', 'つもり', "I'm planning to buy a car next year.", ['dict']),
  point('you-to-omou', '〜ようと思う', "be thinking of doing", 'The 〜よう form plus と思う tells someone what you are thinking of doing. It is softer than つもり.', '夏[なつ]に海[うみ]へ行[い]こうと思[おも]っています。', '行こうと思っ', "I'm thinking of going to the sea in summer.", ['you', 'to-quote']),
  point('hou-ga-ii', '〜た方がいい', 'had better', 'Gives advice. Use the 〜た form for what to do, and ない for what not to do: 行かない方がいい.', 'もう寝[ね]た方[ほう]がいいですよ。', '寝た方がいい', 'You should go to bed now.', ['ta', 'nai']),
  point('nakute-mo-ii', '〜なくてもいい', "don't have to", 'Says that something is not necessary: word for word, "it is fine even if you don\'t".', '明日[あした]は早[はや]く起[お]きなくてもいいです。', 'なくてもいい', "I don't have to get up early tomorrow.", ['te-mo-ii', 'nai']),

  // Doing things for each other
  point('te-ageru', '〜てあげる', 'do it for someone else', 'Says that you, or someone close to you, do something for another person. About a favour to someone above you it can sound pushy.', '妹[いもうと]に本[ほん]を読[よ]んであげました。', 'であげ', 'I read a book to my little sister.', ['te', 'ni-person']),
  point('te-kureru', '〜てくれる', 'someone does it for me', 'Says that someone kindly does something for you or your family. The person doing it takes が or は.', '友達[ともだち]が手伝[てつだ]ってくれました。', 'てくれ', 'My friend helped me.', ['te', 'ga']),
  point('te-morau', '〜てもらう', 'get someone to do it', 'Says that you have something done for you, often because you asked. The person who does it takes に.', '母[はは]にケーキを作[つく]ってもらいました。', 'てもらい', 'I had my mother make a cake for me.', ['te-kureru', 'ni-person']),

  // Adding to a verb
  point('te-miru', '〜てみる', 'try doing', 'Do something to see what it is like. It is written in kana, though it comes from 見る.', '新[あたら]しい店[みせ]に行[い]ってみました。', 'てみ', 'I tried going to the new shop.', ['te']),
  point('te-shimau', '〜てしまう', 'end up doing, do completely', 'Says that something is done and can\'t be undone, often with regret. In speech it shrinks to ちゃう: 忘れちゃった.', '財布[さいふ]を忘[わす]れてしまいました。', 'てしまい', 'I forgot my wallet (unfortunately).', ['te']),
  point('te-oku', '〜ておく', 'do in advance', 'Do something now so that it is ready for later.', '切符[きっぷ]を買[か]っておきます。', 'ておき', "I'll buy the tickets in advance.", ['te']),
  point('nagara', '〜ながら', 'while doing', 'One person does two things at the same time. Swap ます for ながら; the main action comes last.', '音楽[おんがく]を聞[き]きながら勉強[べんきょう]します。', 'ながら', 'I study while listening to music.', ['masu']),
  point('naide', '〜ないで', 'without doing', 'Says that you do one thing without doing the other first or along with it.', '朝[あさ]ご飯[はん]を食[た]べないで出[で]かけました。', 'ないで', 'I went out without eating breakfast.', ['nai', 'te']),
  point('tari', '〜たり〜たり', 'do things like', 'Gives a few examples of what you do, out of more. Add り to the 〜た form of each, and end with する.', '週末[しゅうまつ]は本[ほん]を読[よ]んだり、散歩[さんぽ]したりします。', 'だり', 'On weekends I do things like reading and taking walks.', ['ta']),
  point('sugiru', '〜すぎる', 'too much', 'Says that something goes too far. It takes the place of ます after a verb, and of い after a describing word.', 'このかばんは高[たか]すぎます。', 'すぎ', 'This bag is too expensive.', ['i-adj', 'masu']),
  point('yasui-nikui', '〜やすい・〜にくい', 'easy to, hard to', 'After a verb without its ます, やすい says it is easy to do and にくい that it is hard. Both change like 高い.', 'この字[じ]は読[よ]みやすいです。', 'やすい', 'This handwriting is easy to read.', ['i-adj', 'masu']),
  point('you-ni-naru', '〜ようになる', 'come to do, become able to', 'Says that something has changed over time: now you do it, or can do it, and before you did not.', '日本語[にほんご]が読[よ]めるようになりました。', 'ようになり', 'I have become able to read Japanese.', ['naru', 'can']),

  // Conditions, reasons and guesses
  point('ba', '〜ば', 'if (on condition that)', 'Says what has to be the case: 行く becomes 行けば, 食べる becomes 食べれば, and 安い becomes 安ければ.', '安[やす]ければ買[か]います。', '安ければ', "I'll buy it if it's cheap.", ['tara', 'i-adj']),
  point('to-when', '〜と (whenever)', 'whenever, if', 'After a plain statement about now: every time the first thing happens, the second follows by itself.', '春[はる]になると、花[はな]が咲[さ]きます。', 'と', 'When spring comes, the flowers bloom.', ['tara', 'naru']),
  point('noni', '〜のに', 'although, even though', 'Like けど, but surprised or disappointed: it is not what you would expect. After a noun it becomes なのに.', '雨[あめ]なのに、出[で]かけました。', 'のに', 'They went out even though it was raining.', ['kedo', 'node']),
  point('shi', '〜し', "and what's more", 'Lists reasons or points in the same direction, and hints that there are more.', 'この店[みせ]は安[やす]いし、おいしいです。', 'し', "This restaurant is cheap, and what's more, the food is good.", ['kara-because']),
  point('tame', '〜ために', 'in order to', 'After a dictionary form, it gives the goal you are working towards.', '日本語[にほんご]を話[はな]すために、毎日[まいにち]練習[れんしゅう]します。', 'ために', 'I practice every day in order to speak Japanese.', ['dict']),
  point('ni-iku', '〜に行く・〜に来る', 'go or come to do', 'Says what you go or come for: a verb without its ます, or a noun like 買い物, plus に.', '友達[ともだち]に会[あ]いに行[い]きます。', 'に行き', "I'm going to meet a friend.", ['ni-goal']),
  point('kamoshirenai', '〜かもしれない', 'might, maybe', 'Says that something is possible, but you are not sure. It follows the plain form, and a noun directly.', '明日[あした]は雨[あめ]かもしれません。', 'かもしれません', 'It might rain tomorrow.', ['dict', 'nai']),
  point('deshou', '〜でしょう・〜だろう', 'probably', 'Says what you think is likely. だろう is the casual form. With a rising voice, it asks "right?".', '明日[あした]は晴[は]れるでしょう。', 'でしょう', 'It will probably be sunny tomorrow.', ['desu', 'dict']),
  point('sou-looks', '〜そう (looks)', 'looks like, about to', 'Says how something seems from looking at it. It takes the place of い or ます: おいしそう, 降りそう. いい becomes よさそう.', 'このケーキはおいしそうです。', 'そう', 'This cake looks delicious.', ['i-adj', 'masu']),
  point('sou-hear', '〜そうだ (I hear)', 'I hear that', 'After a whole plain statement, it passes on what you heard or read. おいしいそうだ is "I hear it\'s good", and おいしそうだ "it looks good".', '田中[たなか]さんは来[く]るそうです。', 'そう', "I hear that Tanaka is coming.", ['dict', 'sou-looks']),
  point('hazu', '〜はず', 'should be, is expected to', 'Says what you expect because you have good reason to. It is not advice: for that, use 〜た方がいい.', '電車[でんしゃ]はもうすぐ来[く]るはずです。', 'はず', 'The train should come soon.', ['dict']),

  // Who does it to whom
  point('passive', '〜れる・〜られる (passive)', 'is done to', 'Tells it from the side of whoever it happens to: 褒める is "to praise", 褒められる "to be praised". Who does it takes に.', '先生[せんせい]に褒[ほ]められました。', '褒められ', 'I was praised by my teacher.', ['nai', 'ni-person', 'can']),
  point('causative', '〜せる・〜させる', 'make or let someone do', 'Someone has another person do something, whether they want to or not. Who does it takes に or を.', '母[はは]は弟[おとうと]に野菜[やさい]を食[た]べさせます。', '食べさせ', 'My mother makes my brother eat vegetables.', ['nai', 'ni-person', 'passive']),
]
