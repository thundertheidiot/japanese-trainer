import { describe, expect, it } from 'vitest'
import type { AnkiNote } from '../../lib/anki'
import { buildQuery, cleanField, guessFields, noteAudio, noteToEntries, parseAnkiFurigana } from './notes'

const note = (fields: Record<string, string>, noteId = 1): AnkiNote => ({
  noteId,
  modelName: 'Test',
  tags: [],
  fields: Object.fromEntries(Object.entries(fields).map(([k, value], order) => [k, { value, order }])),
})

const KAISHI = [
  'Word', 'Word Reading', 'Word Meaning', 'Word Furigana', 'Word Audio', 'Sentence', 'Sentence Meaning',
  'Sentence Furigana', 'Sentence Audio', 'Notes', 'Pitch Accent', 'Pitch Accent Notes', 'Frequency', 'Picture',
]

describe('guessFields', () => {
  it('maps Kaishi-style notes', () => {
    expect(guessFields(KAISHI)).toEqual({
      text: 'Word',
      reading: 'Word Reading',
      furigana: 'Word Furigana',
      meaning: 'Word Meaning',
      sentence: 'Sentence Furigana',
      sentenceMeaning: 'Sentence Meaning',
    })
  })
  it('maps basic Front/Back notes', () => {
    expect(guessFields(['Front', 'Back'])).toMatchObject({ text: 'Front', meaning: 'Back' })
  })
})

describe('noteAudio', () => {
  const audio = (fields: Record<string, string>) => noteAudio(note(fields), guessFields(Object.keys(fields)))
  it('tells the word from the sentence by field name', () => {
    expect(audio({ Word: '犬', 'Sentence Audio': '[sound:s.mp3]', 'Word Audio': '[sound:a&amp;b.mp3]', 'Pitch Accent': 'x' })).toEqual({ word: 'a&b.mp3', sentence: 's.mp3' })
    expect(audio({ Expression: '犬', Audio: '[sound:w.ogg]', 'Example Sound': '' })).toEqual({ word: 'w.ogg', sentence: undefined })
  })
  it('finds recordings kept next to the text', () => {
    expect(audio({ Front: '犬 [sound:w.mp3]', Back: 'dog', Sentence: '犬です。[sound:s.mp3]' })).toEqual({ word: 'w.mp3', sentence: 's.mp3' })
    expect(audio({ Front: '犬', Back: 'dog' })).toEqual({})
  })
})

describe('cleanField', () => {
  it('drops html, sounds and entities', () => {
    expect(cleanField('<b>本当</b>&nbsp;です[sound:x.mp3]<br>ね')).toBe('本当 です ね')
    expect(cleanField('a &amp; b &#x3042;')).toBe('a & b あ')
  })
})

describe('parseAnkiFurigana', () => {
  it('handles spaces and bold', () => {
    const p = parseAnkiFurigana('その 話[はなし]は<b>本[ほん] 当[とう]</b>ですか。')
    expect(p.text).toBe('その話は本当ですか。')
    expect(p.reading).toBe('そのはなしはほんとうですか。')
  })
})

describe('noteToEntries', () => {
  const map = guessFields(KAISHI)
  it('builds a word and a sentence from a Kaishi note', () => {
    const { entries, skipped } = noteToEntries(
      note({
        Word: '立つ', 'Word Reading': 'たつ', 'Word Meaning': 'to stand, to rise', 'Word Furigana': '立[た]つ',
        'Sentence Furigana': '彼[かれ]はステージに<b>立[た]った</b>。', 'Sentence Meaning': 'He stood on stage.',
      }, 42),
      map,
      0,
    )
    expect(skipped).toBe(0)
    expect(entries.map((e) => [e.id, e.kind, e.text, e.reading, e.meaning])).toEqual([
      ['anki:42', 'word', '立つ', 'たつ', 'to stand, to rise'],
      ['anki:42:sentence', 'sentence', '彼はステージに立った。', 'かれはステージにたった。', 'He stood on stage.'],
    ])
  })
  it('falls back to the reading field, then the lookup', () => {
    const m = { text: 'Front', reading: 'Reading', meaning: 'Back' }
    expect(noteToEntries(note({ Front: '学校', Reading: 'がっこう、がこう', Back: 'school' }), m, 0).entries[0].segments)
      .toEqual([{ text: '学校', ruby: 'がっこう' }])
    expect(noteToEntries(note({ Front: '猫', Reading: '', Back: 'cat' }), m, 0, () => 'ねこ').entries[0].reading).toBe('ねこ')
    expect(noteToEntries(note({ Front: '猫', Reading: '', Back: 'cat' }), m, 0)).toMatchObject({ entries: [], skipped: 1 })
  })
})

describe('words written alike', () => {
  const map = guessFields(KAISHI)
  const entry = (id: number, word: string, reading: string, meaning: string, sentence = '') =>
    noteToEntries(note({ Word: word, 'Word Reading': reading, 'Word Meaning': meaning, 'Sentence Furigana': sentence }, id), map, 0).entries[0]
  it('carry their sentence, without its furigana', () => {
    expect(entry(1, '方', 'かた', 'person', 'あの<b> 方[かた]</b>は 先生[せんせい]です。').context).toEqual({ before: 'あの', word: '方', after: 'は先生です。' })
    expect(entry(1, '方', 'かた', 'person', 'あの 方[かた]です。').context).toEqual({ before: 'あの方です。', word: '', after: '' })
    expect(entry(1, '方', 'かた', 'person').context).toBeUndefined()
  })
  it('are marked, unless they are the same card twice', async () => {
    const { sharedSpellings } = await import('../vocab/items')
    const words = [entry(1, '方', 'かた', 'person'), entry(2, '方', 'ほう', 'direction'), entry(3, '本', 'ほん', 'book'), entry(4, '本', 'ほん', 'book')]
    expect([...sharedSpellings(words)]).toEqual(['anki:1', 'anki:2'])
  })
})

describe('buildQuery', () => {
  it('combines deck, scope and extra search', () => {
    expect(buildQuery('Kaishi 1.5k', 'studied', '')).toBe('"deck:Kaishi 1.5k" -is:new')
    expect(buildQuery('', 'all', '')).toBe('deck:*')
    expect(buildQuery('', 'week', 'tag:verb')).toBe('rated:7 tag:verb')
  })
})

describe('dialogue sentences', () => {
  it('drop speaker labels and quote brackets', () => {
    const p = parseAnkiFurigana('A「これは<b>何[なん]</b>ですか。」<br/>B「 本[ほん]です。」')
    expect(p.text).toBe('「これは何ですか。」「本です。」')
    expect(p.reading).toBe('「これはなんですか。」「ほんです。」')
    const { entries } = noteToEntries(note({ S: 'A「これは<b>何[なん]</b>ですか。」<br/>B「 本[ほん]です。」' }), { sentence: 'S' }, 0)
    expect(entries.map((e) => e.kind)).toEqual(['sentence'])
  })
})

describe('several readings', () => {
  const map = guessFields(KAISHI)
  it('accepts every reading furigana or the reading field lists', async () => {
    const { toQuizItem } = await import('../vocab/items')
    const { isCorrect } = await import('../../lib/quiz/answer')
    const nani = noteToEntries(note({ Word: '何', 'Word Reading': 'なに・なん', 'Word Furigana': '何[なに・なん]' }), map, 0).entries[0]
    expect([nani.reading, nani.altReadings]).toEqual(['なに', ['なん']])
    const item = toQuizItem(nani, { showFurigana: true })!
    expect(item.answers).toEqual(['nani', 'nan'])
    for (const s of ['nani', 'nan']) expect(isCorrect(item, s)).toBe(true)
    for (const s of ['naninan', 'na']) expect(isCorrect(item, s)).toBe(false)

    const yon = noteToEntries(note({ Word: '四', 'Word Reading': 'よん・し', 'Word Furigana': '四[よん]' }), map, 0).entries[0]
    expect([yon.reading, yon.altReadings]).toEqual(['よん', ['し']])
  })
})
