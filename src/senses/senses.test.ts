import { beforeAll, describe, expect, it } from 'vitest'
import type { ItemStat } from '../lib/history.svelte'
import { studiedWords } from '../sentences/premade'
import { chosen, itemId, keyOf, loadSenses, Round, type SenseWord } from './senses'

let all: SenseWord[]
beforeAll(async () => void (all = await loadSenses()))

const nobody = () => undefined
const never = () => 0
const word = (w: string) => all.find((x) => x.word === w)!
const NOW = Date.UTC(2027, 0, 1)
const stat = (over: Partial<ItemStat> = {}): ItemStat => ({ box: 4, due: NOW + 1e9, seen: 4, misses: 0, last: 0, ...over })

describe('the list', () => {
  it('has each word once, with a few meanings and sentences for each', () => {
    expect(new Set(all.map(keyOf)).size).toBe(all.length)
    for (const w of all) {
      expect(w.senses.length, w.word).toBeGreaterThan(1)
      expect(new Set(w.senses.map((s) => s.id)).size, w.word).toBe(w.senses.length)
      expect(new Set(w.senses.map((s) => s.en)).size, w.word).toBe(w.senses.length)
      // 1 to 9 pick one.
      expect(w.senses.length, w.word).toBeLessThan(10)
      for (const s of w.senses) expect(s.sentences.length, `${w.word}: ${s.en}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('marks one word in every sentence, and has a reading for all kanji', () => {
    const sentences = all.flatMap((w) => w.senses.flatMap((s) => s.sentences))
    expect(new Set(sentences.map((s) => s.ja)).size).toBe(sentences.length)
    for (const { ja, en } of sentences) {
      expect(ja.split(/<b>[^<]+<\/b>/).length, ja).toBe(2)
      expect(ja.replace(/<\/?b>/g, ''), ja).not.toMatch(/[<>*]/)
      expect(ja.replace(/[\p{Script=Han}々]+\[[ぁ-ゖ]+\]/gu, ''), ja).not.toMatch(/[\p{Script=Han}[\]]/u)
      expect(en.trim(), ja).not.toBe('')
    }
  })
})

describe('which words', () => {
  const cards = studiedWords([{ text: 'もう', reading: 'もう' }, { text: '掛ける', reading: 'かける' }])

  it('takes those on cards, however they are written there, and the particles', () => {
    expect(chosen(all, 'mine', cards).map((w) => w.word)).toEqual(['もう', 'かける', 'から', 'と'])
  })

  it('takes all without cards, or when asked to, or only the one', () => {
    expect(chosen(all, 'mine', studiedWords([]))).toEqual(all)
    expect(chosen(all, 'all', cards)).toEqual(all)
    expect(chosen(all, 'もう|もう', studiedWords([]))).toEqual([word('もう')])
  })
})

describe('a round', () => {
  // Chance has a part in it.
  const many = (test: () => void) => { for (let i = 0; i < 100; i++) test() }

  it('asks about a few words several times, in turns, and never the same sentence twice', () => many(() => {
    const { questions } = new Round(all, 10, nobody, never, NOW)
    expect(questions).toHaveLength(10)
    expect(new Set(questions.map((q) => q.word))).toEqual(new Set(all.slice(0, 3)))
    expect(new Set(questions.map((q) => q.ja)).size).toBe(10)
    for (const [i, q] of questions.entries()) expect(q.word).not.toBe(questions[i + 1]?.word)
  }))

  it('ends with the sentences when there is only one word', () => {
    const w = word('なかなか')
    const { questions } = new Round([w], 40, nobody, never, NOW)
    expect(questions.map((q) => q.ja).sort()).toEqual(w.senses.flatMap((s) => s.sentences.map((x) => x.ja)).sort())
  })

  it('starts with words that were missed, then due ones, begun ones, new ones, and known ones last', () => {
    const [known, begun, due, missed, fresh] = ['もう', 'また', 'まだ', 'いる', 'ある'].map(word)
    const stats = new Map<string, ItemStat>()
    for (const w of [known, due, missed]) for (const s of w.senses) stats.set(itemId(w, s), stat())
    stats.set(itemId(begun, begun.senses[0]), stat())
    stats.set(itemId(due, due.senses[0]), stat({ due: NOW - 1 }))
    stats.set(itemId(missed, missed.senses[0]), stat({ due: NOW - 1, misses: 2 }))
    const some = [known, begun, due, missed, fresh]
    const asked = (count: number) => new Set(new Round(some, count, (id) => stats.get(id), never, NOW).questions.map((q) => q.word))
    expect(asked(4)).toEqual(new Set([missed]))
    expect(asked(8)).toEqual(new Set([missed, due]))
    expect(asked(12)).toEqual(new Set([missed, due, begun]))
    expect(asked(16)).toEqual(new Set([missed, due, begun, fresh]))
  })

  it('takes the sentences that were asked least', () => many(() => {
    const w = word('もう')
    const fresh = new Set(w.senses.map((s) => s.sentences[2].ja))
    const first = new Round([w], 1, nobody, (ja) => (fresh.has(ja) ? 0 : 1), NOW).questions[0]
    expect(fresh).toContain(first.ja)
  }))

  it('brings a missed meaning back in another sentence, but not right away', () => many(() => {
    const round = new Round(all, 10, nobody, never, NOW)
    const before = round.questions
    const { sense, ja } = before[0]
    round.missed(0)
    expect(round.questions).toHaveLength(10)
    expect(round.questions.slice(0, 2)).toEqual(before.slice(0, 2))
    const back = round.questions.slice(2).filter((q) => q.sense === sense)
    expect(back.length).toBeGreaterThan(0)
    expect(back.map((q) => q.ja)).not.toContain(ja)
    expect(new Set(round.questions.map((q) => q.ja)).size).toBe(10)
  }))

  it('stays as it is when the last one is missed', () => {
    const round = new Round(all, 10, nobody, never, NOW)
    const before = round.questions
    round.missed(9)
    round.missed(8)
    expect(round.questions).toBe(before)
  })
})
