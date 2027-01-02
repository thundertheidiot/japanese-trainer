import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bar, button, closeApp, formAsked, grade, key, lay, openApp, plan, planned, play, press, quiet, quiz, text, type, until, warmUp } from './testing/app'
import { conjugate } from './forms/verbs'
import type { CheckRequest, SyncRequest } from '../server/types'
import { cards, Fake, wrongAnswer } from './testing/fake'
import { MOST, REPLANS, type SessionStep } from './today/session'
import senses from './data/practice/senses.json'

/** The day's session, in the real app. src/testing has what is around it. */

beforeAll(warmUp, 60_000)

let fake: Fake
beforeEach(() => void (fake = new Fake()))
afterEach(closeApp)

const FINISH = '/api/review/finish'
const inGarden = () => button('Garden')?.getAttribute('aria-current') === 'true' && text().includes("Today's session")
/** Presses what the bar offers for going on. */
const goOn = () => press(bar()!.way!)
/** Answers all but the last of this session's reviews. */
async function allButOne() {
  expect(fake.due.length).toBeGreaterThan(MOST.review)
  for (let i = 1; i < MOST.review; i++) await grade('Good')
}

it("shows only a message when the things of another account can't be put aside", async () => {
  await openApp(fake)
  await press('Start today')
  // As when the app was opened offline, and the server says later who is logged in.
  const { server } = await import('./lib/server.svelte')
  server.noRoom = true
  await until(() => text().includes("This browser's storage is full"), 'the message')
  expect([bar(), button('Garden'), !!button('Log out')]).toEqual([null, undefined, true])
  server.noRoom = false
})

describe('from step to step', () => {
  it('goes through the whole plan, and ends in the Garden', async () => {
    await openApp(fake)
    const all = plan()
    expect(planned()).toEqual(Object.keys(MOST))
    await press('Start today')
    const seen: string[] = []
    while (bar()) {
      const { at, of, name, step, way } = bar()!
      expect([at, way]).toEqual([seen.length + 1, 'Skip'])
      seen.push(name)
      await play()
      expect(bar()).toMatchObject({ at, name, way: REPLANS.includes(step) ? 'Continue' : at === of ? 'Finish' : `Next: ${all[at]}` })
      await goOn()
    }
    expect(seen).toEqual(all)
    expect(inGarden()).toBe(true)
    expect(text()).toContain('Done for today')
    expect(button(/^(Start|Continue) today$/)).toBeUndefined()
  })

  it('continues with the steps that are left, skipped ones too', async () => {
    fake.due = cards('雪')
    await openApp(fake)
    const [reviews, first, skipped, ...rest] = plan()
    await press('Start today')
    await play()
    await goOn()
    expect(bar()!.name).toBe(first)
    await play()
    await goOn()
    expect(bar()!.name).toBe(skipped)
    await press('Skip')
    await press('End session')
    expect(plan()).toEqual([skipped, ...rest])
    expect(plan()).not.toContain(reviews)
    await press('Continue today')
    expect(bar()).toMatchObject({ at: 1, of: rest.length + 1, name: skipped, way: 'Skip' })
  })

  it('lets you skip again while retrying what was missed, and then goes on', async () => {
    fake.due = []
    await openApp(fake)
    const [first, second] = plan()
    await press('Start today')
    await play({ miss: '犬' })
    expect(bar()).toMatchObject({ name: first, way: 'Continue' })
    await press('Retry missed (1)')
    expect(bar()).toMatchObject({ name: first, way: 'Skip' })
    expect(await play()).toEqual(['犬'])
    expect(bar()).toMatchObject({ name: first, way: 'Continue' })
    await goOn()
    expect(bar()).toMatchObject({ at: 2, name: second, way: 'Skip' })
  })

  it.each<[string, SessionStep, () => void]>([
    ['recordings when the cards have none', 'listen', () => void (fake.recordings = false)],
  ])("doesn't plan %s", async (_, step, without) => {
    await openApp(fake)
    const all = planned()
    expect(all).toContain(step)
    await closeApp()
    without()
    await openApp(fake)
    expect(planned()).toEqual(all.filter((s) => s !== step))
  })

  it('plans neither reviews nor sentences before there are any cards', async () => {
    await openApp(fake)
    const all = planned()
    await closeApp()
    fake.deck = null
    await openApp(fake)
    expect(planned()).toEqual(all.filter((s) => s !== 'review' && s !== 'sentences'))
    expect(text()).toContain('No cards yet')
  })

  it("doesn't bring a skipped step back when what follows is picked again", async () => {
    await openApp(fake)
    const all = plan()
    await press('Start today')
    for (let at = 1; at <= all.length; at++) {
      expect(bar()).toMatchObject({ at, of: all.length, name: all[at - 1] })
      await press('Skip')
    }
    expect([bar(), inGarden(), plan()]).toEqual([null, true, all])
  })

  it('starts anew the next day', async () => {
    localStorage.setItem('japanese:today:v1', JSON.stringify({ day: '2020-01-01', done: Object.keys(MOST) }))
    fake.due = []
    await openApp(fake)
    const [first, ...rest] = planned()
    expect(rest).not.toEqual([])
    await press('Start today')
    await play()
    await press('End session')
    expect(planned()).toEqual(rest)
    expect(fake.done).toEqual([first])
  })

  it('leaves out what another device finished', async () => {
    await openApp(fake)
    const all = planned()
    await press('Start today')
    fake.done = ['duel', 'listen']
    await press('End session')
    expect(planned()).toEqual(all.filter((s) => !fake.done.includes(s)))
    await press('Continue today')
    await press('Skip')
    fake.done.push('readings')
    await play()
    await goOn()
    // The reply to the trouble words being done said so.
    expect(bar()!.step).toBe('production')
    expect(fake.done).toContain('drill')
  })

  it("doesn't wait for a server that never says what is done, but listens when it does", async () => {
    fake.done = ['duel']
    const reply = fake.hold('/api/today')
    await openApp(fake)
    expect(planned()).toContain('duel')
    expect(button('Continue today')).toBeUndefined()
    reply.release()
    await quiet()
    expect(planned()).not.toContain('duel')
    expect(button('Continue today')).toBeDefined()
  })

  it('has every other sentence translated into Japanese', async () => {
    fake.recordings = false
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    fake.grammar = []
    await openApp(fake)
    expect(planned()).toEqual(['sentences'])
    await press('Start today')
    await play()
    expect(fake.requests.filter((r) => r.path === '/api/ai/check').map((r) => (r.body as { direction: string }).direction)).toEqual(['ja-en', 'en-ja'])
  })

  it('goes on when the server fails to keep what is done', async () => {
    fake.due = cards('雪')
    fake.broken.set('/api/today', 500)
    await openApp(fake)
    const [, second, ...rest] = plan()
    await press('Start today')
    await play()
    await goOn()
    expect(bar()).toMatchObject({ at: 2, name: second })
    await press('End session')
    expect(plan()).toEqual([second, ...rest])
    expect(button('Continue today')).toBeDefined()
  })
})

describe('words looked up in the story', () => {
  it('are asked in the trouble words, and are gone once answered', async () => {
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    fake.grammar = []
    const [{ id, word, reading, meaning }] = cards('雪')
    localStorage.setItem('japanese:lookups:v1', JSON.stringify({ list: [{ day: '2026-01-01', id: `anki:${id}`, at: 1, joined: 2, text: word, reading, meaning }] }))
    await openApp(fake)
    expect(text()).toContain('1 looked up in the story')
    await press('Start today')
    expect(bar()!.step).toBe('drill')
    expect(await play()).toEqual(['雪'])
    await press('End session')
    await until(() => !text().includes('Planning…'), 'the plan')
    expect(text()).not.toContain('looked up in the story')
  })
})

describe('the duel', () => {
  it('is about what was just mixed up in the trouble words', async () => {
    fake.due = fake.answers = []
    await openApp(fake)
    expect(planned()).not.toContain('duel')
    await press('Start today')
    await play({ miss: '犬', as: 'cat' })
    await goOn()
    expect(bar()).toMatchObject({ at: 2, step: 'duel', way: 'Skip' })
    expect((await play()).sort()).toEqual(['犬', '猫'].sort())
  })

  it('is done after the last question, and offers the next step', async () => {
    fake.due = fake.failed = fake.week = []
    await openApp(fake)
    const [duel, next] = plan()
    const [, ...left] = planned()
    await press('Start today')
    expect(bar()!.step).toBe('duel')
    await play()
    expect(bar()).toMatchObject({ at: 1, name: duel, way: `Next: ${next}` })
    expect(fake.done).toEqual(['duel'])
    await goOn()
    expect(bar()).toMatchObject({ at: 2, name: next, way: 'Skip' })
    await press('End session')
    // Not by name: knowing what the two mean makes more words to ask from English.
    expect(planned()).toEqual(left)
  })

  it('asks about newly written sentences after the ones on the cards', async () => {
    fake.due = fake.failed = fake.week = []
    await openApp(fake)
    await press('Start today')
    const seen: string[] = []
    const watch = new MutationObserver(() => seen.push(document.querySelector('.question .sentence')?.textContent ?? ''))
    watch.observe(document.body, { childList: true, subtree: true })
    await play()
    watch.disconnect()
    expect(fake.count('/api/ai/duel')).toBe(1)
    expect(seen.some((s) => s.startsWith('あれは'))).toBe(true)
  })

  it("isn't done when you quit it", async () => {
    fake.due = fake.failed = fake.week = []
    await openApp(fake)
    const all = plan()
    await press('Start today')
    await press('Quit')
    expect([bar(), inGarden(), plan()]).toEqual([null, true, all])
  })
})

describe('reviews', () => {
  it('stop at the limit, sync, and only then let you continue', async () => {
    await openApp(fake)
    await press('Start today')
    await allButOne()
    expect(bar()!.way).toBe('Skip')
    const answer = fake.hold('/api/review/answer')
    const sync = fake.hold(FINISH)
    await grade('Good')
    expect([answer.waiting, bar()!.way]).toEqual([1, null])
    answer.release()
    await quiet()
    expect([sync.waiting, bar()!.way]).toEqual([1, null])
    expect(button('Show answer')).toBeUndefined()
    sync.release()
    await quiet()
    expect(bar()).toMatchObject({ at: 1, way: 'Continue' })
    expect(fake.count('/api/review/answer')).toBe(MOST.review)
    expect(fake.count(FINISH)).toBe(1)
  })

  it("don't count an answer to a session that was opened somewhere else, and offer a new one", async () => {
    await openApp(fake)
    await press('Start today')
    await grade('Good')
    // As another device does.
    fake.replies['POST /api/review/start']({})
    await grade('Good')
    expect(text()).toContain('opened somewhere else')
    expect([button('Show answer'), button('Good')]).toEqual([undefined, undefined])
    await press('Start again')
    expect(button('Show answer')).toBeDefined()
    expect(bar()!.way).toBe('Skip')
  })

  it('move on once after ← Finish, however long the sync takes', async () => {
    await openApp(fake)
    const [, second] = plan()
    await press('Start today')
    await grade('Good')
    const sync = fake.hold(FINISH)
    await press('← Finish')
    expect(bar()).toMatchObject({ at: 1, way: null })
    expect(button('← Finish')!.disabled).toBe(true)
    sync.release()
    await quiet()
    expect(bar()).toMatchObject({ at: 2, name: second, way: 'Skip' })
  })

  it.each([
    ['the last answer', allButOne, () => grade('Good')],
    ['← Finish', () => grade('Good'), () => press('← Finish')],
  ])('stay done when you end the session during the sync after %s, which then changes nothing', async (_, before, last) => {
    await openApp(fake)
    const [, second, ...rest] = plan()
    await press('Start today')
    await before()
    const sync = fake.hold(FINISH)
    await last()
    expect(sync.waiting).toBe(1)
    await press('End session')
    expect(plan()).toEqual([second, ...rest])
    await press('Continue today')
    sync.release()
    await quiet()
    expect(bar()).toMatchObject({ at: 1, name: second, way: 'Skip' })
    await press('End session')
    expect(plan()).toEqual([second, ...rest])
  })

  it.each([
    ['the last one asked for', allButOne],
    ['the last one there is', async () => void fake.due.splice(1)],
  ])("don't end what you opened after them when an answer arrives late, %s", async (_, before) => {
    await openApp(fake)
    await press('Start today')
    await before()
    const answer = fake.hold('/api/review/answer')
    await grade('Good')
    await press('End session')
    const left = plan()
    await press('Start today')
    answer.release()
    await quiet()
    expect(bar()).toMatchObject({ at: 1, name: left[0], way: 'Skip' })
    expect(fake.done).toEqual([])
    await press('End session')
    expect(plan()).toEqual(left)
  })

  it('are closed when skipped after some answers, but not done', async () => {
    await openApp(fake)
    const all = plan()
    await press('Start today')
    await grade('Good')
    expect(fake.count(FINISH)).toBe(0)
    await press('Skip')
    expect(fake.count(FINISH)).toBe(1)
    expect(bar()).toMatchObject({ at: 2, name: all[1] })
    await press('End session')
    expect(plan()).toEqual(all)
  })

  it("aren't done by ← Finish without an answer", async () => {
    await openApp(fake)
    const all = plan()
    await press('Start today')
    await press('← Finish')
    expect(bar()).toMatchObject({ at: 2, name: all[1] })
    await press('End session')
    expect(plan()).toEqual(all)
  })

  it.each([
    ['next to other trouble words', () => {}],
    ['when there were no trouble words', () => void (fake.failed = fake.week = fake.missed = fake.answers = [])],
  ])('bring what was failed in them into the drills, %s', async (_, before) => {
    fake.due = cards('雪', '花')
    before()
    await openApp(fake)
    expect(planned().includes('drill')).toBe(fake.failed.length > 0)
    await press('Start today')
    await grade('Again')
    await grade('Good')
    await goOn()
    expect(bar()).toMatchObject({ at: 2, step: 'drill' })
    const asked = await play()
    expect(asked).toContain('雪')
    expect(asked).not.toContain('花')
  })

  it('go on with more new cards when asked to, past the limit of the session', async () => {
    fake.fresh = cards('雪', '花', '川')
    await openApp(fake)
    await press('Start today')
    await allButOne()
    fake.due.splice(1)
    expect(button('More new cards today')).toBeUndefined()
    await grade('Good')
    expect(bar()!.way).toBe('Continue')
    const count = document.querySelector<HTMLInputElement>('.more input')!
    expect(count.value).toBe('5')
    count.value = '2'
    count.dispatchEvent(new Event('input', { bubbles: true }))
    await press('More new cards today')
    expect(fake.requests.findLast((r) => r.path === '/api/review/more')?.body).toEqual({ count: 2 })
    await grade('Good')
    await grade('Good')
    expect([fake.due.length, fake.count(FINISH), bar()!.way]).toEqual([0, 2, 'Continue'])
    expect(document.querySelector<HTMLInputElement>('.more input')!.value).toBe('2')
    await press('More new cards today')
    await grade('Good')
    expect(button('More new cards today')).toBeUndefined()
  })

  it('have the settings, whose keys leave the card alone', async () => {
    await openApp(fake)
    await press('Start today')
    await press('Show answer')
    expect(document.querySelector('.text.vertical')).toBeNull()
    const word = document.querySelector('.word')!
    await press('Settings')
    ;[...document.querySelectorAll('label')].find((l) => l.textContent!.startsWith('Vertical text'))!.click()
    await key('3')
    await key(' ')
    await key('u')
    await press('← Review')
    // The very same card, with its answer still shown.
    expect(document.querySelector('.word')).toBe(word)
    expect(document.querySelector('.text.vertical')).not.toBeNull()
    expect(button(/^Good/)).toBeDefined()
    expect(['start', 'answer', 'undo', 'finish'].map((what) => fake.count(`/api/review/${what}`))).toEqual([1, 0, 0, 0])
    await key('3')
    expect(fake.count('/api/review/answer')).toBe(1)
  })

  it("can't be undone with the u key once there were enough", async () => {
    await openApp(fake)
    await press('Start today')
    await grade('Good')
    await key('u')
    expect(fake.count('/api/review/undo')).toBe(1)
    await allButOne()
    const sync = fake.hold(FINISH)
    await grade('Good')
    await key('u')
    sync.release()
    await quiet()
    await key('u')
    expect(fake.count('/api/review/undo')).toBe(1)
    expect(bar()!.way).toBe('Continue')
  })

  it("can't be undone with the u key once they were closed, also when that failed", async () => {
    fake.broken.set(FINISH, 500)
    await openApp(fake)
    await press('Start today')
    await grade('Good')
    const sync = fake.hold(FINISH)
    await press('← Finish')
    await key('u')
    sync.release()
    await quiet()
    expect(text()).toContain('is broken')
    await key('u')
    expect(fake.count('/api/review/undo')).toBe(0)
    await press('Go on')
    expect(bar()).toMatchObject({ at: 2, way: 'Skip' })
  })
})

describe('leaving', () => {
  it('goes to the Garden from a drill', async () => {
    fake.due = []
    await openApp(fake)
    const all = plan()
    await press('Start today')
    await press('← Quit')
    expect([bar(), inGarden()]).toEqual([null, true])
    expect(plan()).toEqual(all)
  })

  it('goes to the Garden while the next words are picked, and they stay away from the next session', async () => {
    fake.due = cards('雪')
    await openApp(fake)
    const [, second, ...rest] = plan()
    await press('Start today')
    await play()
    const picking = fake.hold('/api/anki')
    await goOn()
    expect(picking.waiting).toBeGreaterThan(0)
    expect(bar()!.way).toBe(null)
    picking.pass()
    await press('End session')
    expect([bar(), inGarden()]).toEqual([null, true])
    await press('Continue today')
    const now = bar()
    expect(now).toMatchObject({ at: 1, name: second })
    picking.release()
    await quiet()
    expect(bar()).toEqual(now)
    await press('End session')
    expect(plan()).toEqual([second, ...rest])
  })

  it.each<[string, string, () => void]>([
    ['recordings are fetched', '/api/anki/audio', () => void (fake.deck = null)],
    ['sentences are written', '/api/ai/sentences', () => void (fake.recordings = false)],
  ])('goes to the Garden while %s, which come to nothing', async (_, path, only) => {
    only()
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    fake.grammar = []
    await openApp(fake)
    const all = plan()
    expect(all).toHaveLength(1)
    const reply = fake.hold(path)
    await press('Start today')
    expect(reply.waiting).toBeGreaterThan(0)
    await press('End session')
    const garden = text()
    reply.release()
    await quiet()
    expect(text()).toBe(garden)
    expect([bar(), inGarden(), plan()]).toEqual([null, true, all])
  })
})

describe('redoing failed sentences', () => {
  const FAILED = '/api/ai/failed-sentences'
  const CHECK = '/api/ai/check'
  const GENERATE = '/api/ai/sentences'
  const REDO = 'Redo failed sentences'

  async function open() {
    await openApp(fake)
    await press('Practice')
    await press(/^文 Translate sentences/)
  }

  it('uses the saved directions and grammar, and keeps old answers hidden until checked', async () => {
    fake.failedSentences = [
      {
        sentence: { ja: '泳ぎたい。', en: 'I want to swim.', wordIds: ['anki:400'] },
        words: [{ id: 'anki:400', text: '泳ぐ', reading: 'およぐ', meaning: 'to swim' }],
        direction: 'en-ja', grammar: '〜たい',
        previous: { answer: '泳ぐ。', verdict: 'wrong', feedback: 'This says you swim, not that you want to.' },
      },
      {
        sentence: { ja: '歩いている。', en: 'I am walking.', wordIds: ['anki:401'] },
        words: [{ id: 'anki:401', text: '歩く', reading: 'あるく', meaning: 'to walk' }],
        direction: 'ja-en', grammar: '〜ている',
        previous: { answer: 'I walk.', verdict: 'close', feedback: 'Use the continuous tense here.' },
      },
    ]
    await open()
    await press(REDO)
    expect(fake.requests.filter((r) => r.path === FAILED)).toEqual([
      { path: FAILED, url: `${FAILED}?count=5`, method: 'GET', body: undefined },
    ])

    const attempts = ['泳ぎたい。', 'I am walking.']
    for (const [i, { sentence, direction, previous }] of fake.failedSentences.entries()) {
      const [prompt, solution] = direction === 'en-ja' ? [sentence.en, sentence.ja] : [sentence.ja, sentence.en]
      expect(text()).toContain(prompt)
      expect(text()).not.toContain(solution)
      expect(text()).not.toContain(previous.answer)
      expect(text()).not.toContain(previous.feedback)
      expect(document.querySelector('textarea')?.value).toBe('')
      await type(attempts[i])
      const checking = fake.hold(CHECK)
      try {
        await press('Check')
        expect(checking.waiting).toBe(1)
        expect(text()).not.toContain(previous.answer)
        expect(text()).not.toContain(previous.feedback)
      } finally {
        checking.release()
      }
      await quiet()
      expect(text()).toContain(previous.answer)
      expect(text()).toContain(previous.feedback)
      await press(i + 1 === attempts.length ? 'Finish' : 'Next')
    }

    expect(fake.requests.filter((r) => r.path === CHECK)).toEqual(
      fake.failedSentences.map(({ sentence, words, direction, grammar }, i) => ({
        path: CHECK, url: CHECK, method: 'POST', body: { sentence, words, direction, grammar, answer: attempts[i] },
      })),
    )
    fake.failedSentences = []
    await press(REDO)
    expect(text()).toContain('No failed sentences to redo.')
    expect(fake.count(FAILED)).toBe(2)
    expect(fake.count(GENERATE)).toBe(0)
  })

  it('says there is nothing to redo without generating new sentences', async () => {
    await open()
    await press(REDO)
    expect(text()).toContain('No failed sentences to redo.')
    expect(button('Start 5 sentences')?.disabled).toBe(false)
    expect(fake.count(GENERATE)).toBe(0)
    expect(fake.count(CHECK)).toBe(0)
  })
})

describe('sentences without an AI', () => {
  const SAVE = '/api/sentences/answer'
  const saved = () => fake.requests.filter((r) => r.path === SAVE).map((r) => (r.body as { verdict: string }).verdict)
  const answerShown = () => text().includes('AI checking unavailable')

  beforeEach(() => void (fake.ai = null))

  async function open() {
    await openApp(fake)
    await press('Practice')
    await press(/^文 Translate sentences/)
  }

  it('lets you mark what is not a known answer, and never asks the AI', async () => {
    await open()
    expect(document.body.textContent).not.toContain('Grammar')
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    expect(answerShown()).toBe(true)
    expect(saved()).toEqual([])
    await press('I was right')
    expect(text()).toContain('2 / 5')
    expect(answerShown()).toBe(false)
    await type('Nonsense')
    await press('Check')
    await press('I was wrong')
    expect(saved()).toEqual(['correct', 'wrong'])
    expect(fake.requests.filter((r) => r.path.startsWith('/api/ai/'))).toEqual([])
  })

  it('says which words you have not studied, but not what they mean until asked', async () => {
    await open()
    await press('Start 5 sentences')
    const [notice] = document.querySelectorAll('details.fresh')
    expect(notice.querySelector('summary')!.textContent).toMatch(/^\d words? you haven't studied$/)
    expect(notice.hasAttribute('open')).toBe(false)
    await type('Something else')
    await press('Check')
    expect(document.querySelector('details.fresh')).toBeNull()
  })

  it('finds a known answer right by itself', async () => {
    fake.failedSentences = [{ sentence: { ja: '駅[えき]です。', en: "It's the station.", wordIds: [] }, words: [], direction: 'ja-en', previous: { answer: 'x', verdict: 'wrong', feedback: '' } }]
    await open()
    await press('Redo failed sentences')
    await type('it is a station')
    await press('Check')
    expect(saved()).toEqual(['correct'])
    expect(text()).toContain('Correct')
    expect(button('I was right')).toBeUndefined()
    await press('Finish')
    expect(text()).toContain('1 of 1 correct')
  })

  it('keeps the answer to try again when it cannot be saved', async () => {
    fake.broken.set(SAVE, 500)
    await open()
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    await press('I was right')
    expect(text()).toContain('is broken')
    fake.broken.delete(SAVE)
    await press('I was right')
    expect(text()).toContain('2 / 5')
  })
})

describe('premade sentences with an AI', () => {
  const asked = (path: string) => fake.count(path)
  async function open(sentences: object) {
    localStorage.setItem('kana-quiz:settings:v1', JSON.stringify({ sentences }))
    await openApp(fake)
    await press('Practice')
    await press(/^文 Translate sentences/)
  }

  it('are not written, and only checked by the AI when you ask', async () => {
    await open({ source: 'premade' })
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    expect(text()).toContain('Were you right?')
    expect(text()).not.toContain('AI checking unavailable')
    expect([asked('/api/ai/sentences'), asked('/api/ai/check')]).toEqual([0, 0])
    await press('Check with AI')
    expect([asked('/api/ai/check'), asked('/api/sentences/answer')]).toEqual([1, 0])
    expect(text()).toContain('Correct')
    await press('Next')
    expect(text()).toContain('2 / 5')
  })

  it('have a choice of how many new words they may have', async () => {
    await open({ source: 'premade' })
    expect(text()).toContain('New words per sentence')
  })

  it('leave that choice out when the AI writes them', async () => {
    await open({ source: 'ai' })
    expect(text()).not.toContain('New words per sentence')
  })

  it('still lets you mark an answer yourself when the AI fails', async () => {
    fake.broken.set('/api/ai/check', 500)
    await open({ source: 'premade' })
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    await press('Check with AI')
    expect(text()).toContain('is broken')
    await press('I was right')
    expect(text()).toContain('2 / 5')
  })

  it('count against the words the AI says were missed, and only those', async () => {
    fake.verdict = { verdict: 'wrong', missedIds: ['anki:1'] }
    fake.failed = fake.week = cards('犬')
    await open({ source: 'ai' })
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    expect(text()).toContain('Not quite')
    const given = () => fake.requests.filter((q) => q.path === '/api/sync').flatMap((q) => (q.body as SyncRequest).events).map((e) => [e.itemId, e.correct])
    // Until you go on, you may say that you were right.
    expect(given()).toEqual([])
    fake.verdict = { verdict: 'correct', missedIds: [] }
    await press('Next')
    expect(given()).toEqual([['anki:1#meaning', false]])
    await type('Something else')
    await press('Check')
    await press('Next')
    expect(given()).toEqual([['anki:1#meaning', false], ['anki:1#meaning', true]])
  })

  it("don't count for the words when you say you were wrong", async () => {
    await open({ source: 'premade' })
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    await press('I was wrong')
    expect(fake.requests.findLast((q) => q.path === '/api/sentences/answer')?.body).toMatchObject({ verdict: 'wrong' })
    expect(fake.requests.filter((q) => q.path === '/api/sync').flatMap((q) => (q.body as SyncRequest).events)).toEqual([])
  })

  it('are always checked by the AI with the box in Settings ticked', async () => {
    await open({ source: 'premade', alwaysAi: true })
    await press('Start 5 sentences')
    await type('Something else')
    await press('Check')
    expect([asked('/api/ai/sentences'), asked('/api/ai/check'), asked('/api/sentences/answer')]).toEqual([0, 1, 0])
    expect(button('I was right')).toBeUndefined()
  })
})

describe('a translation into Japanese that is almost right', () => {
  const RIGHT = '/api/sentences/right'
  const checks = () => fake.requests.filter((q) => q.path === '/api/ai/check').map((q) => q.body as CheckRequest)
  const events = () => fake.requests.filter((q) => q.path === '/api/sync').flatMap((q) => (q.body as SyncRequest).events).map((e) => [e.itemId, e.correct])
  const answerShown = () => text().includes('これです。')

  /** Gets the first one almost right. */
  async function almost() {
    fake.verdict = { verdict: 'close', missedIds: ['anki:1'], missedGrammar: ['o', 'passive'], hint: 'Check the particle after 駅.', id: 7 }
    fake.failed = fake.week = cards('犬')
    localStorage.setItem('kana-quiz:settings:v1', JSON.stringify({ sentences: { source: 'ai', direction: 'en-ja' } }))
    await openApp(fake)
    await press('Practice')
    await press(/^文 Translate sentences/)
    await press('Start 5 sentences')
    await type('駅に待ちます')
    await press('Check')
  }

  it('gets a hint and a second try before the answer, and counts as it was at first', async () => {
    await almost()
    expect(text()).toContain('Check the particle after 駅.')
    expect(answerShown()).toBe(false)
    expect(button('Check again')!.disabled).toBe(true)
    await type('駅を待ちます')
    fake.verdict = { verdict: 'correct', missedIds: [] }
    await press('Check again')
    expect(checks().map((c) => [c.answer, c.first])).toEqual([['駅に待ちます', undefined], ['駅を待ちます', '駅に待ちます']])
    expect(text()).toContain('Right now')
    expect(text()).toContain('First try: 駅に待ちます')
    expect(answerShown()).toBe(true)
    // The passive was never met, so it waits for its turn.
    expect(text()).toContain('Comes back in practice: を')
    expect(button('I was right')).toBeUndefined()
    await press('Next')
    expect(events()).toEqual([['grammar:o#production', false], ['anki:1#production', false]])
    expect([text().includes('2 / 5'), document.querySelector('textarea')!.value, answerShown()]).toEqual([true, '', false])
  })

  it('shows the answer when the second try is wrong too, or when you ask for it', async () => {
    await almost()
    await type('駅で待ちます')
    fake.verdict = { verdict: 'wrong', missedIds: [] }
    await press('Check again')
    expect([answerShown(), text().includes('Not quite'), text().includes('Almost'), !!button('Check again')]).toEqual([true, true, false, false])
    // That would be about the first answer, which isn't the one on the page.
    expect(button('I was right')).toBeUndefined()
    await press('Next')
    expect(events()).toContainEqual(['grammar:o#production', false])
    fake.verdict = { verdict: 'close', missedIds: [], hint: 'Look at the end.', id: 8 }
    await type('駅に待ちます')
    await press('Check')
    await press('Show answer')
    expect([answerShown(), checks().length]).toEqual([true, 3])
  })

  it('counts as right, for the words and the grammar, when you say so', async () => {
    await almost()
    await press('I was right')
    expect(fake.requests.findLast((q) => q.path === RIGHT)?.body).toEqual({ id: 7 })
    expect([answerShown(), text().includes('Correct'), text().includes('Comes back')]).toEqual([true, true, false])
    await press('Next')
    expect(events()).toEqual([['anki:1#production', true]])
  })

  it('stays as it was when that cannot be saved', async () => {
    fake.broken.set(RIGHT, 500)
    await almost()
    await press('I was right')
    expect(text()).toContain('is broken')
    expect(text()).toContain('Check the particle after 駅.')
    await press('Show answer')
    expect(button('I was right')).toBeDefined()
    await press('Next')
    expect(events()).toContainEqual(['anki:1#production', false])
  })

  it.each([[200, true], [500, false]])('counts once when you leave before the reply to that (%i)', async (status, right) => {
    if (status !== 200) fake.broken.set(RIGHT, status)
    await almost()
    const reply = fake.hold(RIGHT)
    await press('I was right')
    await press('Quit')
    expect(events()).toEqual([])
    reply.release()
    await quiet()
    expect(events().filter(([id]) => id === 'anki:1#production')).toEqual([['anki:1#production', right]])
  })

  it("doesn't put a late reply over a newer answer", async () => {
    let at = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => (at += 10))
    await almost()
    const reply = fake.hold(RIGHT)
    await press('I was right')
    await press('Quit')
    await press('Start 5 sentences')
    await type('駅に待つ')
    await press('Check')
    await press('Quit')
    reply.release()
    await quiet()
    expect(events().filter(([id]) => id === 'anki:1#production')).toEqual([['anki:1#production', false], ['anki:1#production', true]])
    const { history } = await import('./lib/history.svelte')
    expect(history['anki:1#production']).toMatchObject({ box: 0, seen: 2 })
  })

  it("doesn't count grammar that was first met while the AI was busy", async () => {
    await almost()
    await press('Show answer')
    await press('Next')
    await type('駅に待つ')
    const reply = fake.hold('/api/ai/check')
    await press('Check')
    await press('Quit')
    const { markKnown } = await import('./story/known')
    markKnown('passive')
    reply.release()
    await quiet()
    expect(events().map(([id]) => id)).not.toContain('grammar:passive#production')
    expect(events()).toHaveLength(4)
  })

  it('counts once when the page is hidden in between', async () => {
    await almost()
    window.dispatchEvent(new Event('pagehide'))
    await quiet()
    await press('Show answer')
    await press('Next')
    expect(events()).toHaveLength(2)
  })
})

describe('listening with a voice', () => {
  const SPEAK = '/api/voice/speak'
  beforeEach(() => void (fake.voice = true))
  async function open(listen: object = {}) {
    localStorage.setItem('kana-quiz:settings:v1', JSON.stringify({ listen }))
    await openApp(fake)
    await press('Practice')
    await press(/^耳 Listening/)
  }
  /** The sentence being asked: the first one asked for that wasn't for later. */
  const said = () => (fake.requests.find((q) => q.path === SPEAK && !(q.body as { ahead?: boolean }).ahead)!.body as { parts: { text: string }[] }).parts.map((p) => p.text).join('')
  const heard = () => fake.requests.filter((q) => q.path === '/api/sync').flatMap((q) => (q.body as SyncRequest).events)
  const known = async () => (await import('./sentences/premade')).loadPremade().then((all) => all.find((p) => p.ja.replace(/\[[^\]]*\]/g, '') === said())!)

  it('has premade sentences read, also for settings from before there was a choice', async () => {
    await open({ window: 'rated:7', what: 'word', answer: 'meaning', count: 10 })
    expect(text()).toContain('New words per sentence')
    await press('Start 10 sentences')
    await until(() => !!button(/Play again$/), 'the first sentence')
    expect(fake.count('/api/anki/audio')).toBe(0)
    expect(text()).not.toContain(said())
    await type((await known()).en)
    await press('Check')
    expect(text()).toContain('Correct')
    expect(text()).toContain((await known()).en)
    expect(fake.count('/api/ai/check')).toBe(0)
    await press('Next')
    expect(text()).toContain('2 / 10')
    await press('Quit')
    expect(heard().length).toBeGreaterThan(0)
    expect(heard().every((e) => e.itemId.endsWith('#listening') && e.correct && e.mode === 'listen')).toBe(true)
  })

  it('counts against the words that were missed, and against none when nobody knows which', async () => {
    await open()
    await press('Start 10 sentences')
    await until(() => !!button(/Play again$/), 'the first sentence')
    await press("I don't know")
    await press('Next')
    fake.verdict = { verdict: 'wrong', missedIds: [] }
    await type('Something else')
    await press('Check')
    expect(fake.count('/api/ai/check')).toBe(1)
    await press('Next')
    await press('Quit')
    expect(heard()).toEqual([])
  })

  it('still plays the recordings on the cards', async () => {
    await open({ source: 'anki' })
    await press('Start 10 recordings')
    await until(() => !!button(/Play again$/), 'the first recording')
    expect([fake.count('/api/anki/audio') > 0, fake.count(SPEAK)]).toEqual([true, 0])
  })

  it('says so when VOICEVOX is away, and goes on when it is back', async () => {
    await open()
    fake.broken.set(SPEAK, 502)
    await press('Start 10 sentences')
    await until(() => text().includes('is broken'), 'the error')
    fake.broken.delete(SPEAK)
    await press('Start 10 sentences')
    await until(() => !!button(/Play again$/), 'the first sentence')
  })

  it('is part of the session when the cards have no recordings', async () => {
    fake.recordings = false
    await openApp(fake)
    expect(planned()).toContain('listen')
  })
})

describe('the Back button', () => {
  const tab = () => document.querySelector('nav[aria-label=Main] [aria-current=true]')?.textContent ?? null
  const depth = () => (history.state as { depth?: number } | null)?.depth ?? 0
  const back = async () => {
    history.back()
    await quiet()
  }
  const forward = async () => {
    history.forward()
    await quiet()
  }

  it('goes through the tabs you were at, and Forward again', async () => {
    await openApp(fake)
    await press('Practice')
    await press(/^て Verb forms/)
    await press('Garden')
    expect([tab(), depth()]).toEqual(['Garden', 3])
    await back()
    expect([tab(), button(/^て Verb forms/)?.getAttribute('aria-current')]).toEqual(['Practice', 'true'])
    await back()
    expect(button(/^ア Kana/)?.getAttribute('aria-current')).toBe('true')
    await back()
    expect([tab(), depth()]).toEqual(['Garden', 0])
    await forward()
    await forward()
    expect([tab(), button(/^て Verb forms/)?.getAttribute('aria-current'), depth()]).toEqual(['Practice', 'true', 2])
  })

  it('goes back several at once', async () => {
    await openApp(fake)
    await press('Practice')
    await press(/^て Verb forms/)
    await press('Garden')
    history.go(-3)
    await quiet()
    expect([tab(), depth()]).toEqual(['Garden', 0])
  })

  it('leaves a round, and only that', async () => {
    await openApp(fake)
    await press('Practice')
    await press(/^て Verb forms/)
    await press('Start 20 questions')
    expect([tab(), depth()]).toEqual([null, 3])
    await back()
    expect([tab(), depth(), !!button('Start 20 questions')]).toEqual(['Practice', 2, true])
  })

  it('has nothing left over from what was closed on the page', async () => {
    await openApp(fake)
    await press('Practice')
    await press(/^て Verb forms/)
    await press('Start 20 questions')
    await press('Quit')
    expect(depth()).toBe(2)
    await press('Jisho')
    await press('Close')
    expect(depth()).toBe(2)
    await back()
    await back()
    expect([tab(), depth()]).toEqual(['Garden', 0])
  })

  it('ends a session as a whole', async () => {
    await openApp(fake)
    await press('Start today')
    await play()
    expect(depth()).toBe(1)
    await press(bar()!.way!)
    expect(depth()).toBe(1)
    await back()
    expect([bar(), tab(), depth()]).toEqual([null, 'Garden', 0])
  })

  it('finishes a review like its own button', async () => {
    await openApp(fake)
    await press('Review: Reviews')
    await grade('Good')
    const answer = fake.hold('/api/review/finish')
    await back()
    expect([tab(), depth()]).toEqual([null, 1])
    answer.release()
    await quiet()
    expect([tab(), depth(), fake.count('/api/review/finish')]).toEqual(['Garden', 0, 1])
  })

  it('waits for an answer that is still being saved', async () => {
    await openApp(fake)
    await press('Review: Reviews')
    await press('Show answer')
    const answer = fake.hold('/api/review/answer')
    await press(/^Good/)
    await back()
    expect(tab()).toBe(null)
    answer.release()
    await quiet()
    expect([tab(), depth(), fake.count('/api/review/finish')]).toEqual(['Garden', 0, 1])
  })

  it('closes the dictionary before what is behind it', async () => {
    await openApp(fake)
    await press('Practice')
    await press('Jisho')
    await back()
    expect([!!document.querySelector('aside[aria-label=Jisho]'), tab()]).toEqual([false, 'Practice'])
  })
})

describe('the settings', () => {
  const heading = () => document.querySelector('.page section > div:not([hidden]) > h2')?.textContent
  const hidden = () => [...document.querySelectorAll('main')].map((m) => !!m.closest('[hidden]'))

  it('are left with Escape, and bring back what was open', async () => {
    await openApp(fake)
    await press('Practice')
    await press('Settings')
    expect([heading(), hidden(), document.activeElement?.textContent]).toEqual(['Appearance', [true], 'Settings'])
    await key('Escape')
    expect([heading(), hidden()]).toEqual([undefined, [false]])
    expect(button('Practice')?.getAttribute('aria-current')).toBe('true')
  })

  it('are left with the Back button of the browser', async () => {
    await openApp(fake)
    await press('Settings')
    history.back()
    await quiet()
    expect(hidden()).toEqual([false])
    history.forward()
    await quiet()
    expect([hidden(), heading()]).toEqual([[true], 'Appearance'])
  })

  it('open at the cards from the garden when there are none', async () => {
    fake.deck = null
    await openApp(fake)
    await press(/^Add cards/)
    expect(heading()).toBe('Cards')
  })

  it('leave the cards alone during a review', async () => {
    await openApp(fake)
    await press('Start today')
    await press('Settings')
    await press('Cards')
    expect(text()).toContain('Finish your review before changing cards.')
    expect(fake.count('/api/cards')).toBe(0)
  })

  it('keep a failed change of the instructions', async () => {
    fake.broken.set('/api/ai/instructions', 500)
    await openApp(fake)
    await press('Settings')
    await press('AI')
    const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Instructions for Story"]')!
    field.value = 'More cats.'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('blur'))
    await quiet()
    expect(text()).toContain('Not saved')
    await press('General')
    // Leaving tries once more, and shows what couldn't be saved instead of losing it.
    await key('Escape')
    expect([heading(), field.isConnected, field.value]).toEqual(['AI', true, 'More cats.'])
    expect(button('Leave without saving')).toBeDefined()
    fake.broken.clear()
    await press('Try again')
    expect(fake.requests.at(-1)).toMatchObject({ path: '/api/ai/instructions', body: { story: 'More cats.' } })
    expect(text()).toContain('Saved')
    await key('Escape')
    expect(hidden()).toEqual([false])
  })

  it('wait for a change of the cards, and then load the app anew', async () => {
    const reload = vi.spyOn(location, 'reload').mockReturnValue()
    await openApp(fake)
    await press('Settings')
    await press('Cards')
    const saving = fake.hold('/api/cards/deck')
    const deck = document.querySelector('select')!
    deck.value = 'Grammar'
    deck.dispatchEvent(new Event('change', { bubbles: true }))
    await quiet()
    await key('Escape')
    expect([hidden(), button('Saving…')?.disabled, reload.mock.calls.length]).toEqual([[true], true, 0])
    saving.release()
    await quiet()
    // Never back in the app with the old cards.
    expect([hidden(), reload.mock.calls.length]).toEqual([[true], 1])
  })

  it('are not left while cards are being added, whatever else failed', async () => {
    fake.broken.set('/api/ai/instructions', 500)
    await openApp(fake)
    await press('Settings')
    await press('AI')
    const field = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Instructions for Story"]')!
    field.value = 'More cats.'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await key('Escape')
    expect(button('Leave without saving')).toBeDefined()
    // Only next to what it is about.
    await press('General')
    expect(button('Leave without saving')).toBeUndefined()
    await press('AI')
    const { settingsPage } = await import('./settings/page.svelte')
    settingsPage.importing = true
    await key('Escape')
    expect([hidden(), !!button('Adding cards…')]).toEqual([[true], true])
    settingsPage.importing = false
    await key('Escape')
    const tried = fake.count('/api/ai/instructions')
    await press('Leave without saving')
    expect([hidden(), fake.count('/api/ai/instructions')]).toEqual([[false], tried])
  })

  it('add a deck from a link, which goes on without them', async () => {
    const reload = vi.spyOn(location, 'reload').mockReturnValue()
    const second = async () => {
      vi.advanceTimersByTime(1000)
      await quiet()
    }
    await openApp(fake)
    await press('Settings')
    await press('Cards')
    const field = () => document.querySelector<HTMLInputElement>('input[type=url]')!
    const add = async () => {
      field().value = 'https://example.com/kaishi.apkg'
      field().dispatchEvent(new Event('input', { bubbles: true }))
      await quiet()
      await press('Add from link')
    }
    await add()
    expect(fake.requests.at(-1)).toMatchObject({ path: '/api/cards/download', body: { link: 'https://example.com/kaishi.apkg', schedule: true } })
    expect(field().disabled).toBe(true)
    Object.assign(fake.download!, { name: 'kaishi.apkg', got: 50, total: 200 })
    await second()
    expect(text()).toContain('kaishi.apkg: Downloading, 25%')
    // Without a connection it waits for one.
    fake.broken.set('/api/cards/download', 502)
    await second()
    expect(text()).toContain('Downloading, 25%')
    fake.broken.clear()
    // Leaving is fine, and coming back shows how far it is.
    await key('Escape')
    expect([hidden(), reload.mock.calls.length]).toEqual([[false], 0])
    fake.download!.got = 100
    await press('Settings')
    await press('Cards')
    expect(text()).toContain('Downloading, 50%')
    Object.assign(fake.download!, { ended: Date.now(), error: 'example.com answered 404.' })
    await second()
    expect(text()).toContain('kaishi.apkg: example.com answered 404.')
    await add()
    Object.assign(fake.download!, { ended: Date.now(), done: { found: 3, added: 3, updated: 0 } })
    await second()
    expect(text()).toContain('3 notes added')
    // The app has to look the words up again.
    await key('Escape')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('follow a download whose start was not confirmed', async () => {
    await openApp(fake)
    await press('Settings')
    await press('Cards')
    fake.download = { name: 'kaishi.apkg', got: 1, total: 2, adding: false, ended: 0, error: '', done: null }
    const start = fake.replies['POST /api/cards/download']
    fake.replies['POST /api/cards/download'] = () => {
      throw new Error('lost')
    }
    const field = document.querySelector<HTMLInputElement>('input[type=url]')!
    field.value = 'https://example.com/kaishi.apkg'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await quiet()
    await press('Add from link')
    expect(text()).toContain('Downloading, 50%')
    expect(document.querySelector('.page [role=alert]')).toBeNull()
    fake.replies['POST /api/cards/download'] = start
  })

  it('show what is stored again when changing the cards fails', async () => {
    fake.broken.set('/api/cards/new', 500)
    await openApp(fake)
    await press('Settings')
    await press('Cards')
    const count = () => document.querySelector<HTMLInputElement>('input[type=number]')!
    count().value = '50'
    count().dispatchEvent(new Event('change', { bubbles: true }))
    await quiet()
    expect(text()).toContain('/api/cards/new is broken')
    expect(count().value).toBe('10')
    await press('← Garden')
    expect(hidden()).toEqual([false])
  })

  it('let the owner log members out', async () => {
    fake.login = { user: 'Me', account: 'owner', tier: 'owner' }
    fake.members = [{ id: 'a', name: 'Friend', created: 1, logins: 2 }, { id: 'b', name: 'Family', created: 2, logins: 1 }]
    await openApp(fake)
    await press('Settings')
    await press('Account')
    expect(text()).toContain('2 logins')
    fake.broken.set('/api/members/logout', 500)
    await press('Log out Friend')
    expect(text()).toContain('/api/members/logout is broken')
    fake.broken.clear()
    await press('Log out Friend')
    expect(fake.requests.at(-1)).toMatchObject({ path: '/api/members/logout', body: { id: 'a' } })
    expect([text().includes('Not logged in'), text().includes('is broken'), button('Log out Friend')!.disabled, button('Log out Family')!.disabled]).toEqual([true, false, true, false])
  })

  it('show members nothing of each other', async () => {
    fake.login = { user: 'Friend', account: 'a', tier: 'member' }
    await openApp(fake)
    await press('Settings')
    await press('Account')
    expect(button('Log out everywhere')).toBeDefined()
    expect([text().includes('Members'), fake.count('/api/members')]).toEqual([false, 0])
  })

  it('give way to the login', async () => {
    await openApp(fake)
    await press('Settings')
    const { server } = await import('./lib/server.svelte')
    server.loginNeeded = true
    await quiet()
    expect(heading()).toBeUndefined()
    expect(text()).toContain('Log in')
  })
})

describe('building sentences', () => {
  const marked = () => [...document.querySelectorAll<HTMLElement>('[data-mark]')]
  async function open() {
    await openApp(fake)
    await press('Practice')
    await press(/^を Build sentences/)
    await press('Start 10 sentences')
  }

  it('says which particles are wrong, and lets you put others there until it is right', async () => {
    await open()
    expect(text()).toContain('New')
    expect(button('Check')!.disabled).toBe(true)
    await lay()
    await press('Check')
    expect(marked().length).toBeGreaterThan(0)
    // Every particle in turn, tapping the word first. The new one takes the old one's place.
    for (const p of ['を', 'に', 'で', '', 'が']) {
      for (const word of marked().map((b) => b.getAttribute('aria-label')!)) {
        await press(word)
        if (p) await press(p)
        else await key('ArrowRight').then(() => key('Backspace'))
      }
      if (button('Check')) await press('Check')
      if (!button('Check')) break
    }
    expect(text()).toContain('Right now')
    // Without a server's voice, there is nothing to wait for.
    await press('Next')
    expect(text()).toContain('2 / 10')
  })

  it('keeps the first try of each, by what the particle does', async () => {
    await open()
    for (let i = 1; i <= 10; i++) {
      expect(text()).toContain(`${i} / 10`)
      await lay()
      await press('Check')
      if (button('Show answer')) await press('Show answer')
      await press(i < 10 ? 'Next' : 'Finish')
    }
    expect(text()).toMatch(/\d+ of 10 right the first time/)
    await quiet()
    const built = fake.answers.filter((e) => e.mode === 'build')
    expect(built.every((e) => /^grammar:[a-z-]+#production$/.test(e.itemId))).toBe(true)
    expect(built.filter((e) => e.itemId.startsWith('grammar:wa#')).every((e) => e.correct)).toBe(true)
    expect(built.filter((e) => !e.correct).length).toBeGreaterThan(0)
    expect(built.find((e) => !e.correct)!.wrong[0]).toMatch(/は.+(ます|した|せん|です)か?$/)
  })
})

describe('verb forms', () => {
  it('marks what you type, explains a miss, and keeps both under the form', async () => {
    await openApp(fake)
    await press('Practice')
    await press(/^て Verb forms/)
    await press('Start 20 questions')
    const seen: string[] = []
    for (let i = 1; i <= 20; i++) {
      expect(text()).toContain(`${i} / 20`)
      const { verb, form } = formAsked()
      seen.push(form.id)
      const typed = i === 1 ? 'x' : conjugate(verb, form.make).reading
      await type(typed)
      await press('Check')
      expect(text()).toContain(i === 1 ? 'Not quite' : 'Right')
      if (i < 20) await press('Next')
      else await key('Enter')
    }
    // The Enter that finishes the round leaves you at the summary.
    expect(text()).toContain('19 of 20 right')
    await quiet()
    const answers = fake.answers.filter((e) => e.mode === 'conjugate')
    expect(answers.map((e) => e.itemId)).toEqual(seen.map((id) => `grammar:${id}#production`))
    expect(answers.map((e) => e.correct)).toEqual(seen.map((_, i) => i > 0))
    await key('Enter')
    expect(text()).toContain('1 / 20')
  })

  it('says what went wrong, and does not count a wrong kanji', async () => {
    fake.grammar = ['nai']
    await openApp(fake)
    await press('Practice forms')
    const { verb, form } = formAsked()
    const { text: right } = conjugate(verb, form.make)
    const kanji = /^\p{Script=Han}+/u.exec(verb.dict)?.[0]
    if (kanji) {
      await type(`${kanji === '課' ? '貸' : '課'}${right.slice(kanji.length)}`)
      await press('Check')
      expect(text()).toContain(`${verb.dict} isn't written with`)
      expect(button('Next')).toBeUndefined()
    }
    await type(verb.dict)
    await press('Check')
    expect(text()).toContain("as it's in the dictionary")
    await press('Quit')
    await quiet()
    expect(fake.answers.filter((e) => e.mode === 'conjugate').map((e) => e.wrong)).toEqual([[`${verb.dict}: ${verb.dict}`]])
  })

  it('asks about what is due when it is part of the session', async () => {
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    fake.grammar = ['masu', 'masen', 'mashita', 'nai', 'te']
    await openApp(fake)
    expect(planned()).toEqual(['forms', 'listen', 'sentences'])
    await press('Start today')
    expect(text()).toContain('1 / 5')
    const asked = await play()
    expect(asked).toHaveLength(5)
    expect(new Set(asked).size).toBe(3)
    expect(fake.done).toEqual(['forms'])
  })

  it.each([0, 0.5, 0.99])('asks the only one that is due, whatever the dice say (%d)', async (dice) => {
    fake.grammar = ['nai']
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    await openApp(fake)
    vi.spyOn(Math, 'random').mockReturnValue(dice)
    await press('Start today')
    expect((await play())[0]).toBe('nai')
  })

  it('stays the same step of the session after Quit', async () => {
    fake.grammar = ['nai']
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    await openApp(fake)
    await press('Start today')
    await press('Quit')
    expect(document.querySelectorAll('select')).toHaveLength(0)
    await press('Start 5 questions')
    expect(text()).toContain('1 / 5')
    expect(formAsked().form.id).toBe('nai')
  })

  it('is still about the same after Quit when that is right by now', async () => {
    fake.grammar = ['nai']
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    // As on the server: a right answer moves it on, and nothing is due any more.
    fake.replies['POST /api/sync'] = () => ({ rows: {}, cursor: '1' })
    const at = Date.now()
    localStorage.setItem('japanese:history:v1', JSON.stringify({ 'grammar:nai#production': { last: 1, seen: 1, box: 0, misses: 1, due: 1 } }))
    localStorage.setItem('kana-quiz:settings:v1', JSON.stringify({ forms: { focus: 'voice', count: 10 } }))
    await openApp(fake)
    await press('Start today')
    const { verb, form } = formAsked()
    expect(form.id).toBe('nai')
    await type(conjugate(verb, form.make).reading)
    await press('Check')
    await press('Quit')
    const { history } = await import('./lib/history.svelte')
    expect(history['grammar:nai#production'].due).toBeGreaterThan(at)
    await press('Start 5 questions')
    expect(formAsked().form.id).toBe('nai')
  })

  it('shows up in the Garden once it is due, also when that stayed open', async () => {
    fake.grammar = []
    const at = Date.now()
    localStorage.setItem('japanese:history:v1', JSON.stringify({ 'grammar:nai#production': { last: at, seen: 1, box: 1, misses: 0, due: at + 1000 } }))
    await openApp(fake)
    expect(planned()).not.toContain('forms')
    vi.spyOn(Date, 'now').mockReturnValue(at + 2000)
    document.dispatchEvent(new Event('visibilitychange'))
    await quiet()
    expect(planned()).toContain('forms')
  })

  it('has sentences for は when nothing else is due', async () => {
    fake.grammar = ['wa']
    fake.due = fake.failed = fake.week = fake.missed = fake.answers = []
    await openApp(fake)
    expect(planned()).toContain('builder')
    await press('Start today')
    await play()
    await quiet()
    expect(fake.answers.map((e) => e.itemId)).toContain('grammar:wa#production')
  })
})

/** In Word meanings: what is on screen, and which of the buttons is right. */
function asked() {
  const plain = (ja: string) => ja.replace(/<\/?b>|\[[^\]]*\]/g, '')
  const copy = document.querySelector('.sentence')!.cloneNode(true) as HTMLElement
  for (const rt of copy.querySelectorAll('rt')) rt.remove()
  const shown = copy.textContent!.replace(/\s/g, '')
  for (const w of senses.words) for (const s of w.senses) for (const x of s.sentences) if (plain(x.ja) === shown) return { word: w, sense: s, sentence: x }
  throw new Error(`Not in the list: ${shown}`)
}

describe('word meanings', () => {
  it('says why, brings a missed meaning back, and keeps each meaning by itself', async () => {
    await openApp(fake)
    await press('Practice')
    await press(/^もう Word meanings/)
    await until(() => !!button('Start 10 sentences'), 'the sentences')
    await press('Start 10 sentences')
    const seen: { id: string; correct: boolean }[] = []
    let wrong = ''
    for (let i = 1; i <= 10; i++) {
      expect(text()).toContain(`${i} / 10`)
      const { word, sense, sentence } = asked()
      expect(text()).not.toContain(sentence.en)
      const at = word.senses.indexOf(sense)
      const picked = i === 1 ? (at + 1) % word.senses.length : at
      if (i === 1) wrong = word.senses[picked].en
      seen.push({ id: `sense:${word.word}|${word.reading}:${sense.id}#meaning`, correct: i > 1 })
      await key(String(picked + 1))
      expect(text()).toContain(i === 1 ? 'Not quite' : 'Right')
      expect(text()).toContain(sentence.en)
      expect(text()).toContain(sense.why)
      // Only the first answer counts.
      await key(String(at + 1))
      await press(i < 10 ? 'Next' : 'Finish')
    }
    expect(text()).toContain('9 of 10 right')
    expect(text()).toContain(`You picked “${wrong}”`)
    expect(seen.slice(2).map((s) => s.id)).toContain(seen[0].id)
    await quiet()
    const answers = fake.answers.filter((e) => e.mode === 'sense')
    expect(answers.map((e) => ({ id: e.itemId, correct: e.correct }))).toEqual(seen)
    expect(answers[0].wrong).toEqual([wrong])
  })
})

describe('practice of long vowels and っ', () => {
  const PRACTICE = 'Practice long vowels and っ'
  const [school] = cards('学校')
  /** How many words the drill on the page has. */
  const size = () => Number(/\d+ \/ (\d+)/.exec(text())?.[1])

  /** Results with a slip in them. */
  async function slip() {
    await openApp(fake)
    await press('Practice readings: Reading mistakes')
    await quiz({ miss: '学校', as: 'gakou' })
  }
  /** The page of a word with a slip. */
  async function openWord() {
    fake.answers = [wrongAnswer('学校', 'gakou', 'reading')]
    fake.garden = [{ id: `anki:${school.id}`, prompt: '学校', reading: 'がっこう', meaning: 'school', stage: 1, thirsty: [] }]
    await openApp(fake)
    await press(/words and badges/)
    await press(/学校/)
    await until(() => !!button(PRACTICE), 'the slip')
  }

  it.each([
    ['the results', slip],
    ['the page of a word', openWord],
  ])('starts from %s', async (_, open) => {
    await open()
    const lookup = fake.hold('/api/mixups')
    await press(PRACTICE)
    expect(size()).toBeNaN()
    lookup.release()
    await quiet()
    expect(size()).toBe(10)
  })

  it.each([
    ['the same set', slip, /^Again/, () => size() === 2],
    ['the Garden', slip, 'Back', inGarden],
    ['all words', openWord, '← Back', () => text().includes('All words')],
    ['another word', openWord, /^学生/, () => document.querySelector('h1')!.textContent!.includes('学生')],
  ])("doesn't take the place of %s, opened meanwhile", async (_, open, meanwhile, there) => {
    await open()
    const lookup = fake.hold('/api/mixups')
    await press(PRACTICE)
    expect(lookup.waiting).toBe(1)
    await press(meanwhile)
    expect(there()).toBe(true)
    lookup.release()
    await quiet()
    expect(there()).toBe(true)
  })
})

describe('the practice page', () => {
  /** The menu or box with this name. */
  const field = <T extends HTMLElement>(name: string) =>
    [...document.querySelectorAll('label')].find((l) => (l.querySelector('.name, .label') ?? l).textContent!.trim() === name)!.querySelector<T>('select, input')!
  const picked = (name: string) => field<HTMLSelectElement>(name).selectedOptions[0].textContent
  async function choose(name: string, option: string) {
    const select = field<HTMLSelectElement>(name)
    const chosen = [...select.options].find((o) => o.textContent === option)!
    select.value = chosen.value
    // Svelte asks for the option that is :checked, which happy-dom only knows of boxes.
    select.querySelector = () => chosen
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await quiet()
  }
  const tick = async (name: string) => {
    field<HTMLInputElement>(name).click()
    await quiet()
  }
  const filters = () => document.querySelector('details .name + b, summary b')!.textContent
  const title = () => document.querySelector('h1')!.textContent
  async function open(row: RegExp) {
    await openApp(fake)
    await press('Practice')
    await press(row)
  }
  const VOCABULARY = /^犬 Vocabulary/

  it('keeps the exercise when the words come from somewhere else, and the filters of each apart', async () => {
    await open(VOCABULARY)
    await until(() => !!button(/^Start [\d,]+ words$/), 'the dictionary')
    await choose('Exercise', 'Type what it means')
    await choose('JLPT', 'N5')
    expect(filters()).toMatch(/^N5, /)
    await choose('Words from', 'My Anki cards')
    expect([picked('Exercise'), title()]).toEqual(['Type what it means', 'Vocabulary'])
    expect(filters()).toBe("Cards I've studied")
    await choose('Words from', 'Dictionary')
    expect(filters()).toMatch(/^N5, /)
    await press('Reset filters')
    expect(filters()).toBe('2,500 most common, picked kana only')
    expect(button('Reset filters')!.disabled).toBe(true)
  })

  it('has every kind of content on the page, except sentences where an exercise has none', async () => {
    await open(VOCABULARY)
    await until(() => !!button(/^Start [\d,]+ words$/), 'the dictionary')
    for (const kind of ['Words', 'Expressions', 'Phrases']) expect(field<HTMLInputElement>(kind).disabled).toBe(false)
    expect(field<HTMLInputElement>('Sentences').disabled).toBe(false)
    await choose('Exercise', 'Type the Japanese')
    expect(field<HTMLInputElement>('Sentences').disabled).toBe(true)
    await tick('Words')
    await tick('Phrases')
    expect(text()).toContain('Nothing matches')
    expect(button('Start')!.disabled).toBe(true)
  })

  it('starts only the words you choose', async () => {
    await open(VOCABULARY)
    await choose('Words from', 'My Anki cards')
    await choose('Exercise', 'Type what it means')
    await until(() => !!button(/^Start \d+ words$/), 'the cards')
    await press('Choose words')
    await press('犬')
    expect(text()).toContain('1 picked')
    await press('Start 1 word')
    expect(text()).toContain('0 / 1')
    expect(document.querySelector<HTMLInputElement>('input.answer')!.placeholder).toBe('in English')
  })

  it('opens again where you were, and shows only the round while there is one', async () => {
    await open(/^て Verb forms/)
    await press('Garden')
    await press('Practice')
    expect(title()).toBe('Verb forms')
    await press('Start 20 questions')
    expect(button(VOCABULARY)).toBeUndefined()
    expect(button('Garden')).toBeUndefined()
    await press('Quit')
    expect(button(VOCABULARY)).toBeDefined()
    expect(title()).toBe('Verb forms')
  })

  it('gives back the kana you can read when the filters are reset', async () => {
    await open(VOCABULARY)
    await until(() => !!button(/^Start [\d,]+ words$/), 'the dictionary')
    const none = [...document.querySelectorAll<HTMLButtonElement>('details section[data-script="hiragana"] h2 button')][0]
    none.click()
    await quiet()
    expect(button('Start')!.disabled).toBe(true)
    await press('Reset filters')
    expect(button(/^Start [\d,]+ words$/)!.disabled).toBe(false)
  })

  it('starts from the list as well, and shows why when there is nothing to start', async () => {
    await open(/^文 Translate/)
    fake.week = []
    await press('Start: Translate sentences')
    expect(text()).toContain('No words found')
    await choose('Words from', 'Everything studied')
    expect(text()).not.toContain('No words found')
  })

  it.each([
    [/^を Build/, 'Start 10 sentences', 'Build sentences'],
    [/^て Verb forms/, 'Start 20 questions', 'Verb forms'],
  ])('does not start %s after all when you quit while words are looked up', async (row, start, name) => {
    await open(row)
    // The words from the Garden are only kept for a while.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60_000)
    const lookup = fake.hold('/api/anki')
    await press(start)
    expect(text()).toContain('Looking up your words')
    await press('Quit')
    lookup.release()
    await quiet()
    expect(title()).toBe(name)
  })

  it('asks only about the word you choose, or as many as it has', async () => {
    await open(/^もう Word meanings/)
    await until(() => !!button('Start 10 sentences'), 'the sentences')
    // None of the cards has more than one meaning here.
    expect(picked('Words')).toBe('All')
    await choose('Words', 'なかなか')
    expect(button('Start 7 sentences')).toBeDefined()
    await choose('Words', 'もう')
    await press('Start 10 sentences')
    for (let i = 1; i <= 10; i++) {
      const { word, sense } = asked()
      expect(word.word).toBe('もう')
      await key(String(word.senses.indexOf(sense) + 1))
      await press(i < 10 ? 'Next' : 'Finish')
    }
    expect(text()).toContain('10 of 10 right')
    await press('Back')
    expect(picked('Words')).toBe('もう')
  })

  it('forgets every filter on the cards when they are reset', async () => {
    await open(VOCABULARY)
    await choose('Words from', 'My Anki cards')
    await choose('Cards', 'All cards, new ones too')
    await choose('Order', 'Random')
    expect(filters()).toBe('All cards, new ones too, random order')
    await press('Reset filters')
    expect(filters()).toBe("Cards I've studied")
    expect(button('Reset filters')!.disabled).toBe(true)
  })

  it.each([
    [/^ア Kana/, 'Kana', /^Start \d+ kana$/],
    [/^文 Translate/, 'Translate sentences', 'Start 5 sentences'],
    [/^を Build/, 'Build sentences', 'Start 10 sentences'],
    [/^耳 Listening/, 'Listening', 'Start 10 recordings'],
    [/^もう Word meanings/, 'Word meanings', 'Start 10 sentences'],
    [/^シツ Mix-ups/, 'Mix-ups', 'Add a pair'],
  ])('opens %s', async (row, name, start) => {
    await open(row)
    expect(title()).toBe(name)
    expect(button(start)?.disabled).toBe(false)
  })
})

describe('the dictionary', () => {
  const field = () => document.querySelector<HTMLInputElement>('input[type=search]')
  const searched = () => fake.requests.filter((r) => r.path === '/api/jisho').map((r) => new URL(r.url, 'http://x').searchParams.get('keyword'))

  it('searches from the header, and keeps what it found while closed', async () => {
    await openApp(fake)
    await press('Jisho')
    field()!.value = 'dog'
    field()!.dispatchEvent(new Event('input', { bubbles: true }))
    await press('Search')
    expect(text()).toContain('hound')
    await press('猫')
    expect(searched()).toEqual(['dog', '猫'])
    await press('Close')
    expect(field()).toBeNull()
    await press('Jisho')
    expect([field()!.value, text().includes('hound')]).toEqual(['猫', true])
  })

  it('looks up the word of a card once it is turned, and its keys stay out of the review', async () => {
    await openApp(fake)
    await press('Start today')
    expect(button('Jisho')).toBeUndefined()
    await press('Show answer')
    await press('Jisho')
    expect(searched()).toEqual([fake.due[0].word])
    field()!.focus()
    await key('3')
    await key('Escape')
    expect(field()).toBeNull()
    expect(button(/^Good/)).toBeDefined()
    expect(fake.requests.some((r) => r.path === '/api/review/answer')).toBe(false)
  })

  const ctrlK = async (repeat = false) => {
    ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, repeat, bubbles: true, cancelable: true }))
    await quiet()
  }

  it('opens and closes with Ctrl+K', async () => {
    await openApp(fake)
    await ctrlK()
    expect(document.activeElement).toBe(field())
    await ctrlK(true)
    expect(field()).not.toBeNull()
    await ctrlK()
    expect(field()).toBeNull()
  })

  it('looks up something newly selected with Ctrl+K instead of closing', async () => {
    await openApp(fake)
    const words = document.body.appendChild(document.createElement('p'))
    words.innerHTML = '<span>犬</span><span>猫</span>'
    const select = (i: number) => getSelection()!.selectAllChildren(words.children[i])
    try {
      select(0)
      await ctrlK()
      select(1)
      await ctrlK()
      expect(searched()).toEqual(['犬', '猫'])
      // Still selected.
      await ctrlK()
      expect([field(), searched().length]).toEqual([null, 2])
    } finally {
      getSelection()!.removeAllRanges()
      words.remove()
    }
  })

  it('leaves Ctrl+K alone in the settings, which lie over it', async () => {
    await openApp(fake)
    await press('Settings')
    await ctrlK()
    expect(field()).toBeNull()
  })
})
