/**
 * Everyday phrases. Furigana markup: a kanji run followed by its reading in brackets,
 * e.g. "お元気[げんき]ですか". `romaji` overrides the displayed answer where particles
 * (は → wa, を → o, へ → e) or word spacing make the automatic spelling read badly;
 * the quiz still accepts any valid spelling of the reading.
 */
export interface PhraseDef {
  src: string
  meaning: string
  romaji?: string
}

export const PHRASES: PhraseDef[] = [
  // Greetings
  { src: 'おはよう', meaning: 'good morning (casual)' },
  { src: 'おはようございます', meaning: 'good morning', romaji: 'ohayou gozaimasu' },
  { src: 'こんにちは', meaning: 'hello; good afternoon', romaji: 'konnichiwa' },
  { src: 'こんばんは', meaning: 'good evening', romaji: 'konbanwa' },
  { src: 'おやすみなさい', meaning: 'good night' },
  { src: 'さようなら', meaning: 'goodbye' },
  { src: 'じゃあね', meaning: 'see you (casual)' },
  { src: 'またね', meaning: 'see you later' },
  { src: 'また明日[あした]', meaning: 'see you tomorrow', romaji: 'mata ashita' },
  { src: '久[ひさ]しぶり', meaning: 'long time no see' },
  { src: 'はじめまして', meaning: 'nice to meet you (first meeting)' },
  { src: 'よろしくお願[ねが]いします', meaning: 'please treat me well; nice to meet you', romaji: 'yoroshiku onegai shimasu' },
  { src: 'どうぞよろしく', meaning: 'pleased to meet you', romaji: 'douzo yoroshiku' },
  { src: 'お元気[げんき]ですか', meaning: 'how are you?', romaji: 'ogenki desu ka' },
  { src: '元気[げんき]です', meaning: "I'm fine", romaji: 'genki desu' },

  // Thanks & apologies
  { src: 'ありがとう', meaning: 'thanks' },
  { src: 'ありがとうございます', meaning: 'thank you', romaji: 'arigatou gozaimasu' },
  { src: 'どうもありがとうございます', meaning: 'thank you very much', romaji: 'doumo arigatou gozaimasu' },
  { src: 'どういたしまして', meaning: "you're welcome", romaji: 'dou itashimashite' },
  { src: 'すみません', meaning: 'excuse me; sorry' },
  { src: 'ごめんなさい', meaning: "I'm sorry" },
  { src: 'ごめんね', meaning: 'sorry (casual)' },
  { src: '大丈夫[だいじょうぶ]です', meaning: "it's okay; I'm all right", romaji: 'daijoubu desu' },
  { src: '失礼[しつれい]します', meaning: 'excuse me (entering or leaving)', romaji: 'shitsurei shimasu' },

  // Daily life
  { src: 'いただきます', meaning: 'said before eating' },
  { src: 'ごちそうさまでした', meaning: 'said after eating', romaji: 'gochisousama deshita' },
  { src: 'いってきます', meaning: "I'm off (leaving home)" },
  { src: 'いってらっしゃい', meaning: 'take care (to someone leaving)' },
  { src: 'ただいま', meaning: "I'm home" },
  { src: 'おかえりなさい', meaning: 'welcome home' },
  { src: 'お疲[つか]れ様[さま]です', meaning: 'thanks for your hard work', romaji: 'otsukaresama desu' },
  { src: '気[き]をつけて', meaning: 'take care; be careful', romaji: 'ki o tsukete' },
  { src: 'お大事[だいじ]に', meaning: 'get well soon', romaji: 'odaiji ni' },
  { src: 'がんばって', meaning: 'good luck; do your best' },
  { src: 'がんばります', meaning: "I'll do my best" },
  { src: '乾杯[かんぱい]', meaning: 'cheers!' },

  // Celebrations
  { src: 'おめでとうございます', meaning: 'congratulations', romaji: 'omedetou gozaimasu' },
  { src: 'お誕生日[たんじょうび]おめでとう', meaning: 'happy birthday', romaji: 'otanjoubi omedetou' },
  { src: 'あけましておめでとうございます', meaning: 'happy new year', romaji: 'akemashite omedetou gozaimasu' },
  { src: 'メリークリスマス', meaning: 'merry Christmas', romaji: 'merii kurisumasu' },

  // Conversation
  { src: 'はい', meaning: 'yes' },
  { src: 'いいえ', meaning: 'no' },
  { src: 'そうです', meaning: "that's right", romaji: 'sou desu' },
  { src: 'そうですね', meaning: "that's true; let me see", romaji: 'sou desu ne' },
  { src: 'わかりました', meaning: 'understood; I see' },
  { src: 'わかりません', meaning: "I don't understand" },
  { src: 'もう一度[いちど]お願[ねが]いします', meaning: 'once more, please', romaji: 'mou ichido onegai shimasu' },
  { src: 'ゆっくりお願[ねが]いします', meaning: 'slowly, please', romaji: 'yukkuri onegai shimasu' },
  { src: 'ちょっと待[ま]ってください', meaning: 'please wait a moment', romaji: 'chotto matte kudasai' },
  { src: 'お名前[なまえ]は', meaning: 'what is your name?', romaji: 'onamae wa' },
  { src: '私[わたし]の名前[なまえ]は', meaning: 'my name is …', romaji: 'watashi no namae wa' },
  { src: '日本語[にほんご]を勉強[べんきょう]しています', meaning: "I'm studying Japanese", romaji: 'nihongo o benkyou shite imasu' },
  { src: '日本語[にほんご]が少[すこ]しわかります', meaning: 'I understand a little Japanese', romaji: 'nihongo ga sukoshi wakarimasu' },
  { src: '英語[えいご]を話[はな]せますか', meaning: 'can you speak English?', romaji: 'eigo o hanasemasu ka' },
  { src: 'いい天気[てんき]ですね', meaning: "nice weather, isn't it?", romaji: 'ii tenki desu ne' },

  // Out and about
  { src: 'これは何[なん]ですか', meaning: 'what is this?', romaji: 'kore wa nan desu ka' },
  { src: 'トイレはどこですか', meaning: 'where is the toilet?', romaji: 'toire wa doko desu ka' },
  { src: 'いくらですか', meaning: 'how much is it?', romaji: 'ikura desu ka' },
  { src: 'これをください', meaning: 'this one, please', romaji: 'kore o kudasai' },
  { src: 'お願[ねが]いします', meaning: 'please (requesting)', romaji: 'onegai shimasu' },
  { src: 'どうぞ', meaning: 'please; go ahead; here you are' },
  { src: 'いらっしゃいませ', meaning: 'welcome (in shops)' },
  { src: 'かしこまりました', meaning: 'certainly (formal)' },

  // Reactions
  { src: 'すごい', meaning: 'amazing; wow' },
  { src: 'おいしい', meaning: 'delicious' },
  { src: 'かわいい', meaning: 'cute' },
  { src: '本当[ほんとう]ですか', meaning: 'really?', romaji: 'hontou desu ka' },
]
