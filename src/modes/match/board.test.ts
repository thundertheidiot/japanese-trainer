import { describe, expect, it } from 'vitest'
import type { QuizItem } from '../../lib/quiz/types'
import { glosses } from '../../lib/quiz/meaning'
import { MatchBoard, conflicts } from './board.svelte'

const word = (id: string, meaning: string, prompt = id): QuizItem =>
  ({ id, prompt, meaning, answers: [id], script: 'hiragana' }) as QuizItem

describe('conflicts', () => {
  it('splits glosses and drops notes', () => {
    expect(glosses('Hello; good afternoon (casual)')).toEqual(['hello', 'good afternoon'])
  })
  it('flags shared meanings and identical spellings', () => {
    expect(conflicts(word('a', 'big; large'), word('b', 'large (size)'))).toBe(true)
    expect(conflicts(word('a', 'one', 'x'), word('b', 'two', 'x'))).toBe(true)
    expect(conflicts(word('a', 'cat'), word('b', 'dog'))).toBe(false)
  })
  it('flags near-synonyms but keeps distinct meanings apart', () => {
    expect(conflicts(word('a', 'nice to meet you (first meeting)'), word('b', 'pleased to meet you'))).toBe(true)
    expect(conflicts(word('a', 'thanks'), word('b', 'thank you very much'))).toBe(true)
    expect(conflicts(word('a', 'to go'), word('b', 'to go out; to leave'))).toBe(true)
    expect(conflicts(word('a', 'hello; good afternoon'), word('b', 'good evening'))).toBe(false)
    expect(conflicts(word('a', 'good night'), word('b', 'good evening'))).toBe(false)
    expect(conflicts(word('a', 'to eat'), word('b', 'to drink'))).toBe(false)
  })
})

describe('comma-separated glosses', () => {
  it('keep words apart that share one of their meanings', () => {
    const pairs = [
      ['which, what', 'how, what'],
      ['again, also', 'another, again'],
      ['talk, story', 'to talk, to speak'],
      ['you (polite)', 'you (to a friend)'],
    ]
    for (const [a, b] of pairs) expect(conflicts(word('a', a), word('b', b)), `${a} / ${b}`).toBe(true)
    expect(conflicts(word('a', 'to teach, to tell'), word('b', 'to put, to place'))).toBe(false)
  })
})

describe('MatchBoard', () => {
  const items = Array.from({ length: 12 }, (_, i) => word(`w${i}`, `meaning ${i}`))

  /** Every word on the left has its meaning on the right, and decoys belong to off-board words. */
  function checkConsistent(b: MatchBoard) {
    const left = b.left.filter((x) => x)
    const cards = b.right.filter((c) => c)
    for (const w of left) expect(cards.filter((c) => c!.item.id === w!.id && !c!.decoy)).toHaveLength(1)
    for (const c of cards.filter((c) => c!.decoy)) expect(left.some((w) => w!.id === c!.item.id)).toBe(false)
    expect(new Set(cards.map((c) => c!.item.id)).size).toBe(cards.length)
  }

  it('plays through every word, keeping the board consistent', () => {
    const b = new MatchBoard(items, { size: 5, decoys: 2 })
    expect(b.left).toHaveLength(5)
    expect(b.right.filter((c) => c)).toHaveLength(7)
    const seen = new Set<string>()
    for (let guard = 0; !b.finished && guard < 100; guard++) {
      checkConsistent(b)
      const li = b.left.findIndex((x) => x)
      const w = b.left[li]!
      seen.add(w.id)
      b.replace(li, b.right.findIndex((c) => c?.item.id === w.id))
    }
    expect(b.finished).toBe(true)
    expect(seen.size).toBe(items.length)
  })

  it('never puts clashing meanings on the board together', () => {
    const clash = [word('big', 'big'), word('large', 'big; large'), ...items.slice(0, 6)]
    for (let run = 0; run < 30; run++) {
      const b = new MatchBoard(clash, { size: 5, decoys: 2 })
      while (!b.finished) {
        const owners = [...b.left.filter((x) => x !== null), ...b.right.flatMap((c) => (c ? [c.item] : []))]
        expect(owners.some((o) => o.id === 'big') && owners.some((o) => o.id === 'large')).toBe(false)
        const li = b.left.findIndex((x) => x)
        b.replace(li, b.right.findIndex((c) => c?.item.id === b.left[li]!.id))
      }
    }
  })

  it('handles runs smaller than the board', () => {
    const b = new MatchBoard(items.slice(0, 2), { size: 5, decoys: 2 })
    expect(b.left).toHaveLength(2)
    checkConsistent(b)
  })
})
