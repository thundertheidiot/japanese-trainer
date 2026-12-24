import { splitSkill, type Skill } from '../../server/schedule'
import type { StudyEvent } from '../../server/types'
import type { VocabEntry } from '../data/vocab/types'
import type { Segment } from '../lib/japanese/furigana'
import { kanaToRomaji } from '../lib/japanese/romaji'
import { gradeMeaning } from '../lib/quiz/meaning'
import { isWord } from '../lib/quiz/produce'
import { slipsIn, type Slip } from '../lib/quiz/slip'
import { typedJapanese, type Tally } from '../mixups/pairs'
import type { Word } from '../mixups/words'

const isKanji = (c: string) => /\p{Script=Han}/u.test(c) && c !== '々'
/** Kanji in a text, each once. */
export const kanjiIn = (text: string): string[] => [...new Set([...text].filter(isKanji))]

export interface KanjiNote {
  kanji: string
  /** How it's read in this word, when the furigana tells it apart from the others. */
  reading?: string
  /** Your other words with it, shortest first. */
  others: Word[]
}

export function kanjiOf(word: Word, words: Word[]): KanjiNote[] {
  return kanjiIn(word.prompt).map((kanji) => ({
    kanji,
    reading: word.segments?.find((s) => s.text === kanji)?.ruby,
    others: words.filter((w) => w.prompt !== word.prompt && w.prompt.includes(kanji)).sort((a, b) => a.prompt.length - b.prompt.length),
  }))
}

export interface MixedUp {
  other: Word
  /** Times one was answered for the other. */
  mixed: number
  /** 0 once duels have made up for it. */
  strength: number
}

/** The answers that can say what a word is mixed up with. Working out what every wrong answer stands for takes long with many words, and few are about this one. */
export function answersNear(word: Word, answers: StudyEvent[], itemOf: (id: string) => Word | undefined): StudyEvent[] {
  const could = (given: string) => given === word.meaning || isWord(word, given) || gradeMeaning(word.meaning, given) !== 'wrong'
  return answers.filter((e) => itemOf(e.itemId)?.id === word.id || (e.mode === 'duel' ? !!e.against && itemOf(e.against)?.id === word.id : e.wrong.some(could)))
}

/** What this word was mixed up with, what still needs work first. */
export function mixedUpWith(word: Word, tallies: Iterable<Tally>): MixedUp[] {
  return [...tallies]
    .filter((t) => t.mixed && (t.a.id === word.id || t.b.id === word.id))
    .map((t) => ({ other: t.a.id === word.id ? t.b : t.a, mixed: t.mixed, strength: t.strength }))
    .sort((a, b) => b.strength - a.strength || b.mixed - a.mixed)
}

export interface WrongAnswer {
  typed: string
  skill: Skill
  times: number
  slips: Slip[]
}

/** What was answered for this word instead, latest first. Duels are left out, as their other word is known already. */
export function wrongFor(word: Word, answers: StudyEvent[], itemOf: (id: string) => Word | undefined): WrongAnswer[] {
  const out = new Map<string, WrongAnswer>()
  for (const e of [...answers].sort((a, b) => b.at - a.at)) {
    // A sentence that was heard is stored on its word, but what was typed is about the sentence.
    if (e.correct || e.mode === 'duel' || itemOf(e.itemId)?.id !== word.id || e.prompt !== word.prompt) continue
    const japanese = typedJapanese(e)
    for (const typed of new Set(e.wrong)) {
      const { skill } = splitSkill(e.itemId)
      const key = `${skill} ${typed}`
      const have = out.get(key)
      if (have) have.times++
      else out.set(key, { typed, skill, times: 1, slips: japanese ? slipsIn(word, kanaToRomaji(typed)) : [] })
    }
  }
  return [...out.values()]
}

/** Text and furigana as one string, so both can be looked for at once: 教[おし]えます. */
const marked = (segments: Segment[]) => segments.map((s) => (s.ruby ? `${s.text}[${s.ruby}]` : s.text)).join('')

/** 大[だい]丈[じょう]夫[ぶ] as 大丈夫[だいじょうぶ]: cards may have furigana for each kanji, sentences have it for each word. */
function joined(segments: Segment[]): Segment[] {
  const out: Segment[] = []
  for (const s of segments) {
    const last = out.at(-1)
    if (s.ruby && last?.ruby) out[out.length - 1] = { text: last.text + s.text, ruby: last.ruby + s.ruby }
    else out.push(s)
  }
  return out
}

/** What may follow the part of a verb that stays, by its last kana. The え forms are left out: 開[あ]け is far more often 開ける than 開く. */
const FORMS: Record<string, RegExp> = Object.fromEntries(
  [['う', 'わいお', 'っ[てた]'], ['く', 'かきこ', '[いっ][てた]'], ['ぐ', 'がぎご', 'い[でだ]'], ['す', 'さしそ', 'し'], ['つ', 'たちと', 'っ[てた]'], ['ぬ', 'なにの', 'ん[でだ]'], ['ぶ', 'ばびぼ', 'ん[でだ]'], ['む', 'まみも', 'ん[でだ]']]
    .map(([u, [a, i, o], te]) => [u, new RegExp(`^(${u}|${i}|${a}[なれず]|${o}う|${te})`)]),
)
/** る may end either kind of verb: 帰る or 見る. Not 見せる, 見える, 切れる or 落ちつく. */
const RU = /^(る|り|ら[なれず]|っ[てた]|な[いかくけ]|ま[すしせ]|[てた]|よう|ろ|れば)/
/** What makes a verb of 使い or 話し: 使います, 使いたい, 使いやすい, 話し合う. */
const VERBAL = '(?!ま[すしせ]|た|て|つ|き|ち|な[いさがく]|や[すが]|か[たけ]|は[じ]|だ[すし]|そう|こな|[合方込出始続終])'
/** 使い (errand) ends like 高い. */
const ADJECTIVE = new RegExp(`^(い${VERBAL}|く|か[っろ]|けれ|さ|そう|な)`)
const NOUN = new RegExp(`^${VERBAL}`)

/** Does a sentence use this word, read the same way? Verbs and adjectives are found by the part that stays: 教[おし]え. */
export function uses(word: Word, sentence: VocabEntry): boolean {
  if (!sentence.text) return false
  if (!word.segments?.some((s) => s.ruby)) return !!sentence.romaji?.split(' ').includes(word.answers[0]) && sentence.text.includes(word.prompt)
  const full = marked(joined(word.segments))
  const text = marked(sentence.segments ?? [])
  // Only what ends in kana after a kanji changes its ending.
  const [, stem, end] = /^(.*\][ぁ-ゖ]*)([うくぐすつぬぶむるい])$/.exec(full) ?? [null, full, '']
  const form = end === 'い' ? ADJECTIVE : end === 'る' ? RU : end ? FORMS[end] : stem.endsWith(']') ? null : NOUN
  for (let at = text.indexOf(stem); at >= 0; at = text.indexOf(stem, at + 1)) {
    const rest = text.slice(at + stem.length)
    // Part of a longer word otherwise: 本[ほん] in 日[に]本[ほん].
    if (text[at - 1] === ']' || (stem.endsWith(']') && isKanji(rest[0] ?? ''))) continue
    if (!form || form.test(rest)) return true
  }
  return false
}

/** Characters: long enough to show how a word is used. */
const IDEAL = 12

/** Example sentences for a word: the easiest, with the fewest kanji you haven't had, and short. */
export function examplesFor(word: Word, sentences: VocabEntry[], known: Set<string>, max = 3): VocabEntry[] {
  const own = word.sentence?.text
  return sentences
    .filter((s) => s.text !== own && uses(word, s))
    .map((s) => ({ s, strange: kanjiIn(s.text).filter((k) => !known.has(k) && !word.prompt.includes(k)).length }))
    // No level means that some word in it is on no list.
    .sort((a, b) => a.strange - b.strange || (b.s.jlpt || 0) - (a.s.jlpt || 0) || Math.abs(a.s.text.length - IDEAL) - Math.abs(b.s.text.length - IDEAL))
    .slice(0, max)
    .map((x) => x.s)
}
