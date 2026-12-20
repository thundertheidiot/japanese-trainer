import { describe, expect, it } from 'vitest'
import data from '../../data/vocab/sentences.json'
import { isCorrect, isPrefix } from '../../lib/quiz/answer'
import { toQuizItem } from './items'
import { loadSentences } from './load'

describe('sentences', async () => {
  const sentences = await loadSentences()

  it('nearly all are quizzable', () => {
    expect(sentences.length).toBeGreaterThan(data.entries.length * 0.98)
  })
  it('accept their shown answer, spaced or not, and typing it letter by letter', () => {
    for (const e of sentences) {
      const item = toQuizItem(e, { showFurigana: true })!
      const answer = item.answers[0]
      expect(isCorrect(item, answer), `${e.text} ${answer}`).toBe(true)
      expect(isCorrect(item, answer.replace(/ /g, '')), e.text).toBe(true)
      expect(isPrefix(item, answer.slice(0, answer.length >> 1)), e.text).toBe(true)
    }
  })
  it('have a spaced answer with spoken particles', () => {
    const e = sentences.find((s) => s.text === '恋は盲目。')!
    expect(e.romaji).toBe('koi wa moumoku')
  })
})
