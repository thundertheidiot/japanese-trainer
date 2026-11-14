import { group, row } from './builders'
import type { KanaGroup } from './types'

export const hiraganaGroups: KanaGroup[] = [
  group('main', 'Main', [
    row('a', 'あ a', 'い i', 'う u', 'え e', 'お o'),
    row('ka', 'か ka', 'き ki', 'く ku', 'け ke', 'こ ko'),
    row('sa', 'さ sa', 'し shi|si', 'す su', 'せ se', 'そ so'),
    row('ta', 'た ta', 'ち chi|ti', 'つ tsu|tu', 'て te', 'と to'),
    row('na', 'な na', 'に ni', 'ぬ nu', 'ね ne', 'の no'),
    row('ha', 'は ha', 'ひ hi', 'ふ fu|hu', 'へ he', 'ほ ho'),
    row('ma', 'ま ma', 'み mi', 'む mu', 'め me', 'も mo'),
    row('ya', 'や ya', 'ゆ yu', 'よ yo'),
    row('ra', 'ら ra', 'り ri', 'る ru', 'れ re', 'ろ ro'),
    row('wa', 'わ wa', 'を wo|o', 'ん n|nn'),
  ]),
  group('dakuten', 'Dakuten', [
    row('ga', 'が ga', 'ぎ gi', 'ぐ gu', 'げ ge', 'ご go'),
    row('za', 'ざ za', 'じ ji|zi', 'ず zu', 'ぜ ze', 'ぞ zo'),
    row('da', 'だ da', 'ぢ ji|di|zi', 'づ zu|du|dzu', 'で de', 'ど do'),
    row('ba', 'ば ba', 'び bi', 'ぶ bu', 'べ be', 'ぼ bo'),
    row('pa', 'ぱ pa', 'ぴ pi', 'ぷ pu', 'ぺ pe', 'ぽ po'),
  ]),
  group('combo', 'Combination', [
    row('kya', 'きゃ kya', 'きゅ kyu', 'きょ kyo'),
    row('sha', 'しゃ sha|sya', 'しゅ shu|syu', 'しょ sho|syo'),
    row('cha', 'ちゃ cha|tya|cya', 'ちゅ chu|tyu|cyu', 'ちょ cho|tyo|cyo'),
    row('nya', 'にゃ nya', 'にゅ nyu', 'にょ nyo'),
    row('hya', 'ひゃ hya', 'ひゅ hyu', 'ひょ hyo'),
    row('mya', 'みゃ mya', 'みゅ myu', 'みょ myo'),
    row('rya', 'りゃ rya', 'りゅ ryu', 'りょ ryo'),
    row('gya', 'ぎゃ gya', 'ぎゅ gyu', 'ぎょ gyo'),
    row('ja', 'じゃ ja|jya|zya', 'じゅ ju|jyu|zyu', 'じょ jo|jyo|zyo'),
    row('bya', 'びゃ bya', 'びゅ byu', 'びょ byo'),
    row('pya', 'ぴゃ pya', 'ぴゅ pyu', 'ぴょ pyo'),
  ]),
]
