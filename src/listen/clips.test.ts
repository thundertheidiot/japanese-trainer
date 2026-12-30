import { describe, expect, it } from 'vitest'
import type { ItemStat } from '../../server/types'
import type { AnkiNote } from '../lib/anki'
import { kanaToRomaji } from '../lib/japanese/romaji'
import { isCorrect } from '../lib/quiz/answer'
import { loadPremade } from '../sentences/premade'
import { toQuizItem } from '../sources/vocab/items'
import { clipOf, listenId, pickClips, spokenClip, type CardClip } from './clips'

const note = (noteId: number, over: Record<string, string> = {}): AnkiNote => ({
  noteId, modelName: 'Test', tags: [],
  fields: Object.fromEntries(
    Object.entries({
      Word: '犬', 'Word Reading': 'いぬ', 'Word Meaning': 'dog', 'Word Audio': '[sound:w.mp3]',
      'Sentence Furigana': '<b>犬[いぬ]</b>は 庭[にわ]へ 行[い]った。', 'Sentence Meaning': 'The dog went to the garden.', 'Sentence Audio': '[sound:s.mp3]', ...over,
    }).map(([k, value], order) => [k, { value, order }]),
  ),
})
const sentence = { what: 'sentence', answer: 'meaning' } as const

describe('clipOf', () => {
  it('takes the recording that was asked for, and counts it for the word', () => {
    const c = clipOf(note(7), sentence)!
    expect([c.file, c.entry.text, c.word?.text, listenId(c)]).toEqual(['s.mp3', '犬は庭へ行った。', '犬', 'anki:7#listening'])
    expect(clipOf(note(7), { what: 'word', answer: 'heard' })).toMatchObject({ file: 'w.mp3', entry: { text: '犬' } })
  })
  it('leaves out what cannot be played or checked', () => {
    expect(clipOf(note(7, { 'Sentence Audio': '' }), sentence)).toBeNull()
    expect(clipOf(note(7, { 'Sentence Meaning': '' }), sentence)).toBeNull()
    expect(clipOf(note(7, { 'Sentence Meaning': '' }), { what: 'sentence', answer: 'heard' })).not.toBeNull()
  })
})

describe('pickClips', () => {
  const stat = (due: number): ItemStat => ({ box: 1, due, seen: 1, misses: 0, last: 0 })
  const clip = (id: number, text = `文${id}`) => ({ ...clipOf(note(id), sentence)!, entry: { ...clipOf(note(id), sentence)!.entry, text } }) as CardClip
  it('starts with what is due for listening, then what was never heard', () => {
    const history = { 'anki:1#listening': stat(500), 'anki:2#listening': stat(50), 'anki:3#listening': stat(20), 'anki:4': stat(1) }
    const ids = (n: number) => pickClips([1, 2, 3, 4].map((i) => clip(i)), n, history, 100).map((c) => c.noteId)
    expect(ids(10)).toEqual([3, 2, 4, 1])
    expect(ids(2)).toEqual([3, 2])
  })
  it('asks a sentence that is on two cards once', () => {
    expect(pickClips([clip(1, '同じ'), clip(2, '同じ')], 10, { 'anki:2#listening': stat(50) }, 100).map((c) => c.noteId)).toEqual([2])
  })
})

it('accepts what was heard in kana as well as rōmaji', () => {
  const item = toQuizItem(clipOf(note(1), sentence)!.entry, { showFurigana: true })!
  for (const s of ['inu wa niwa e itta', 'いぬはにわへいった。', 'いぬわ にわえ いった', 'イヌハニワヘイッタ']) expect(isCorrect(item, kanaToRomaji(s)), s).toBe(true)
  for (const s of ['inu wa niwa ni itta', 'いぬはにわへいた', '犬', 'いぬh', 'っ']) expect(isCorrect(item, kanaToRomaji(s)), s).toBe(false)
})

it('can ask about every premade sentence', async () => {
  for (const { ja, en } of await loadPremade()) {
    const c = spokenClip({ sentence: { ja, en, wordIds: [] }, words: [], fresh: [] })
    const item = toQuizItem(c.entry, { showFurigana: true })
    expect(item && isCorrect(item, kanaToRomaji(c.entry.reading)), ja).toBe(true)
  }
})
