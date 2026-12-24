import { splitSkill } from '../../server/schedule'
import type { OwnPair, StudyEvent } from '../../server/types'
import { toHiragana } from '../lib/japanese/kana'
import { kanaToRomaji, tokenize } from '../lib/japanese/romaji'
import { isCorrect } from '../lib/quiz/answer'
import { glosses, grader, gradeMeaning } from '../lib/quiz/meaning'
import { playable, sameSpelling, whyNot } from './duel'
import { isHeard, isKana, type Word, type WordIndex } from './words'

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
  /** 'real': answered one for the other. 'own': added by you, and not mixed up. 'likely': only a guess, from how alike they are. */
  kind: 'real' | 'own' | 'likely'
  strength: number
  mixed: number
  /** Why it's a guess. */
  why: string
  /** For a pair you added, whether mixed up or not. */
  own?: {
    /** As it was added: more than one if two words have become the same card since. */
    saved: OwnPair[]
    /** Right duel answers since the last mix-up. */
    right: number
    /** Why it can't be played, if so. */
    blocked: string
  }
}

export const pairKey = (a: Word, b: Word) => [a.id, b.id].sort().join(' ~ ')

const same = (s: string | undefined) => (s ?? '').toLowerCase().trim()

/** What a wrong answer could stand for, best fits first. The same slips come back, so it's worked out once for each. */
type Fits = { picked: Word[]; right: Word[]; near: Word[] }
export type FitCache = Map<string, Fits>

function fits(words: Word[], word: Word, given: string, english: boolean, typed = given): Fits {
  const pool = words.filter((w) => isKana(w) === isKana(word) && (!isKana(w) || w.script === word.script))
  if (english) {
    const grade = grader(given)
    const out: Fits = { picked: [], right: [], near: [] }
    for (const w of pool) {
      if (same(w.meaning) === same(given)) out.picked.push(w)
      const g = grade(w.meaning)
      if (g !== 'wrong') out[g === 'right' ? 'right' : 'near'].push(w)
    }
    return out
  }
  // "o" is the usual spelling of お, though を accepts it too.
  return { picked: [], right: pool.filter((w) => w.prompt === typed || (w.answers.includes(given) && (!isKana(w) || w.answers[0] === given))), near: pool.filter((w) => isCorrect(w, given)) }
}

/** The words a wrong answer belongs to, if it is clear which. `picked`: chosen from meanings on screen, not typed. */
export function wordsMeant(word: Word, words: Word[], given: string, { english, picked = false, cache = new Map() }: { english: boolean; picked?: boolean; cache?: FitCache }): Word[] {
  const text = english ? given : kanaToRomaji(given.trim()).toLowerCase()
  if (!text || (english ? gradeMeaning(word.meaning, text) !== 'wrong' : isCorrect(word, text))) return []
  const key = `${english} ${isKana(word) && word.script} ${text}`
  let f = cache.get(key)
  if (!f) cache.set(key, (f = fits(words, word, text, english, given.trim())))
  // A picked meaning belongs to one word, though others may share a gloss with it.
  const found = [picked ? f.picked : [], f.right, f.near].map((l) => l.filter((w) => w.id !== word.id)).find((l) => l.length) ?? []
  return found.length <= MAX_SHARE ? found : []
}

/** Whether an answer about a word was in Japanese. Boards and drills of what something means take English, unless you wrote down what you heard. */
export function typedJapanese({ mode, itemId }: Pick<StudyEvent, 'mode' | 'itemId'>): boolean {
  const { skill } = splitSkill(itemId)
  return mode === 'dictation' || (mode !== 'match' && (skill === 'reading' || skill === 'production'))
}

/** The same for a stored answer. */
export function mixedWith(answer: StudyEvent, word: Word, words: Word[], given: string, cache?: FitCache): Word[] {
  return wordsMeant(word, words, given, { english: !isKana(word) && !typedJapanese(answer), picked: answer.mode === 'match', cache })
}

/** Go through the answers in time order and add up each pair. */
export function tally(answers: StudyEvent[], index: WordIndex): Map<string, Tally> {
  const out = new Map<string, Tally>()
  const pair = (a: Word, b: Word) => {
    const key = pairKey(a, b)
    if (!out.has(key)) out.set(key, { a, b, strength: 0, mixed: 0, right: 0, lastDuel: 0 })
    return out.get(key)!
  }
  const cache: FitCache = new Map()
  for (const e of [...answers].sort((x, y) => x.at - y.at)) {
    const word = index.get(e.itemId)
    // A whole sentence that was heard is recorded on its word, but wasn't an answer about it.
    if (!word || (isHeard(e) && e.prompt !== word.prompt)) continue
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
        const found = mixedWith(e, word, index.words, given, cache)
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

/** The pairs you added. They stay until you remove them, however well you know them. */
export function ownPairs(saved: OwnPair[], index: WordIndex, tallies: Map<string, Tally>): Pair[] {
  const out = new Map<string, Pair>()
  for (const p of saved) {
    const [a, b] = [index.get(p.a.id), index.get(p.b.id)]
    if (!a || !b) continue
    const key = pairKey(a, b)
    const t = tallies.get(key)
    const strength = t?.strength ?? 0
    const pair: Pair = out.get(key) ?? { key, a, b, kind: strength ? 'real' : 'own', strength, mixed: t?.mixed ?? 0, why: '', own: { saved: [], right: t?.right ?? 0, blocked: whyNot(a, b) } }
    pair.own!.saved.push(p)
    out.set(key, pair)
  }
  return [...out.values()]
}

/** The pair most worth a duel: the one mixed up most and not made up for, else one you added and never played. */
export function openPair(tallies: Map<string, Tally>, own: Pair[]): Pair | null {
  const [first] = pickPairs(tallies, [], own).filter((p) => p.kind === 'real' && !p.own?.blocked).sort((a, b) => b.strength - a.strength || b.mixed - a.mixed)
  return first ?? own.find((p) => p.kind === 'own' && !p.own!.blocked && !p.own!.right) ?? null
}

/** What goes on the map: your own pairs, which are always there, then real mix-ups, then guesses, strongest first, while there's room for the words. */
export function pickPairs(tallies: Map<string, Tally>, likely: Pair[], own: Pair[] = [], now = Date.now(), maxWords = MAX_WORDS): Pair[] {
  const added = new Set(own.map((p) => p.key))
  const real = [...tallies]
    .filter(([key, t]) => !added.has(key) && t.strength > 0 && playable(t.a, t.b))
    .map(([key, t]): Pair => ({ key, a: t.a, b: t.b, kind: 'real', strength: t.strength, mixed: t.mixed, why: '' }))
    .sort((x, y) => y.strength - x.strength)
  const have = new Set([...added, ...real.map((p) => p.key)])
  const settled = (key: string) => {
    const t = tallies.get(key)
    return !!t && t.right >= SETTLED && t.lastDuel > now - REST_DAYS * DAY
  }
  /** Words on the map, with how many guesses each has. */
  const words = new Map<string, number>()
  const others = [...real, ...likely.filter((p) => !have.has(p.key) && !settled(p.key))].filter((p) => {
    const ids = [p.a.id, p.b.id]
    const guess = Number(p.kind === 'likely')
    if (words.size + ids.filter((id) => !words.has(id)).length > maxWords) return false
    if (guess && ids.some((id) => (words.get(id) ?? 0) >= MAX_GUESSES)) return false
    for (const id of ids) words.set(id, (words.get(id) ?? 0) + guess)
    return true
  })
  return [...own, ...others]
}
