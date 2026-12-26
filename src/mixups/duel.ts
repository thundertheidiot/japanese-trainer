import { isCorrect } from '../lib/quiz/answer'
import { fullGlosses } from '../lib/quiz/meaning'
import { shuffle } from '../lib/quiz/shuffle'
import { isKana, type Sentence, type Word } from './words'

export const DUEL_SIZE = 8

/** 'meaning': see the Japanese, pick what it means (kana: how it's read). 'word': the other way round. */
export interface Question {
  kind: 'meaning' | 'word'
  target: Word
  other: Word
  options: [Word, Word]
  /** Shown with a 'meaning' question, when there is one. */
  sentence?: Sentence
}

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
    ...q, options: shuffle([a, b]) as [Word, Word], sentence: q.kind === 'meaning' ? q.target.sentence : undefined,
  }))
}

/** Questions that would show a sentence seen before: the card's a second time, or none at all. */
const stale = (questions: Question[]) =>
  questions.filter((q, i) => q.kind === 'meaning' && !isKana(q.target) && (!q.target.sentence || questions.findIndex((o) => o.kind === 'meaning' && o.target === q.target) < i))

/** New sentences wanted for each word. */
export const freshNeeded = (questions: Question[]) =>
  Math.max(0, ...questions.map((q) => stale(questions).filter((s) => s.target === q.target).length))

/** Gives new sentences to those questions, from number `from` on. A card's sentence is only asked about once. */
export function withFresh(questions: Question[], from: number, fresh: { wordId: string; sentence: Sentence }[]): Question[] {
  const left = [...fresh]
  const wanting = new Set(stale(questions).filter((q) => questions.indexOf(q) >= from))
  return questions.map((q) => {
    const i = wanting.has(q) ? left.findIndex((f) => f.wordId === q.target.id) : -1
    return i < 0 ? q : { ...q, sentence: left.splice(i, 1)[0].sentence }
  })
}

/** What an option says. */
export const optionText = (kind: Question['kind'], w: Word) => (kind === 'word' ? w.prompt : isKana(w) ? w.answers[0] : (w.meaning ?? ''))
