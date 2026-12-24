import { beforeEach, describe, expect, it } from 'vitest'
import type { StudyEvent } from '../../server/types'
import { recordAnswer } from '../lib/history.svelte'
import { outbox, updateOutbox } from '../lib/outbox.svelte'
import type { AnkiNote } from '../lib/anki'
import { DUEL_SIZE, makeDuel, optionText, playable } from './duel'
import { likelyPairs, pairKey, pickPairs, tally } from './pairs'
import { parseSentence, WordIndex, wordsOf, type Word } from './words'

const DAY = 24 * 60 * 60 * 1000
const NOW = 1000 * DAY

let nextId = 1
const note = (word: string, reading: string, meaning: string, sentence = ''): AnkiNote => ({
  noteId: nextId++, modelName: 'Words', tags: [],
  fields: Object.fromEntries(Object.entries({ word, reading, meaning, sentence, en: 'English' }).map(([k, value], order) => [k, { value, order }])),
})
const FIELDS = { text: 'word', reading: 'reading', meaning: 'meaning', sentence: 'sentence', sentenceMeaning: 'en' }
const make = (...rows: [string, string, string, string?][]) => wordsOf(rows.map((r) => note(...r)), () => FIELDS)

const words = make(
  ['これ', 'これ', 'this'],
  ['それ', 'それ', 'that'],
  ['あれ', 'あれ', 'that over there'],
  ['どれ', 'どれ', 'which, what'],
  ['どう', 'どう', 'how, what'],
  ['何', 'なに', 'what'],
  ['聞く', 'きく', 'to hear', '<b>音[おと]</b>'],
  ['聞く', 'きく', 'to ask', '<b>道[みち]</b>'],
  ['書く', 'かく', 'to write'],
)
const [kore, sore, are, dore, dou, nani, hear, ask, write] = words

let clock = NOW
const answer = (w: { id: string; prompt: string; reading?: string; meaning?: string }, wrong: string[], over: Partial<StudyEvent> = {}): StudyEvent => ({
  uid: String(clock), at: clock++, itemId: w.id, prompt: w.prompt, reading: w.reading, meaning: w.meaning, mode: 'single', correct: false, wrong, ...over,
})
const kana = (k: string) => ({ id: `katakana:${k}`, prompt: k })
const duel = (w: Word, against: Word, correct: boolean, wrong: string[] = []) =>
  answer(w, wrong, { itemId: `${w.id}#meaning`, mode: 'duel', correct, against: against.id })
/** Pairs and their strength, as "a/b": n. */
const strengths = (answers: StudyEvent[], studied = words) =>
  Object.fromEntries([...tally(answers, new WordIndex(studied, answers)).values()].map((t) => [`${t.a.prompt}/${t.b.prompt}`, t.strength]))

describe('tally', () => {
  it('reads a picked meaning as the word it belongs to, though others share a gloss', () => {
    expect(strengths([answer(kore, ['which, what'], { mode: 'match' })])).toEqual({ 'これ/どれ': 1 })
  })

  it('reads typed English as another word, typos and all', () => {
    expect(strengths([answer(kore, ['that over there'], { itemId: `${kore.id}#meaning`, mode: 'meaning' })])).toEqual({ 'これ/あれ': 1 })
    expect(strengths([answer(kore, ['to wriet'], { itemId: `${kore.id}#listening`, mode: 'listen' })])).toEqual({ 'これ/書く': 1 })
  })

  it('reads typed romaji as the kana or word with that reading', () => {
    expect(strengths([answer(kana('シ'), ['tsu'])])).toEqual({ 'シ/ツ': 1 })
    expect(strengths([answer(kana('ア'), ['o'])])).toEqual({ 'ア/オ': 1 })
    expect(strengths([answer(write, ['nani'])])).toEqual({ '書く/何': 1 })
  })

  it('shares a wrong answer between two words, and drops one that fits more or none', () => {
    expect(strengths([answer(write, ['kiku'])])).toEqual({ '書く/聞く': 0.5 })
    expect(tally([answer(write, ['kiku'])], new WordIndex(words, [])).size).toBe(2)
    const meaning = { itemId: `${kore.id}#meaning`, mode: 'meaning' }
    expect(strengths([answer(kore, ['what'], meaning), answer(kore, ['banana'], meaning), answer(kore, ['koer'])])).toEqual({})
  })

  it('does not take an answer that also fits the word itself for a mix-up', () => {
    expect(strengths([answer(dore, ['what'], { mode: 'match' })])).toEqual({})
  })

  it('counts a mistake repeated within one round once', () => {
    expect(strengths([answer(kana('シ'), ['tsu', 'tsu'])])).toEqual({ 'シ/ツ': 1 })
  })

  it('leaves out sentences and grammar points', () => {
    const others = ['grammar:te-iru', `${kore.id}:sentence`, 'sentence:これ'].map((itemId) => answer(kore, ['which, what'], { itemId, mode: 'match' }))
    expect(strengths(others)).toEqual({})
  })

  it('treats a dictionary word as the card for the same word', () => {
    const vocab = answer({ id: 'vocab:何|なに', prompt: '何', reading: 'なに', meaning: 'what; how many' }, ['to write'], { mode: 'match' })
    const [t] = tally([vocab], new WordIndex(words, [vocab])).values()
    expect(t.a).toBe(nani)
  })

  it('works without cards, from the answers alone', () => {
    const some = [answer(sore, ['this'], { mode: 'match' }), answer(kore, ['that'], { mode: 'match' })]
    expect(strengths(some, [])).toEqual({ 'それ/これ': 2 })
  })

  it('takes a quarter off per right duel answer, in time order and never below nothing', () => {
    const miss = () => answer(kore, ['which, what'], { mode: 'match' })
    const clean = () => Array.from({ length: DUEL_SIZE }, (_, i) => (i % 2 ? duel(kore, dore, true) : duel(dore, kore, true)))
    expect(strengths([miss(), miss(), ...clean()])).toEqual({ 'これ/どれ': 0 })
    const banked = [...clean(), ...clean(), miss()]
    expect(strengths(banked)).toEqual({ 'どれ/これ': 1 })
    expect(strengths(banked.toReversed())).toEqual({ 'どれ/これ': 1 })
  })

  describe('with recorded duels', () => {
    beforeEach(() => updateOutbox(() => (outbox.events = [])))

    it('counts a wrong pick once, for the pair named by `against`', () => {
      // The pick is also 何's whole meaning, and shares a gloss with どう.
      recordAnswer({ ...dore, id: `${dore.id}#meaning` }, false, { now: clock++, mode: 'duel', wrong: ['what'], against: kore.id })
      recordAnswer({ ...kore, id: `${kore.id}#meaning` }, false, { now: clock++, mode: 'duel', wrong: ['どれ'], against: dore.id })
      expect(strengths(outbox.events)).toEqual({ 'どれ/これ': 2 })
    })
  })
})

describe('likelyPairs', () => {
  const likely = (studied: Word[], ...failed: Word[]) => likelyPairs(studied, new Set(failed.map((w) => w.id))).map((p) => `${p.a.prompt}/${p.b.prompt}`)

  it('finds words alike in spelling, meaning or kana, when one was failed', () => {
    expect(likely(words, sore).sort()).toEqual(['これ/それ', 'それ/あれ', 'それ/どれ'])
    expect(likely(words, ask)).toEqual(['聞く/聞く'])
    expect(likely(words, nani).sort()).toEqual(['どう/何', 'どれ/何'])
    expect(likely(words)).toEqual([])
  })

  it('leaves out words that mean exactly the same', () => {
    const [a, b] = make(['さん', 'さん', 'big, large'], ['ざん', 'ざん', 'large, big'])
    expect(likely([a, b], a, b)).toEqual([])
  })
})

describe('pickPairs', () => {
  const index = new WordIndex(words, [])
  const failed = new Set(words.map((w) => w.id))

  it('puts real mix-ups first and does not guess them again', () => {
    const pairs = pickPairs(tally([answer(write, ['this'], { mode: 'match' }), answer(kore, ['that'], { mode: 'match' })], index), likelyPairs(words, failed), clock)
    expect(pairs.map((p) => p.kind).join(' ')).toMatch(/^real real( likely)+$/)
    expect(new Set(pairs.map((p) => p.key)).size).toBe(pairs.length)
  })

  it('stays within the number of words asked for', () => {
    const pairs = pickPairs(new Map(), likelyPairs(words, failed), clock, 4)
    expect(new Set(pairs.flatMap((p) => [p.a.id, p.b.id])).size).toBeLessThanOrEqual(4)
  })

  it('rests a guess after a good duel, for 30 days', () => {
    const t = tally(Array.from({ length: DUEL_SIZE }, () => duel(kore, sore, true)), index)
    const shown = (at: number) => pickPairs(t, likelyPairs(words, failed), at).some((p) => p.key === pairKey(kore, sore))
    expect(shown(clock)).toBe(false)
    expect(shown(clock + 31 * DAY)).toBe(true)
  })
})

describe('duel', () => {
  const kinds = (a: Word, b: Word) => new Set(makeDuel(a, b).map((q) => `${q.kind} ${optionText('meaning', q.target)}`))

  it('takes turns between the two directions, with both words asked', () => {
    const qs = makeDuel(kore, sore)
    expect(qs).toHaveLength(DUEL_SIZE)
    expect(qs.map((q) => q.kind).join(' ')).toBe('meaning word meaning word meaning word meaning word')
    for (const w of [kore, sore]) expect(qs.filter((q) => q.target === w)).toHaveLength(4)
  })

  it('asks words with one spelling in their sentence only', () => {
    expect(kinds(hear, ask)).toEqual(new Set(['meaning to hear', 'meaning to ask']))
    expect(playable(hear, { ...ask, sentence: undefined })).toBe(false)
    expect(playable(hear, { ...ask, sentence: hear.sentence })).toBe(false)
  })

  it('never asks what has two right answers', () => {
    const [think, consider] = make(['思う', 'おもう', 'to think'], ['考える', 'かんがえる', 'to think, to consider'])
    // "to think" is right for both.
    expect(kinds(think, consider)).toEqual(new Set(['meaning to think', 'word to think, to consider']))
    const [give, receive] = make(['あげる', 'あげる', 'to give (to others)'], ['くれる', 'くれる', 'to give (to me)'])
    expect(kinds(give, receive).size).toBe(4)
    expect(kinds(sore, are).size).toBe(4)
    expect(kinds(dore, dou).size).toBe(4)
    expect(playable(kore, { ...sore, meaning: 'This' })).toBe(false)
  })

  it('leaves out kana that are read alike', () => {
    const index = new WordIndex([], [])
    const k = (id: string) => index.get(`hiragana:${id}`)!
    expect(playable(k('ず'), k('づ'))).toBe(false)
    expect(kinds(k('お'), k('を'))).toEqual(new Set(['meaning o', 'word wo']))
  })
})

it('marks the studied word in a sentence', () => {
  const s = parseSentence('あの<b>人[ひと]</b>は、 私[わたし]の<b class="x">友達[ともだち]</b>です。', 'x')!
  expect(s.text).toBe('あの人は、私の友達です。')
  expect(s.parts.filter((p) => p.hit).map((p) => p.segments)).toEqual([[{ text: '人', ruby: 'ひと' }], [{ text: '友達', ruby: 'ともだち' }]])
  expect(parseSentence('', '')).toBeUndefined()
})

describe('what was heard', () => {
  const heard = (w: Word, wrong: string, over: Partial<StudyEvent> = {}) => strengths([answer(w, [wrong], { itemId: `${w.id}#listening`, mode: 'dictation', ...over })])
  it('compares what was written down with readings, in kana too', () => {
    expect(heard(write, 'nani')).toEqual({ '書く/何': 1 })
    expect(heard(write, 'なに')).toEqual({ '書く/何': 1 })
    // Not English, even if it looks like it.
    expect(heard(write, 'that')).toEqual({})
  })
  it('leaves whole sentences out', () => {
    expect(heard(kore, 'that', { mode: 'listen', prompt: 'これは本です。' })).toEqual({})
    expect(heard({ ...write, id: 'anki:999' }, 'that', { mode: 'listen', prompt: 'それは本です。' })).toEqual({})
  })
})

it('has no duels between two ways to say the same', () => {
  for (const [x, y] of [['to hear', 'hear'], ['city', 'a city'], ['not very', '(not) very'], ['to take the train', 'take a train'], ['cannot possibly', '(cannot) possibly']]) {
    const [a, b] = make(['町', 'まち', x], ['市', 'し', y])
    expect(playable(a, b), `${x} / ${y}`).toBe(false)
  }
})

it('stays quick with a year of answers', () => {
  const many = make(...Array.from({ length: 1500 }, (_, i): [string, string, string] => ['犬', 'いぬ', `meaning ${i}, other ${i}`]))
  const answers = many.slice(0, 1000).map((w, i) => answer(w, [`meaning ${1499 - i}`], { itemId: `${w.id}#meaning`, mode: 'meaning' }))
  const start = performance.now()
  expect(tally(answers, new WordIndex(many, answers)).size).toBeGreaterThan(700)
  // It took 15 s before the answers were worked out once. Generous, for busy machines.
  expect(performance.now() - start).toBeLessThan(5000)
})
