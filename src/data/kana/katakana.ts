import { group, mapGroupKana, row, toKatakana } from './builders'
import { hiraganaGroups } from './hiragana'
import type { KanaGroup } from './types'

/** Katakana shares the hiragana chart, plus loanword-only combinations. */
export const katakanaGroups: KanaGroup[] = [
  ...hiraganaGroups.map((g) => mapGroupKana(g, toKatakana)),
  group('extended', 'Extended', [
    row('fa', 'ファ fa', 'フィ fi', 'フェ fe', 'フォ fo'),
    row('she', 'シェ she', 'ジェ je', 'チェ che'),
    row('ti', 'ティ ti|thi', 'ディ di|dhi', 'トゥ tu|twu', 'ドゥ du|dwu'),
    row('wi', 'ウィ wi', 'ウェ we', 'ウォ wo'),
    row('va', 'ヴァ va', 'ヴィ vi', 'ヴ vu', 'ヴェ ve', 'ヴォ vo'),
  ]),
]
