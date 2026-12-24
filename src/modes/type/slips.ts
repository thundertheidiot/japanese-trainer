import { isCorrect, isPrefix, normalize } from '../../lib/quiz/answer'
import type { QuizItem } from '../../lib/quiz/types'

/** Vowels that only lengthen the one before them: gakko(u), sense(i). */
const LENGTHENS: Record<string, string> = { a: 'a', i: 'i', u: 'u', e: 'ei', o: 'ou' }

/**
 * Was a wrong word in speed typing just a slip of the fingers? Space ends a word, so it's easy to
 * end one by accident; that says nothing about knowing how it's read. A slip is a word that
 * - breaks off while still right: "tsu" for つかう. Not when only a long vowel is missing, as
 *   "gakko" for がっこう is how it's misread;
 * - has no vowel, so it isn't a reading of anything: "j" for がっこう;
 * - is under half as long as the answer: "iu" for たかい. Not for a single character, whose other
 *   reading can be that short: 話 (はなし) as "wa".
 * In sentences only Enter ends the answer early, which is giving up.
 */
export function isSlip(item: QuizItem, typed: string): boolean {
  const s = normalize(typed)
  if (!s || item.spaced || isCorrect(item, s)) return false
  if (isPrefix(item, s)) return ![...(LENGTHENS[s.at(-1)!] ?? '')].some((v) => isCorrect(item, s + v))
  if (!/[aeiou]/.test(s)) return true
  return [...item.prompt].length > 1 && item.answers.every((a) => s.length < normalize(a).length / 2)
}
