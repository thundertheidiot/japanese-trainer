import { expect, it } from 'vitest'
import { markRead, openPremade, premadeState, premadeStories } from './premade.ts'
import { grammarItemId } from './grammar.ts'
import { Store } from './store.ts'
import { parseMarkup } from './story-words.ts'
import type { ItemStat } from './types.ts'

const all = [...premadeStories().values()]
const word = (id: string, text: string, reading: string) => ({ id, text, reading, meaning: id })

it.each(all.map((s) => [s.id, s] as const))('%s has everything that the page needs', (id, s) => {
  expect(id).toMatch(/^[a-z\d-]{1,60}$/)
  expect([s.title, s.scene].every(Boolean)).toBe(true)
  const names = s.cast.map((p) => p.name)
  for (const l of s.lines) {
    expect(l.ja && l.en).toBeTruthy()
    if (l.speaker) expect(names).toContain(l.speaker)
    const { text, rubies } = parseMarkup(l.ja)
    for (const m of text.matchAll(/[\p{Script=Han}々]/gu)) expect(rubies.some((r) => r.from <= m.index && m.index < r.to), `${m[0]} in ${text}`).toBe(true)
  }
  expect(s.questions).toHaveLength(4)
  for (const q of s.questions) {
    expect(new Set(q.options).size).toBe(3)
    expect(s.lines[q.line - 1], q.question).toBeDefined()
  }
})

it('opens a story with what is on your cards, and nothing on them', async () => {
  const store = new Store(':memory:')
  const id = 'in-front-of-the-station'
  const { lines, words, questions, day } = (await openPremade(store, { id, words: [word('a', '友達', 'ともだち'), word('b', '犬', 'いぬ')], upcoming: [word('c', '映画', 'えいが')] }))!
  expect(day).toBe(`story:${id}`)
  expect(words.map((w) => w.id)).toEqual(['a', 'c'])
  expect(lines[1].pieces.find((p) => p.base === '友達')?.kind).toBe('known')
  expect(lines[1].pieces.find((p) => p.base === 'アヤ')?.kind).toBe('name')
  const raw = premadeStories().get(id)!.questions
  expect(questions!.map((q) => [q.answer, q.line])).toEqual(raw.map((q) => [q.options[0], q.line - 1]))
  expect((await openPremade(store, { id }))!.words).toEqual([])
  expect(await openPremade(store, { id: '../store' })).toBeNull()
})

it('asks only about grammar you have met', async () => {
  const store = new Store(':memory:')
  const id = 'in-front-of-the-station'
  expect((await openPremade(store, { id }))!.grammar.practised).toEqual([])
  const stat = { seen: 1, correct: 1, last: 1, box: 1, due: 1 } as unknown as ItemStat
  store.sync({ resets: {}, rows: { [grammarItemId('desu')]: { last: 1, stat } }, events: [] })
  expect((await openPremade(store, { id }))!.grammar.practised).toEqual(['desu'])
})

it('remembers which ones were read, and the words looked up in them', () => {
  const store = new Store(':memory:')
  const [{ id }] = all
  expect(markRead(store, 'nothing')).toBe(false)
  markRead(store, id)
  markRead(store, id)
  expect(premadeState(store).stories.filter((s) => s.read).map((s) => s.id)).toEqual([id])
  const lookup = { day: `story:${id}`, id: 'vocab:傘|かさ', at: Date.now() - 1000, text: '傘', reading: 'かさ', meaning: 'umbrella' }
  expect(store.sync({ resets: {}, rows: {}, events: [], lookups: [lookup, { ...lookup, day: 'story:../x' }] }).lookups).toMatchObject([lookup])
})
