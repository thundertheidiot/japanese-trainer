import { isCorrect } from '../lib/quiz/answer'
import { shuffle } from '../lib/quiz/shuffle'
import { isKana, type Word } from './words'

export const DUEL_SIZE = 8

/** 'meaning': see the Japanese, pick what it means (kana: how it's read). 'word': the other way round. */
export interface Question {
  kind: 'meaning' | 'word'
  target: Word
  other: Word
  options: [Word, Word]
}

/** "to hear" and "hear" are one answer, and so are "(not) very" and "not very". Other remarks may tell words apart. */
function plain(gloss: string): string {
  const g = gloss.replace(/\((not|no|never|none|nothing|nobody|cannot|can't|hardly|without)\)/g, '$1').replace(/\s+/g, ' ').trim()
  return g.replace(/\b(to|a|an|the) (?=[^()]*(\(|$))/g, '').trim() || g
}

/** Glosses with their remarks kept, as in "to give (to me)", since that may be all that tells two words apart. */
const fullGlosses = (meaning = '') =>
  (meaning.toLowerCase().match(/(?:\([^)]*\)|[^,;])+/g) ?? []).map(plain).filter(Boolean)

/** Is everything `meaning` says also true of `word`? A gloss with a remark also counts without it. */
function fits(meaning: string | undefined, word: Word): boolean {
  const own = fullGlosses(word.meaning)
  return fullGlosses(meaning).every((g) => own.some((o) => o === g || o.replace(/ *\([^)]*\)$/, '') === g))
}

export const sameSpelling = (a: Word, b: Word) => a.prompt === b.prompt

/** Questions about `target` with exactly one right answer when `other` is the alternative. */
function fairKinds(target: Word, other: Word): Question['kind'][] {
  const kinds: Question['kind'][] = []
  if (isKana(target) !== isKana(other)) return kinds
  if (isKana(target)) {
    if (!isCorrect(target, other.answers[0])) kinds.push('meaning')
    if (!isCorrect(other, target.answers[0])) kinds.push('word')
  } else if (sameSpelling(target, other)) {
    // Only the sentence tells which of the two is meant.
    const [s, o] = [target.sentence?.text, other.sentence?.text]
    if (s && o && s !== o && !fits(other.meaning, target)) kinds.push('meaning')
  } else {
    if (!fits(other.meaning, target)) kinds.push('meaning')
    if (!fits(target.meaning, other)) kinds.push('word')
  }
  return kinds
}

/** Can a duel tell these two apart, with questions about both? */
export const playable = (a: Word, b: Word) => fairKinds(a, b).length > 0 && fairKinds(b, a).length > 0

/** Why there can't be a duel between these two, or '' when there can. */
export function whyNot(a: Word, b: Word): string {
  if (a.id === b.id) return "That's the same one twice."
  if (playable(a, b)) return ''
  if (isKana(a) !== isKana(b)) return 'A single kana only goes with another kana.'
  if (isKana(a)) return "These two are read the same, so a duel can't tell them apart."
  if (sameSpelling(a, b) && !(a.sentence && b.sentence)) return 'Words with one spelling need an example sentence each, from your Anki cards.'
  return "These two mean the same here, so a duel can't tell them apart."
}

export function makeDuel(a: Word, b: Word): Question[] {
  const fair = [...fairKinds(a, b).map((kind) => ({ kind, target: a, other: b })), ...fairKinds(b, a).map((kind) => ({ kind, target: b, other: a }))]
  const kinds = (['meaning', 'word'] as const).filter((k) => fair.some((f) => f.kind === k))
  const each = Math.ceil(DUEL_SIZE / kinds.length)
  const byKind = kinds.map((k) => {
    const some = fair.filter((f) => f.kind === k)
    return shuffle(Array.from({ length: each }, (_, i) => some[i % some.length]))
  })
  // Kinds take turns, so that one question doesn't give away the next.
  return Array.from({ length: DUEL_SIZE }, (_, i) => byKind[i % kinds.length][Math.floor(i / kinds.length)]).map((q) => ({
    ...q, options: shuffle([a, b]) as [Word, Word],
  }))
}

/** What an option says. */
export const optionText = (kind: Question['kind'], w: Word) => (kind === 'word' ? w.prompt : isKana(w) ? w.answers[0] : (w.meaning ?? ''))
