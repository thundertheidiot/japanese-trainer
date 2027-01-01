import { skillId } from '../../server/schedule'
import { parseFurigana } from '../lib/japanese/furigana'
import { shuffle } from '../lib/quiz/shuffle'
import type { ItemStat } from '../lib/history.svelte'
import { parseSentence, type Sentence } from '../mixups/words'
import type { Studied } from '../sentences/premade'

/** One thing a word can mean. */
export interface Sense {
  /** Unique within the word. Answers are stored under it, so it stays when the text changes. */
  id: string
  en: string
  /** How a sentence shows that it's this one. */
  why: string
  /** `ja` has 漢字[かんじ] furigana, and the word in <b>, in the form it has there. */
  sentences: { ja: string; en: string }[]
}

export interface SenseWord {
  word: string
  reading: string
  /** A particle, which is on no card but everybody meets. */
  basic?: boolean
  senses: Sense[]
}

export interface Question {
  word: SenseWord
  sense: Sense
  sentence: Sentence
  /** The sentence as in the list. */
  ja: string
}

export const loadSenses = (): Promise<SenseWord[]> => import('../data/practice/senses.json').then((m) => m.default.words)

export const keyOf = (w: SenseWord): string => `${w.word}|${w.reading}`
/** Every meaning has a schedule of its own, apart from the word on the card. */
export const itemId = (w: SenseWord, s: Sense): string => skillId(`sense:${keyOf(w)}:${s.id}`, 'meaning')

/** What to ask about: the words on your cards, every word, or the one with this key. Without any cards the first is every word too. */
export function chosen(all: SenseWord[], from: string, studied: Studied): SenseWord[] {
  const one = all.filter((w) => keyOf(w) === from)
  if (one.length) return one
  const mine = all.filter((w) => studied.has(keyOf(w)))
  return from === 'all' || !mine.length ? all : all.filter((w) => w.basic || mine.includes(w))
}

/** Questions for each word of a round: few enough to remember, and enough to see its meanings next to each other. */
const PER_WORD = 4

type Stat = (itemId: string) => ItemStat | undefined

/** Words with something missed or due first, then those begun, then new ones in the order of the list, then what comes due soonest. */
function order(words: SenseWord[], stat: Stat, now: number): SenseWord[] {
  const rank = (w: SenseWord, i: number): number[] => {
    const stats = w.senses.map((s) => stat(itemId(w, s)))
    const due = stats.filter((s) => s && s.due <= now)
    if (due.length) return [0, -due.reduce((n, s) => n + s!.misses, 0), i]
    if (stats.every((s) => !s)) return [2, i, 0]
    return stats.some((s) => !s) ? [1, i, 0] : [3, Math.min(...stats.map((s) => s!.due)), 0]
  }
  return words
    .map((w, i) => ({ w, by: rank(w, i) }))
    .sort((a, b) => a.by.map((n, i) => n - b.by[i]).find((d) => d) ?? 0)
    .map((x) => x.w)
}

const need = (s: ItemStat | undefined, now: number): number => (!s ? 2 : s.due <= now ? 3 : s.box < 2 ? 1.5 : 1)

export class Round {
  questions: Question[] = []
  #used = new Set<string>()
  #picked: (ja: string) => number

  /** `picked`: how often a sentence was asked before. */
  constructor(words: SenseWord[], count: number, stat: Stat, picked: (ja: string) => number, now = Date.now()) {
    this.#picked = picked
    const some = order(words, stat, now).slice(0, Math.max(1, Math.ceil(count / PER_WORD)))
    const asked = new Map<Sense, number>()
    let last: SenseWord | undefined
    while (this.questions.length < count) {
      const before = this.questions.length
      // In turns, and never the same word twice in a row, unless it's the only one.
      const turn = shuffle(some)
      if (turn.length > 1 && turn[0] === last) turn.push(turn.shift()!)
      for (const w of turn) {
        if (this.questions.length === count) break
        // By chance, so that the last of its meanings can't be told from the others having been there.
        const sense = draw(w.senses.filter((s) => this.#next(s)), (s) => need(stat(itemId(w, s)), now) / (1 + 2 * (asked.get(s) ?? 0)))
        if (!sense) continue
        asked.set(sense, (asked.get(sense) ?? 0) + 1)
        this.questions.push(this.#question(w, sense))
        last = w
      }
      // Every sentence was used.
      if (this.questions.length === before) break
    }
  }

  /** The same meaning comes back in another sentence, after something else. The round doesn't get longer. */
  missed(index: number): void {
    const { word, sense } = this.questions[index]
    if (!this.#next(sense)) return
    const later = this.questions.map((q, i) => ({ q, i })).slice(index + 2)
    const at = (later.find(({ q }) => q.word === word) ?? later[0])?.i
    if (at === undefined || this.questions[at].sense === sense) return
    this.questions = this.questions.with(at, this.#question(word, sense))
  }

  /** The sentence that was asked least. */
  #next(s: Sense): Sense['sentences'][number] | undefined {
    const left = shuffle(s.sentences.filter((x) => !this.#used.has(x.ja)))
    return left.sort((a, b) => this.#picked(a.ja) - this.#picked(b.ja))[0]
  }

  #question(word: SenseWord, sense: Sense): Question {
    const { ja, en } = this.#next(sense)!
    this.#used.add(ja)
    return { word, sense, ja, sentence: parseSentence(ja, en, parseFurigana)! }
  }
}

function draw<T>(from: T[], weight: (x: T) => number): T | undefined {
  let at = Math.random() * from.reduce((n, x) => n + weight(x), 0)
  return from.find((x) => (at -= weight(x)) < 0) ?? from.at(-1)
}
