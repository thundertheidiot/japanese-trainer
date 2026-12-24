import type { VocabEntry } from '../../data/vocab/types'
import { compileReading, kanaToRomaji } from '../japanese/romaji'
import { isCorrect, normalize } from './answer'
import { fullGlosses } from './meaning'
import type { QuizItem } from './types'

const plain = (s: string) => s.replace(/[\s、。！？!?〜～]/gu, '')

/** Is this the word, whether typed in kanji, kana or rōmaji? */
export const isWord = (item: QuizItem, typed: string): boolean =>
  !!plain(typed) && (plain(typed) === plain(item.prompt) || isCorrect(item, kanaToRomaji(typed.trim())))

/** Another word that fits the English just as well: "to think" is 思う, but 考える too. Nothing on screen says which one is meant. */
export function alsoFits(item: QuizItem, typed: string, dictionary: VocabEntry[]): VocabEntry | null {
  const asked = new Set(fullGlosses(item.meaning))
  // A remark in what was asked stays, as "to wear (on your feet)" isn't just any wearing. So does a "(not)", wherever it is.
  const fits = (e: VocabEntry) => fullGlosses(e.meaning).some((g) => asked.has(g) || asked.has(g.replace(/ *\([^)]*\)$/, '')))
  const text = plain(typed)
  const romaji = normalize(kanaToRomaji(typed.trim()))
  if (!text) return null
  // The English first: few words pass, and compiling the reading of every word would take a while.
  return dictionary.find((e) => e.kind !== 'sentence' && e.text !== item.prompt && fits(e) && (e.text === text || !!compileReading(e.reading)?.pattern.test(romaji))) ?? null
}
