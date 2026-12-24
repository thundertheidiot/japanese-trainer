import { expect, it } from 'vitest'
import { compileReading } from '../japanese/romaji'
import { loadVocab } from '../../sources/vocab/load'
import { alsoFits, isWord } from './produce'
import type { QuizItem } from './types'

const item = (prompt: string, reading: string, meaning: string): QuizItem => {
  const c = compileReading(reading)!
  return { id: prompt, prompt, reading, meaning, answers: [c.canonical], pattern: c.pattern, parts: c.parts, script: 'kanji' }
}
const teach = item('教える', 'おしえる', 'to teach, to tell')
const think = item('考える', 'かんがえる', 'to think, to consider')

it('takes a word in kanji, kana or rōmaji', () => {
  for (const typed of ['教える', 'おしえる', 'オシエル', 'oshieru', 'Osieru ', ' 教える。']) expect(isWord(teach, typed)).toBe(true)
  for (const typed of ['', '。', '考える', 'kangaeru', 'おしえ']) expect(isWord(teach, typed)).toBe(false)
})

it('knows other words for the same English, but not just any word', async () => {
  const dictionary = await loadVocab()
  expect(alsoFits(think, 'omou', dictionary)?.text).toBe('思う')
  expect(alsoFits(think, '思う', dictionary)?.text).toBe('思う')
  expect(alsoFits(think, 'oshieru', dictionary)).toBeNull()
  expect(alsoFits(think, 'kangaeru', dictionary)).toBeNull()
  expect(alsoFits(think, '', dictionary)).toBeNull()
  // The opposite, though without its brackets it reads the same.
  const notAlways = dictionary.find((e) => e.text === '必ずしも')!
  expect(notAlways.meaning).toContain('(not) necessarily')
  expect(alsoFits(item(notAlways.text, notAlways.reading, notAlways.meaning), 'kanarazu', dictionary)).toBeNull()
  expect(alsoFits(item('履く', 'はく', 'to wear (on your feet)'), 'kiru', dictionary)).toBeNull()
})
