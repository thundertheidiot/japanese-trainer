import { expect, it } from 'vitest'
import { kaishiCard } from './card'

const card = (fields: Record<string, string>) =>
  ({ cardId: 1, intervals: [], fields: Object.entries(fields).map(([name, value]) => ({ name, value })) })

it('reads a Kaishi card', () => {
  const c = kaishiCard(
    card({
      Word: '名前', 'Word Meaning': 'name', 'Word Furigana': '名[な] 前[まえ]', 'Word Audio': '[sound:w.mp3]',
      Sentence: 'あなたの<b>名前</b>を', 'Sentence Furigana': 'あなたの<b>名[な] 前[まえ]</b>を 教[おし]えて', Picture: '<img src="a &amp; b.webp">',
    }),
  )!
  expect(c.wordFurigana).toEqual([{ text: '名', ruby: 'な' }, { text: '前', ruby: 'まえ' }])
  expect(c.sentence.map((p) => [p.bold, p.segments.map((s) => s.text).join('')])).toEqual([[false, 'あなたの'], [true, '名前'], [false, 'を']])
  expect(c.sentenceFurigana[2].segments).toContainEqual({ text: '教', ruby: 'おし' })
  expect(c).toMatchObject({ wordAudio: 'w.mp3', sentenceAudio: '', picture: 'a & b.webp' })
})

it('keeps the spaces of ordinary text', () => {
  const c = kaishiCard(card({ Word: 'x', 'Word Meaning': 'x', Sentence: 'Welcome to 日本[にほん] now' }))!
  expect(c.sentence[0].segments.map((s) => s.text).join('')).toBe('Welcome to日本 now')
})

it('leaves other note types to the plain view', () => {
  expect(kaishiCard(card({ Front: 'hi' }))).toBeNull()
})
