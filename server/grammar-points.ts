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
]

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
]
