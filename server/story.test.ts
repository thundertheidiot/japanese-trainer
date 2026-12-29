import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from './app.ts'
import { chooseGrammar, grammarItemId, grammarQuestions } from './grammar.ts'
import { Store } from './store.ts'
import { ownerWith } from './testing.ts'
import { Stories } from './story.ts'
import type { StoryEpisode, StoryState, StudyWord } from './types.ts'

// Every check loads the tokenizer's dictionary, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

const card = (text: string, reading: string, meaning: string): StudyWord => ({ id: `anki:${text}`, text, reading, meaning })
const words = [card('私', 'わたし', 'I'), card('本', 'ほん', 'book'), card('これ', 'これ', 'this'), card('学校', 'がっこう', 'school'), card('行く', 'いく', 'to go')]
const upcoming = [card('犬', 'いぬ', 'dog')]

const OK = { speaker: 'アン', ja: 'これは本[ほん]です。', en: 'This is a book.' }
const HARD = { speaker: '', ja: '猫[ねこ]は駅[えき]です。', en: 'The cat is a station.' }
const NO_GRAMMAR = { speaker: 'ケン', ja: '本[ほん]!', en: 'A book!' }
const story = (lines: object[], more = {}) => ({ title: 'A book', lines, summary: 'Ann found a book.', cast: [], ...more })
/** The point a beginner starts with; the lines above use it. */
const FIRST = chooseGrammar({}).introduce!.id

let servers: Server[] = []
let base = ''
let aiUrl = ''
let store: Store
let replies: (object | number)[] = []
let prompts: string[] = []
let requests: { model: string; instructions: string; input: string; previous_response_id?: string }[] = []
const ai = () => ({ baseUrl: aiUrl, model: 'test' })

const listen = async (s: Server) => {
  servers.push(s)
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`
}
beforeEach(async () => {
  // Shortly before 4 am the study day would change under them.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 5, 15, 12) })
  replies = []
  prompts = []
  requests = []
  aiUrl = await listen(
    createServer(async (req, res) => {
      let body = ''
      for await (const c of req) body += c
      requests.push(JSON.parse(body))
      prompts.push(requests.at(-1)!.input)
      // Rereading finds nothing, unless the test has rewritten lines or a failure for it.
      const next = replies[0]
      const nothing = prompts.at(-1)!.startsWith('Read the episode again') && (next === undefined || (typeof next === 'object' && 'title' in next))
      if (nothing) prompts.pop()
      const reply = nothing ? { lines: [] } : (replies.shift() ?? 500)
      if (typeof reply === 'number') res.writeHead(reply).end('no')
      else res.end(JSON.stringify({ id: `reply-${prompts.length}`, status: 'completed', output: [{ type: 'reasoning', content: [] }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reply) }] }] }))
    }),
  )
  store = new Store(':memory:')
  base = await listen(createApp({ ...ownerWith(store), staticDir: '/nonexistent', ai: ai() }))
})
afterEach(() => {
  vi.useRealTimers()
  for (const s of servers) s.close()
  servers = []
})

const post = (body: object = { words, upcoming }) => fetch(`${base}/api/story`, { method: 'POST', body: JSON.stringify(body) })
const state = async () => (await (await fetch(`${base}/api/story`)).json()) as StoryState
const settled = () => vi.waitFor(async () => expect((await state()).writing).toBe(false), { timeout: 50_000, interval: 50 })
async function write(): Promise<StoryEpisode> {
  expect((await post()).status).toBe(200)
  await settled()
  const s = await state()
  expect(s.error).toBe('')
  return (await (await fetch(`${base}/api/story/episode?day=${s.today}`)).json()) as StoryEpisode
}

it('writes one episode a day, however often it is asked', async () => {
  replies = [story([OK, OK])]
  const [a, b] = await Promise.all([post(), post()])
  expect([((await a.json()) as StoryState).writing, ((await b.json()) as StoryState).writing]).toEqual([true, true])
  await settled()
  const e = await write()
  expect(prompts).toHaveLength(1)
  expect((await state()).episodes).toEqual([{ day: e.day, number: 1, title: 'A book' }])
  expect(e.lines[0]).toMatchObject({ ...OK, newWords: 0 })
  expect(e.lines[0].tokens.map((t) => t.text)).toEqual(['これ', 'は', '本', 'です', '。'])
  expect(e.words.map((w) => w.text)).toEqual(['本', 'これ'])
  expect(e.grammar).toEqual({ introduced: FIRST, missing: null, practised: [], planned: [] })
  for (const part of ['学校(がっこう)', '犬(いぬ) dog', 'アン: a student']) expect(prompts[0]).toContain(part)
})

it('has only the lines with too many new words rewritten', async () => {
  store.setSetting('ai-instructions', { story: 'More cats.', tutor: 'x' })
  replies = [story([OK, HARD, OK]), { lines: [{ number: 2, speaker: '(narrator)', ja: '犬[いぬ]は学校[がっこう]です。', en: 'x' }, { number: 9, ja: '。', en: 'x' }] }]
  const e = await write()
  expect(prompts).toHaveLength(2)
  expect(prompts[1]).toContain("Line 2 (猫[ねこ]は駅[えき]です。) has 2 words the learner doesn't know: 猫、駅.")
  expect(prompts[1]).not.toMatch(/- Line [13] /)
  // It goes on in the same conversation, so nothing is said twice.
  expect(requests.map((r) => r.previous_response_id)).toEqual([undefined, 'reply-1'])
  expect(requests[1].instructions).toBe(requests[0].instructions)
  expect(requests[0].instructions).toMatch(/:\nMore cats\.$/)
  expect(prompts[1]).not.toContain('Words the learner knows')
  expect(e.lines.map((l) => l.newWords)).toEqual([0, 1, 0])
  // An upcoming card is still new, but it comes with its meaning.
  expect(e.lines[1].speaker).toBe('')
  expect(e.words.map((w) => w.text)).toContain('犬')
})

it('gives up after two rewrites, keeps the story and says what is wrong with it', async () => {
  const still = { lines: [{ number: 1, ...HARD }] }
  replies = [story([HARD, OK]), still, still, still]
  const e = await write()
  expect(prompts).toHaveLength(3)
  expect(e.lines.map((l) => l.newWords)).toEqual([2, 0])
  expect(e.lines[0].pieces.filter((p) => p.kind === 'new').map((p) => p.base)).toEqual(['猫', '駅'])
})

it('keeps the story when rewriting fails, too', async () => {
  replies = [story([HARD, OK]), 500]
  expect((await write()).lines[0].newWords).toBe(2)
})

it('asks for the new grammar when the AI left it out', async () => {
  replies = [story([NO_GRAMMAR, NO_GRAMMAR]), { lines: [{ number: 2, ...OK }] }]
  const e = await write()
  expect(prompts[1]).toContain('Nothing uses')
  expect(e.lines[1].ja).toBe(OK.ja)
  expect(e.grammar).toMatchObject({ introduced: FIRST, missing: null })
})

it('admits it when the new grammar never made it in', async () => {
  replies = [story([NO_GRAMMAR]), { lines: [] }, { lines: [] }]
  expect((await write()).grammar).toEqual({ introduced: null, missing: FIRST, practised: [], planned: [] })
})

it('brings back missed grammar', async () => {
  const at = Date.now() - 1000
  store.sync({ resets: {}, rows: {}, events: [{ uid: '1', at, itemId: grammarItemId(FIRST), prompt: 'x', mode: 'story', correct: false, wrong: ['y'] }] })
  replies = [story([OK]), 500]
  const e = await write()
  expect(e.grammar.practised).toEqual([FIRST])
  expect(e.grammar.introduced).not.toBe(FIRST)
  const asked = grammarQuestions(e.lines, e.grammar.practised, 5)
  expect(asked[0]).toMatchObject({ id: FIRST, line: 0 })
  expect(asked[0].options).toContain(asked[0].answer)
})

it('reports a failure and can be asked again', async () => {
  replies = [500, story([OK])]
  await post()
  await settled()
  expect(await state()).toMatchObject({ episodes: [], error: expect.stringContaining('500') })
  expect((await write()).number).toBe(1)
})

it('remembers yesterday, and who joined', async () => {
  const day = 24 * 60 * 60 * 1000
  const now = Date.now()
  const stories = new Stories(store)
  replies = [
    story([OK, { speaker: 'ユウタ', ja: 'ユウタです。', en: "I'm Yuta." }], { cast: [{ name: 'ユウタ', about: 'the new neighbour' }, { name: '山田', about: 'not in katakana' }] }),
    story([{ speaker: '', ja: 'ユウタは学校[がっこう]です。', en: 'Yuta is at school.' }]),
  ]
  for (const at of [now - day, now]) {
    stories.write(ai(), { words, upcoming }, at)
    await vi.waitFor(() => expect(stories.state(at).writing).toBe(false), { timeout: 50_000 })
  }
  for (const part of ['Ann found a book.', 'ユウタ: the new neighbour', 'ユウタ: ユウタです。']) expect(prompts[1]).toContain(part)
  expect(prompts[1]).not.toContain('山田')
  const [today] = stories.state(now).episodes
  expect(today.number).toBe(2)
  expect(store.episode(today.day)!.lines[0]).toMatchObject({ newWords: 0 })
})

it('needs words', async () => {
  expect((await post({ words: [], upcoming })).status).toBe(400)
  expect((await post({ words: 'x' })).status).toBe(400)
  expect((await fetch(`${base}/api/story/episode?day=2000-01-01`)).status).toBe(404)
})

it('still asks about reviews the story left out', async () => {
  const at = Date.now() - 24 * 60 * 60 * 1000
  const shaky = ['desu', 'wa', 'ka']
  store.sync({ resets: {}, rows: {}, events: shaky.map((id) => ({ uid: id, at, itemId: grammarItemId(id), prompt: id, mode: 'story', correct: false, wrong: ['x'] })) })
  replies = [story([NO_GRAMMAR])]
  const { grammar, lines } = await write()
  expect(grammar).toMatchObject({ introduced: null, practised: [] })
  expect(grammar.planned!.toSorted()).toEqual(shaky.toSorted())
  expect(grammarQuestions(lines, grammar.planned!, 5)).toHaveLength(3)
})

it('takes one rewrite per line, however many the AI sends', async () => {
  replies = [story([HARD, OK]), { lines: Array.from({ length: 500 }, () => ({ number: 1, ...OK })) }]
  expect((await write()).lines.map((l) => l.newWords)).toEqual([0, 0])
})

/** Writes the episodes of days in a row, the last one today. */
async function writeDays(n: number) {
  const stories = new Stories(store)
  for (let i = 0; i < n; i++) {
    const at = Date.now() - (n - 1 - i) * 24 * 60 * 60 * 1000
    stories.write(ai(), { words, upcoming }, at)
    await vi.waitFor(() => expect(stories.state(at).writing).toBe(false), { timeout: 50_000 })
    expect(stories.state(at).error).toBe('')
  }
}

it('works in words missed lately, but not ones known again', async () => {
  const answer = (itemId: string, correct: boolean, ago: number, days = 0) =>
    ({ uid: `${itemId}${ago}${days}`, at: Date.now() - ago * 1000 - days * 86_400_000, itemId, prompt: 'x', mode: 'single', correct, wrong: [] })
  store.sync({
    resets: {}, rows: {},
    events: [
      answer('vocab:学校|がっこう', false, 9), answer('anki:本#meaning', false, 9), answer('anki:本', true, 8), answer('anki:本', true, 7),
      answer('anki:私', false, 9, 20), answer('anki:猫', false, 9),
    ],
  })
  replies = [story([OK])]
  await post({ words, upcoming, missed: ['anki:行く', 'anki:gone', 7] })
  await settled()
  const line = prompts[0].split('\n').find((l) => l.startsWith('Words the learner got wrong lately'))!
  for (const part of ['学校(がっこう) school', '行く(いく) to go']) expect(line).toContain(part)
  for (const part of ['本(', '私(', '猫']) expect(line).not.toContain(part)
})

it('gets the learner notes, and nothing about misses when there are none', async () => {
  store.addNote('me', 'Likes trains')
  replies = [story([OK])]
  await write()
  expect(prompts[0]).toContain('- Likes trains')
  expect(prompts[0]).not.toContain('got wrong lately')
})

it('carries a summary of the whole story along, even when the AI forgets it once', async () => {
  replies = [story([OK], { soFar: 'Ann owns a magic book.' }), story([OK]), story([OK])]
  await writeDays(3)
  expect(prompts[0]).not.toContain('The story so far')
  for (const p of prompts.slice(1)) expect(p).toContain('The story so far:\nAnn owns a magic book.')
})

it('shows all episodes of a story that has no summary of the whole yet', async () => {
  replies = Array.from({ length: 7 }, (_, i) => story([OK], { summary: `Summary ${i}.` }))
  await writeDays(7)
  expect(prompts[6]).toContain('Summary 0.')
})

const steer = (body: object) => fetch(`${base}/api/story/steer`, { method: 'POST', body: JSON.stringify(body) })

it('follows a wish for one episode', async () => {
  expect((await steer({ text: 5 })).status).toBe(400)
  expect(((await (await steer({ text: ' To the sea ', keep: false })).json()) as StoryState).steer).toEqual({ text: 'To the sea', keep: false })
  replies = [500, story([OK])]
  await post()
  await settled()
  // It wasn't used yet.
  expect((await state()).steer.text).toBe('To the sea')
  await write()
  expect(prompts[1]).toContain('To the sea')
  expect((await state()).steer.text).toBe('')
})

it('keeps a wish that goes for every episode, and one that came while writing', async () => {
  replies = [story([OK]), story([OK])]
  const stories = new Stories(store)
  stories.setSteer({ text: 'Less food', keep: true })
  stories.write(ai(), { words, upcoming }, Date.now() - 86_400_000)
  await vi.waitFor(() => expect(stories.state().writing).toBe(false), { timeout: 50_000 })
  expect(stories.steer()).toEqual({ text: 'Less food', keep: true })
  stories.setSteer({ text: 'A mystery', keep: false })
  stories.write(ai(), { words, upcoming })
  stories.setSteer({ text: 'A festival', keep: false })
  await vi.waitFor(() => expect(stories.state().writing).toBe(false), { timeout: 50_000 })
  expect(prompts[1]).toContain('A mystery')
  expect(stories.steer().text).toBe('A festival')
})

it('uses the model picked for the story', async () => {
  const pick = (body: object) => fetch(`${base}/api/ai/models`, { method: 'POST', body: JSON.stringify(body) })
  expect((await pick({ story: 5 })).status).toBe(400)
  expect(await (await pick({ story: 'big' })).json()).toEqual({ chosen: { story: 'big' } })
  replies = [story([OK])]
  await write()
  expect(requests[0].model).toBe('big')
  expect(await (await pick({ story: null })).json()).toEqual({ chosen: {} })
})

const question = (line: unknown, more = {}) => ({ question: 'What is it?', options: ['A book', 'A dog', 'A school'], line, ...more })

it('asks about the plot, but not about lines that were rewritten or are not there', async () => {
  replies = [
    story([OK, HARD, OK], { questions: [question(1), question(2, { question: 'Rewritten?' }), question(9), question(3, { options: ['A', 'A', 'B'] }), question('x'), 'x', question(3, { question: 'And then?' })] }),
    { lines: [{ number: 2, ...OK }] },
  ]
  const { questions } = await write()
  expect(questions!.map((q) => [q.question, q.line, q.answer])).toEqual([['What is it?', 0, 'A book'], ['And then?', 2, 'A book']])
  for (const q of questions!) expect(q.options.toSorted()).toEqual(['A book', 'A dog', 'A school'])
})

it('drops the plot questions when a line was left out, as the numbers are off then', async () => {
  replies = [story([{ ja: '' }, OK, OK], { questions: [question(2)] })]
  expect((await write()).questions).toEqual([])
})

const reply = (body: object) => fetch(`${base}/api/story/reply`, { method: 'POST', body: JSON.stringify(body) })
const ASK = { speaker: 'ケン', ja: 'これは本[ほん]ですか。', en: 'Is this a book?' }

it('lets you write back to someone in the story', async () => {
  replies = [story([OK], { ask: ASK })]
  const { day, ask, lines } = await write()
  expect(ask).toMatchObject({ ...ASK, newWords: 0 })
  expect(lines).toHaveLength(1)

  const answer = { ja: 'いいね。', en: 'Nice.' }
  replies = [{ verdict: 'close', corrected: '本[ほん]です。', feedback: 'You need です.', answer }, { verdict: 'correct', corrected: 'the same', feedback: '', answer }]
  expect(((await (await reply({ day, text: ' 本だす ' })).json()) as StoryEpisode).replies).toMatchObject([{ text: '本だす', verdict: 'close', corrected: '本[ほん]です。', feedback: 'You need です.', answer }])
  expect(prompts.at(-1)).toContain('ケン (Ann\'s friend from school')
  await reply({ day, text: 'はい' })
  expect(prompts.at(-1)).toContain('The learner wrote: "本だす"')
  // It's there on other devices too, and nothing is corrected that was right.
  expect(store.episode(day)!.replies!.map((r) => r.corrected)).toEqual(['本[ほん]です。', ''])

  expect((await reply({ day, text: ' ' })).status).toBe(400)
  expect((await reply({ day, text: 'あ'.repeat(501) })).status).toBe(400)
  expect((await reply({ day: '2000-01-01', text: 'はい' })).status).toBe(404)
  replies = [{ verdict: 'fine' }]
  expect((await reply({ day, text: 'はい' })).status).toBe(502)
  expect(store.episode(day)!.replies).toHaveLength(2)
})

it('has nobody ask when it would be too hard, or is nobody from the story', async () => {
  replies = [story([OK], { ask: { ...HARD, speaker: 'ケン' } })]
  const { day, ask } = await write()
  expect(ask).toBeUndefined()
  expect((await reply({ day, text: 'はい' })).status).toBe(400)
})

it('has lines that make no sense rewritten, though the words are fine', async () => {
  const better = { ...OK, ja: '私[わたし]は学校[がっこう]へ行[い]きます。', en: 'I go to school.' }
  replies = [story([OK, OK], { scene: 'Ann is at school.' }), { lines: [{ number: 2, ...better }, { number: 1, ...HARD }] }]
  const e = await write()
  expect(prompts[0]).toContain('Ordinary life in the real world')
  expect(prompts[1]).toContain('2. アン: これは本[ほん]です。')
  // A clearer line may not be a harder one.
  expect(e.lines.map((l) => l.ja)).toEqual([OK.ja, better.ja])
  expect(e.scene).toBe('Ann is at school.')
})

const rewrite = (from: string) => fetch(`${base}/api/story/rewrite`, { method: 'POST', body: JSON.stringify({ words, upcoming, from }) })

it('writes all episodes again from the start, each going on from the new one', async () => {
  replies = [1, 2, 3].map((n) => story([OK], { title: `Old ${n}`, summary: `Old summary ${n}.`, soFar: `Old so far ${n}.` }))
  await writeDays(3)
  const days = (await state()).episodes.map((e) => e.day).reverse()
  const { introduced } = store.episode(days[0])!.grammar
  prompts = []
  replies = [1, 2, 3].map((n) => story([OK], { title: `New ${n}`, summary: `New summary ${n}.`, soFar: `New so far ${n}.` }))
  expect(((await (await rewrite(days[0])).json()) as StoryState).writing).toBe(true)
  await settled()
  const s = await state()
  expect(s).toMatchObject({ error: '', rewriting: null })
  expect(s.episodes).toEqual([3, 2, 1].map((n) => ({ day: days[n - 1], number: n, title: `New ${n}` })))
  expect(prompts).toHaveLength(3)
  expect(prompts[0]).not.toContain('The story so far')
  expect(prompts[0]).toContain('"Old 1": Old summary 1.')
  expect(prompts[1]).toContain('The story so far:\nNew so far 1.')
  expect(prompts[2]).not.toContain('Old so far')
  expect(store.episode(days[0])!.grammar.introduced).toBe(introduced)
})

it('writes only the latest episode again, and keeps the old ones when it fails', async () => {
  replies = [1, 2].map((n) => story([OK], { title: `Old ${n}` }))
  await writeDays(2)
  const [latest, first] = (await state()).episodes.map((e) => e.day)
  const titles = async () => (await state()).episodes.map((e) => e.title)
  replies = [story([OK], { title: 'New 1' }), 500]
  await rewrite(first)
  await settled()
  expect((await state()).error).toContain('500')
  expect(await titles()).toEqual(['Old 2', 'Old 1'])
  replies = [story([OK], { title: 'New 2' })]
  await rewrite(latest)
  await settled()
  expect(await titles()).toEqual(['New 2', 'Old 1'])
  expect((await rewrite('2000-01-01')).status).toBe(404)
})
