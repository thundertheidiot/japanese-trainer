import { splitSkill } from '../../server/schedule'
import type { StudyEvent } from '../../server/types'
import { toHiragana } from '../lib/japanese/kana'
import { tokenize } from '../lib/japanese/romaji'
import { isCorrect } from '../lib/quiz/answer'
import { glosses, gradeMeaning } from '../lib/quiz/meaning'
import { playable, sameSpelling } from './duel'
import { isKana, type Word, type WordIndex } from './words'

const DAY = 24 * 60 * 60 * 1000
/** What a right duel answer takes off a pair: a clean duel of 8 clears two mix-ups. */
export const RIGHT = 0.25
/** A wrong answer fitting more words than this says nothing about any of them. */
const MAX_SHARE = 2
/** With this many right duel answers and no mix-up left, a pair rests for as long as "failed lately" looks back. */
const SETTLED = 6
const REST_DAYS = 30
/** More than this can't be read on a phone. */
export const MAX_WORDS = 40
/** Guesses shown per word: enough for これ, それ, あれ and どれ, without tying every short word to every other. */
const MAX_GUESSES = 3

export interface Tally {
  a: Word
  b: Word
  /** Mix-ups not made up for yet. */
  strength: number
  /** Times mixed up, however long ago. */
  mixed: number
  right: number
  lastDuel: number
}

export interface Pair {
  key: string
  a: Word
  b: Word
  /** 'real': answered one for the other. 'likely': only a guess, from how alike they are. */
  kind: 'real' | 'likely'
  strength: number
  mixed: number
  /** Why it's a guess. */
  why: string
}

export const pairKey = (a: Word, b: Word) => [a.id, b.id].sort().join(' ~ ')

const same = (s: string | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

/** The words a wrong answer belongs to, if it is clear which. */
export function mixedWith(answer: StudyEvent, word: Word, words: Word[], given: string): Word[] {
  // Boards and any skill but reading are answered in English.
  const picked = answer.mode === 'match'
  const english = !isKana(word) && (picked || splitSkill(answer.itemId).skill !== 'reading')
  const others = words.filter((w) => w.id !== word.id && isKana(w) === isKana(word) && (!isKana(w) || w.script === word.script))
  let found: Word[]
  if (english) {
    if (gradeMeaning(word.meaning, given) !== 'wrong') return []
    const graded = (grade: string) => others.filter((w) => gradeMeaning(w.meaning, given) === grade)
    // A picked meaning belongs to one word, though others may share a gloss with it.
    found = picked ? others.filter((w) => same(w.meaning) === same(given)) : []
    if (!found.length) found = graded('right')
    if (!found.length) found = graded('typo')
  } else {
    const romaji = given.trim().toLowerCase()
    if (!romaji || isCorrect(word, romaji)) return []
    // "o" is the usual spelling of お, though を accepts it too.
    found = others.filter((w) => w.answers.includes(romaji) && (!isKana(w) || w.answers[0] === romaji))
    if (!found.length) found = others.filter((w) => isCorrect(w, romaji))
  }
  return found.length <= MAX_SHARE ? found : []
}

/** Go through the answers in time order and add up each pair. */
export function tally(answers: StudyEvent[], index: WordIndex): Map<string, Tally> {
  const out = new Map<string, Tally>()
  const pair = (a: Word, b: Word) => {
    const key = pairKey(a, b)
    if (!out.has(key)) out.set(key, { a, b, strength: 0, mixed: 0, right: 0, lastDuel: 0 })
    return out.get(key)!
  }
  for (const e of [...answers].sort((x, y) => x.at - y.at)) {
    const word = index.get(e.itemId)
    if (!word) continue
    if (e.mode === 'duel') {
      // `against` already names the pair: what was picked must not count as another mix-up.
      const other = e.against && index.get(e.against)
      if (!other || other === word) continue
      const t = pair(word, other)
      t.lastDuel = e.at
      if (e.correct) {
        t.strength = Math.max(0, t.strength - RIGHT)
        t.right++
      } else {
        t.strength++
        t.mixed++
        t.right = 0
      }
    } else if (!e.correct) {
      // The same wrong answer twice in one go is one mix-up.
      const shares = new Map<Word, number>()
      for (const given of e.wrong) {
        const found = mixedWith(e, word, index.words, given)
        for (const w of found) shares.set(w, Math.max(shares.get(w) ?? 0, 1 / found.length))
      }
      for (const [other, share] of shares) {
        const t = pair(word, other)
        t.strength += share
        t.mixed++
        t.right = 0
      }
    }
  }
  return out
}

/** Where two kana words of the same, short length differ if that is in exactly one kana, else -1. */
function oneKanaApart(a: Word, b: Word): number {
  if (a.reading || b.reading) return -1
  const [x, y] = [a, b].map((w) => tokenize(toHiragana(w.prompt)) ?? [])
  if (x.length < 2 || x.length > 3 || x.length !== y.length) return -1
  const at = x.flatMap((k, i) => (k === y[i] ? [] : [i]))
  return at.length === 1 ? at[0] : -1
}

/** Pairs worth telling apart before they are ever mixed up: alike, and one of them failed in Anki lately. */
export function likelyPairs(studied: Word[], failed: Set<string>): Pair[] {
  const meanings = new Map(studied.map((w) => [w, new Set(glosses(w.meaning))]))
  const out: Pair[] = []
  studied.forEach((a, i) => {
    for (const b of studied.slice(i + 1)) {
      const fails = Number(failed.has(a.id)) + Number(failed.has(b.id))
      if (!fails) continue
      const spelling = sameSpelling(a, b)
      const gloss = [...meanings.get(a)!].find((g) => meanings.get(b)!.has(g))
      const apart = spelling ? -1 : oneKanaApart(a, b)
      const kana = apart >= 0
      if ((!spelling && !gloss && !kana) || !playable(a, b)) continue
      const why = [spelling && 'same spelling', gloss && `both “${gloss}”`, kana && 'one kana apart'].filter(Boolean).join(', ')
      // これ and それ are easier to mix up than これ and この.
      const strength = 3 * Number(spelling) + 2 * Number(!!gloss) + (apart === 0 ? 1 : kana ? 0.25 : 0) + fails / 2
      out.push({ key: pairKey(a, b), a, b, kind: 'likely', strength, mixed: 0, why })
    }
  })
  return out.sort((x, y) => y.strength - x.strength)
}

/** What goes on the map: real mix-ups first, then guesses, strongest first, while there's room for the words. */
export function pickPairs(tallies: Map<string, Tally>, likely: Pair[], now = Date.now(), maxWords = MAX_WORDS): Pair[] {
  const real = [...tallies]
    .filter(([, t]) => t.strength > 0 && playable(t.a, t.b))
    .map(([key, t]): Pair => ({ key, a: t.a, b: t.b, kind: 'real', strength: t.strength, mixed: t.mixed, why: '' }))
    .sort((x, y) => y.strength - x.strength)
  const have = new Set(real.map((p) => p.key))
  const settled = (key: string) => {
    const t = tallies.get(key)
    return !!t && t.right >= SETTLED && t.lastDuel > now - REST_DAYS * DAY
  }
  /** Words on the map, with how many guesses each has. */
  const words = new Map<string, number>()
  return [...real, ...likely.filter((p) => !have.has(p.key) && !settled(p.key))].filter((p) => {
    const ids = [p.a.id, p.b.id]
    const guess = Number(p.kind === 'likely')
    if (words.size + ids.filter((id) => !words.has(id)).length > maxWords) return false
    if (guess && ids.some((id) => (words.get(id) ?? 0) >= MAX_GUESSES)) return false
    for (const id of ids) words.set(id, (words.get(id) ?? 0) + guess)
    return true
  })
}
