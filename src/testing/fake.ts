import { vi } from 'vitest'
import { skillId, type Skill } from '../../server/schedule'
import type { CardDownload, CardsState, CheckResult, DayDone, DuelSentencesRequest, FailedSentence, GenerateRequest, HistoryRow, JishoWord, Plant, PremadeState, ProgressState, StoryEpisode, StoryState, ReviewEnd, ReviewState, ReviewStatus, Member, ServerConfig, StudyEvent, SyncRequest, SyncResponse } from '../../server/types'
import type { AnkiNote } from '../lib/anki'

/** Everything outside the app, for tests that open the whole of it (see app.ts): the server with its Anki and AI, and what happy-dom has no real version of. */

export interface Card {
  id: number
  word: string
  reading: string
  meaning: string
}

const WORDS = `犬 いぬ dog, 猫 ねこ cat, 水 みず water, 山 やま mountain, 川 かわ river, 花 はな flower, 空 そら sky, 雨 あめ rain, 雪 ゆき snow, 車 くるま car,
駅 えき station, 本 ほん book, 耳 みみ ear, 口 くち mouth, 朝 あさ morning, 夜 よる night, 春 はる spring, 夏 なつ summer, 秋 あき autumn, 冬 ふゆ winter,
学校 がっこう school, 学生 がくせい student, 先生 せんせい teacher`

export const CARDS: Card[] = WORDS.split(/,\s+/).map((w, i) => {
  const [word, reading, meaning] = w.split(' ')
  return { id: i + 1, word, reading, meaning }
})
export const cards = (...words: string[]): Card[] => words.map((w) => CARDS.find((c) => c.word === w)!)

/** Something typed for a word that wasn't right, just now. */
export function wrongAnswer(word: string, typed: string, skill: Skill): StudyEvent {
  const [{ id, reading, meaning }] = cards(word)
  return { uid: `${word} ${typed}`, at: Date.now(), itemId: skillId(`anki:${id}`, skill), prompt: word, reading, meaning, mode: skill === 'meaning' ? 'meaning' : 'single', correct: false, wrong: [typed] }
}

/** Replies that wait until the test lets them go. */
export interface Held {
  /** Requests waiting. */
  readonly waiting: number
  /** Answers what is asked from now on right away. What was asked before still waits. */
  pass(): void
  /** Lets everything go. */
  release(): void
}

interface Gate {
  waiting: number
  open: Promise<void>
}

/** What the server lets through to the cards. Anything else it refuses, as `requestPermission`. */
const ANKI_ACTIONS = ['version', 'deckNames', 'findNotes', 'findCards', 'notesInfo']

/** An error reply. */
class Refusal extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Change its fields before opening the app, or while it's open: a reply is made when it's asked for. */
export class Fake {
  /** Null when no AI is set up. */
  ai: string | null = 'some-model'
  /** Null when no deck can be reviewed here. */
  deck: string | null = 'Kaishi'
  /** Whether the cards have recordings. */
  recordings = true
  /** Who is logged in; null when the server has no login. */
  login: ServerConfig['login'] = null
  members: Member[] = []
  stories = [{ id: 'the-bus', title: 'The bus', read: false }]
  /** What opens when one of them is chosen. */
  premade: StoryEpisode = {
    day: 'story:the-bus', number: 0, title: 'The bus', scene: 'Aya waits.', summary: '', cast: [{ name: 'アヤ', about: '' }], words: [],
    lines: [{ speaker: '', ja: 'バスです。', en: 'It is a bus.', newWords: 1, grammar: [], tokens: [{ text: 'バス', base: 'バス', pos: '名詞', detail: '一般', reading: 'バス' }], pieces: [{ segments: [{ text: 'バス' }], kind: 'new', base: 'バス', reading: 'バス', cards: [], from: 0, to: 1 }] }],
    grammar: { introduced: null, missing: null, practised: [] }, questions: [{ question: 'What is it?', options: ['A car', 'A bus', 'A train'], answer: 'A bus', line: 0 }],
  }
  /** What is left to review, more than any session takes. */
  due: Card[] = Array.from({ length: 100 }, (_, i) => CARDS[i % CARDS.length])
  /** New cards beyond today's. */
  fresh: Card[] = []
  /** Failed in Anki since yesterday. A card graded Again gets in here. */
  failed = cards('犬', '猫')
  /** Earlier sentence translations still to redo. */
  failedSentences: FailedSentence[] = []
  /** Seen in Anki this week. */
  week = CARDS.slice(0, 6)
  /** Missed in the trainer, and due again. */
  missed: { skill: Skill; of: Card[] }[] = [
    { skill: 'reading', of: cards('学校', '山') },
    { skill: 'production', of: cards('川') },
  ]
  /** Answers the server has, for mix-ups and the page of a word. The app's own are added. */
  answers = [wrongAnswer('犬', 'cat', 'meaning')]
  /** Steps of the day done on any device. */
  done: string[] = []
  garden: Plant[] = []
  /** What Jisho finds, whatever is searched for. */
  dictionary: JishoWord[] = [{ slug: '犬', common: true, jlpt: 5, forms: [{ text: '犬', reading: 'いぬ' }], senses: [{ meaning: 'hound', kind: 'Noun', notes: [], see: ['猫'] }] }]
  /** What the AI says about answers. */
  verdict: Omit<CheckResult, 'feedback'> = { verdict: 'correct', missedIds: [] }
  /** What the server gets from a link. */
  download: CardDownload | null = null
  /** Paths that only answer with an error, and its status. */
  readonly broken = new Map<string, number>()

  readonly requests: { path: string; url: string; method: string; body: unknown }[] = []
  /** Asked for, but nothing here answers it. */
  readonly unknown: string[] = []

  #session = 0
  /** Whether it was finished, or never started. */
  #over = true
  #turn = 0
  #given: Card[] = []
  readonly #gates = new Map<string, Gate>()

  /** What each path answers. When the app asks for something new, this is the place. */
  readonly replies: Record<string, (body: any) => unknown> = {
    'GET /api/config': (): ServerConfig => ({ app: 'japanese-trainer', ai: this.ai, tutor: false, voice: false, reviewDeck: this.deck, login: this.login }),
    'GET /api/members': () => this.#members(),
    'POST /api/members/logout': ({ id }: { id: string }) => {
      this.members = this.members.map((m) => (m.id === id ? { ...m, logins: 0 } : m))
      return this.#members()
    },
    'POST /api/sync': ({ events }: SyncRequest): SyncResponse => {
      this.answers.push(...events)
      return { rows: this.#history(), cursor: '1' }
    },
    'POST /api/today': ({ day, done }: DayDone): DayDone => ({ day, done: (this.done = [...new Set([...this.done, ...done])]) }),
    'GET /api/stories': (): PremadeState => ({ stories: this.stories }),
    'POST /api/stories/open': () => this.premade,
    'POST /api/stories/read': ({ id }: { id: string }): PremadeState => ({ stories: (this.stories = this.stories.map((s) => (s.id === id ? { ...s, read: true } : s))) }),
    'GET /api/story': (): StoryState => ({ today: '2026-12-30', writing: false, rewriting: null, error: '', steer: { text: '', keep: false }, episodes: [] }),
    'GET /api/progress': (): ProgressState => this.#progress(),
    'GET /api/jisho': () => ({ words: this.dictionary, more: false }),
    'GET /api/mixups': () => ({ answers: this.answers }),
    'POST /api/mixups/pairs': () => ({ pairs: [] }),
    'POST /api/anki': ({ action, params }) =>
      ANKI_ACTIONS.includes(action) ? { result: this.#anki(action, params), error: null } : { result: null, error: 'unsupported action' },
    'GET /api/anki/stuck': () => ({ cards: [] }),
    'GET /api/anki/audio': () => ({}),
    'GET /api/review': (): ReviewStatus => this.#status(),
    'POST /api/review/start': () => this.#open(),
    'POST /api/review/answer': ({ session, turn, grade }: { session: string; turn: number; grade: number }) => {
      if (![1, 2, 3, 4].includes(grade)) throw new Refusal(400, 'grade must be 1 to 4')
      this.#check(session, turn)
      const card = this.due.shift()!
      this.#given.push(card)
      if (grade === 1) this.failed = [card, ...this.failed.filter((c) => c !== card)]
      return this.#review()
    },
    'POST /api/review/undo': ({ session, turn }: { session: string; turn: number }) => {
      this.#check(session, turn)
      if (!this.#given.length) throw new Refusal(409, 'There is nothing to undo.')
      this.due.unshift(this.#given.pop()!)
      return this.#review()
    },
    'POST /api/review/more': ({ count }: { count: number }) => {
      this.due.push(...this.fresh.splice(0, count))
      return this.#open()
    },
    'POST /api/review/finish': ({ session }: { session: string }): ReviewEnd => {
      this.#check(session)
      this.#over = true
      return { ...this.#status(), newLeft: this.fresh.length }
    },
    'GET /api/review/media': () => ({}),
    'GET /api/cards': () => this.#cards(),
    'GET /api/cards/download': () => ({ download: this.download }),
    'POST /api/cards/download': () => ({ download: (this.download = { name: 'example.com', got: 0, total: null, adding: false, ended: 0, error: '', done: null }) }),
    'POST /api/cards/deck': () => this.#cards(),
    'POST /api/cards/new': () => this.#cards(),
    'GET /api/ai/models': () => ({ models: ['some-model', 'other-model'], error: '', standard: 'some-model', chosen: {}, instructions: {} }),
    'POST /api/ai/instructions': (body) => ({ instructions: body }),
    'GET /api/ai/conversation': () => ({ conversation: null }),
    'GET /api/ai/failed-sentences': () => ({ sentences: this.failedSentences }),
    'POST /api/ai/sentences': ({ words, count }: GenerateRequest) => ({
      sentences: Array.from({ length: count }, (_, i) => ({ ja: 'これです。', en: `This is it, ${i}.`, wordIds: [words[i % words.length].id] })),
    }),
    'POST /api/ai/duel': ({ words }: DuelSentencesRequest) => ({
      sentences: words.map((w) => ({ wordId: w.id, ja: `あれは<b>${w.text}</b>です。`, en: `That is the ${w.meaning}.` })),
    }),
    'POST /api/sentences/answer': () => ({ ok: true }),
    'POST /api/ai/check': (): CheckResult => ({ ...this.verdict, feedback: '' }),
  }

  /** Anki searches the app makes, by a part that tells them apart. */
  readonly #searches: [RegExp, (found: RegExpExecArray) => Card[]][] = [
    // What comes next in the deck, and what was missed lately, for a story.
    [/prop:pos|rated:14:1/, () => []],
    [/nid:([\d,]+)/, ([, ids]) => CARDS.filter((c) => ids.split(',').includes(String(c.id)))],
    [/rated:(2|30):1/, () => this.failed],
    [/rated:7/, () => this.week],
    [/rated:1\b/, () => this.#given],
    [/is:due/, () => this.due],
    // Known for so long that they could be asked from English.
    [/prop:ivl/, () => []],
    [/-is:new/, () => CARDS],
    [/^deck:\*$/, () => CARDS],
  ]

  /** Holds back the replies to a path, from now on. */
  hold(path: string): Held {
    let release!: () => void
    const gate: Gate = { waiting: 0, open: new Promise<void>((resolve) => (release = resolve)) }
    const pass = () => void (this.#gates.get(path) === gate && this.#gates.delete(path))
    this.#gates.set(path, gate)
    return {
      get waiting() {
        return gate.waiting
      },
      pass,
      release() {
        pass()
        release()
      },
    }
  }

  /** How often a path was asked for. */
  count = (path: string): number => this.requests.filter((r) => r.path === path).length

  /** Takes the place of the browser's own. */
  install(): void {
    vi.stubGlobal('fetch', this.#fetch)
    vi.stubGlobal('Audio', SilentAudio)
    // Whoever wants less motion doesn't have to wait for the rain on a word, and neither do the tests.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion') }))
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:recording')
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
    vi.spyOn(Element.prototype, 'animate').mockImplementation(() => new DoneAnimation() as unknown as Animation)
  }

  #fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = url.split('?')[0]
    const body = init?.body ? JSON.parse(init.body as string) : undefined
    const method = init?.method ?? 'GET'
    this.requests.push({ path, url, method, body })
    const { status, reply } = this.#answer(`${method} ${path}`, path, body)
    const text = JSON.stringify(reply)
    const gate = this.#gates.get(path)
    if (gate) {
      gate.waiting++
      await gate.open
      gate.waiting--
    }
    // Not a real Response: reading one takes a while of its own, and then nobody could tell when the page is done.
    return { ok: status === 200, status, text: async () => text, json: async () => JSON.parse(text), blob: async () => new Blob() } as Response
  }

  #answer(route: string, path: string, body: unknown): { status: number; reply: unknown } {
    const known = route in this.replies
    if (!known) this.unknown.push(route)
    const broken = known ? this.broken.get(path) : 404
    if (broken) return { status: broken, reply: { error: `${path} is broken` } }
    try {
      return { status: 200, reply: this.replies[route](body) }
    } catch (e) {
      if (e instanceof Refusal) return { status: e.status, reply: { error: e.message } }
      throw e
    }
  }

  #anki(action: string, params: any): unknown {
    if (action === 'deckNames') return ['Kaishi']
    if (action === 'notesInfo') return (params.notes as number[]).map((id) => this.#note(CARDS.find((c) => c.id === id)!))
    if (action === 'findNotes' || action === 'findCards') {
      for (const [part, find] of this.#searches) {
        const found = part.exec(params.query)
        if (found) return [...new Set(find(found).map((c) => c.id))]
      }
    }
    this.unknown.push(`${action} ${JSON.stringify(params)}`)
    return []
  }

  #fields({ id, word, reading, meaning }: Card): Record<string, string> {
    const sound = (kind: string) => (this.recordings ? `[sound:${kind}-${id}.mp3]` : '')
    return {
      Word: word, 'Word Reading': reading, 'Word Meaning': meaning, 'Word Furigana': `${word}[${reading}]`, 'Word Audio': sound('word'),
      Sentence: `<b>${word}</b>です。`, 'Sentence Meaning': `It's the ${meaning}.`, 'Sentence Furigana': `<b>${word}[${reading}]</b>です。`, 'Sentence Audio': sound('sentence'),
    }
  }

  #note(c: Card): AnkiNote {
    return { noteId: c.id, modelName: 'Kaishi', tags: [], fields: Object.fromEntries(Object.entries(this.#fields(c)).map(([name, value], order) => [name, { value, order }])) }
  }

  #members() {
    if (this.login?.tier !== 'owner') throw new Refusal(403, 'Only the owner can do this')
    return { members: this.members }
  }

  #cards = (): CardsState => ({
    decks: ['Kaishi', 'Grammar'].map((name, id) => ({ id, name, cards: 10, recent: 0, newPerDay: 10 })), reviewDeck: this.deck,
    sync: { server: '', username: null, last: 0, error: '', choose: false, media: false },
  })

  #status = (): ReviewStatus => ({ deck: this.deck, counts: { new: 0, learning: 0, review: this.due.length }, syncError: null })

  /** Another one, which ends the one before. */
  #open(): ReviewState {
    this.#session++
    this.#over = false
    this.#turn = 0
    this.#given = []
    return this.#review()
  }

  /** As server/review.ts, but an answer sent twice isn't known again. */
  #check(session: string, turn = this.#turn): void {
    if (this.#over || session !== `session ${this.#session}`) throw new Refusal(409, 'This review session was opened somewhere else or has ended.')
    if (turn !== this.#turn) throw new Refusal(409, 'This page is behind: another card is up by now.')
  }

  #review(): ReviewState {
    const [card] = this.due
    return {
      session: `session ${this.#session}`, turn: ++this.#turn, counts: this.#status().counts, canUndo: !!this.#given.length,
      card: card ? { cardId: card.id, fields: Object.entries(this.#fields(card)).map(([name, value]) => ({ name, value })), intervals: ['1m', '6m', '3d', '7d'] } : null,
    }
  }

  #history(): Record<string, HistoryRow> {
    return Object.fromEntries(this.missed.flatMap(({ skill, of }) => of.map((c) => [skillId(`anki:${c.id}`, skill), { last: 1, stat: { box: 0, due: 1, seen: 1, misses: 1, last: 1 } }])))
  }

  /** Level 0, as every level reached is celebrated in front of everything else. */
  #progress = (): ProgressState => ({
    xp: 0, level: 0, into: 0, size: 100, rank: { ja: '種', en: 'Seed' }, today: { day: '', xp: 0, goal: 200 }, streak: { days: 0, charms: 0, safe: false },
    quests: [], badges: [], days: [], garden: this.garden,
  })
}

/** Over as soon as somebody waits for it. */
class DoneAnimation {
  currentTime = 0
  cancel() {}
  set onfinish(then: () => void) {
    queueMicrotask(then)
  }
}

/** Never makes a sound, or says that it did. */
class SilentAudio extends EventTarget {
  src = ''
  play = async () => {}
  pause() {}
  removeAttribute() {}
}
