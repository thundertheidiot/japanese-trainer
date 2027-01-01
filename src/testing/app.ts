import { vi } from 'vitest'
import { kanaToRomaji } from '../lib/japanese/romaji'
import { FORMS } from '../forms/forms'
import { conjugate, VERBS } from '../forms/verbs'
import premade from '../data/practice/sentences.json'
import * as vocab from '../sources/vocab/load'
import { MOST, stepName, type SessionStep } from '../today/session'
import { CARDS, Fake } from './fake'

/** Opens the whole app in happy-dom, in front of a `Fake`, and uses it through what is on the page. */

let close: (() => void) | null = null
let flush = () => {}
/** The app's own timers only run when a test says so, see `wait`. */
const realTimeout = setTimeout

/** For `beforeAll`, with a long timeout: the first time, all of the app is still to be compiled. */
export async function warmUp(): Promise<void> {
  await Promise.all([vocab.loadVocab(), vocab.loadSentences()])
  await openApp(new Fake())
  await closeApp()
}

/** `fake` answers from here on. Every call starts the app's modules anew, as nothing in them is meant to be started twice. */
export async function openApp(fake: Fake): Promise<void> {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  // Reading the dictionary takes longer than all the rest, and it never changes.
  vi.doMock('../sources/vocab/load', () => vocab)
  vi.doMock('../data/practice/sentences.json', () => ({ default: premade }))
  fake.install()
  const [svelte, { default: App }] = await Promise.all([import('svelte'), import('../App.svelte')])
  flush = svelte.flushSync
  const app = svelte.mount(App, { target: document.body })
  close = () => {
    void svelte.unmount(app)
    // The app hides most errors, as it goes on without the extras.
    if (fake.unknown.length) throw new Error(`src/testing/fake.ts has no reply to ${fake.unknown.join(', ')}`)
  }
  await until(() => text().includes("Today's session") && !text().includes('Planning…'), 'the plan')
}

/** For `afterEach`. */
export async function closeApp(): Promise<void> {
  try {
    close?.()
    await quiet()
  } finally {
    close = null
    document.body.replaceChildren()
    localStorage.clear()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
}

/** Until everything that doesn't wait for a held reply has happened: replies take no time, so a few turns of the event loop will do. */
export async function quiet(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => realTimeout(resolve))
    flush()
  }
}

/** Lets time pass for the app. */
async function wait(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms)
  await quiet()
}

/** Only for what loads files, which takes as long as it takes. */
export async function until(there: () => boolean, what: string): Promise<void> {
  const start = performance.now()
  while (!there()) {
    if (performance.now() - start > 30_000) throw new Error(`Never got to see ${what}, only: ${text()}`)
    await quiet()
  }
}

const tidy = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
export const text = (): string => tidy(document.body.textContent)

/** What a screen reader calls it. */
const nameOf = (el: Element) => tidy(el.getAttribute('aria-label') ?? el.textContent)

/** The button with this name, or whose name matches. */
export function button(name: string | RegExp): HTMLButtonElement | undefined {
  const found = [...document.querySelectorAll('button')].filter((b) => (typeof name === 'string' ? nameOf(b) === name : name.test(nameOf(b))))
  if (found.length > 1) throw new Error(`${found.length} buttons are called ${name}`)
  return found[0]
}

export async function press(name: string | RegExp): Promise<void> {
  const b = button(name)
  if (!b || b.disabled) throw new Error(`${b ? "Can't press" : 'There is no'} button ${name} in: ${text()}`)
  b.click()
  await quiet()
}

export async function key(key: string): Promise<void> {
  ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await quiet()
}

export async function type(what: string): Promise<void> {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>('input.answer, textarea')
  if (!field) throw new Error(`Nowhere to type in: ${text()}`)
  field.value = what
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await quiet()
}

/** The bar above a step of the session, or null outside of one. `way` is its button for going on, or null while there is none. */
export function bar(): { at: number; of: number; name: string; step: SessionStep; way: string | null } | null {
  const el = document.querySelector('[aria-label="Today\'s session"]')
  if (!el) return null
  const [, at, of, name] = /^(\d+) of (\d+) (.+)$/.exec(tidy(el.querySelector('[role=status]')!.textContent))!
  return { at: Number(at), of: Number(of), name, step: stepOf(name), way: [...el.querySelectorAll('button')].map(nameOf).find((n) => n !== 'End session') ?? null }
}

/** Which step a name such as "3 recordings" stands for. */
const stepOf = (name: string) => (Object.keys(MOST) as SessionStep[]).find((step) => name === stepName({ step, count: parseInt(name) }))!

/** What the Garden says is planned, as named in the bar. */
export const plan = (): string[] => /About \d+ minutes?: ([^]*?)(Start|Continue) today/.exec(text())?.[1].trim().split(', ') ?? []
export const planned = (): SessionStep[] => plan().map(stepOf)

export interface Playing {
  /** A word to get wrong the first time. */
  miss?: string
  /** What to type for it. */
  as?: string
}

/** How to get each step done, from its start to where the bar offers the next. They return the words that were asked. */
const PLAY: Record<SessionStep, (how: Playing) => Promise<string[]>> = {
  review: async () => {
    while (button('Show answer')) await grade('Good')
    return []
  },
  drill: quiz,
  duel,
  readings: quiz,
  production: quiz,
  forms: conjugateAll,
  builder: buildAll,
  listen: translate,
  sentences: translate,
}

/** Gets the session's current step done. */
export const play = (how: Playing = {}): Promise<string[]> => PLAY[bar()!.step](how)

export async function grade(name: 'Again' | 'Good'): Promise<void> {
  await press('Show answer')
  await press(new RegExp(`^${name}`))
}

/** Any mode with one word at a time. */
export async function quiz({ miss, as = 'no idea' }: Playing = {}): Promise<string[]> {
  const asked: string[] = []
  for (let field; (field = document.querySelector<HTMLInputElement>('input.answer')); ) {
    const shown = tidy(document.querySelector('.card .word, .card .kana')!.textContent)
    const card = CARDS.find((c) => c.word === shown || c.meaning === shown)
    if (!card) throw new Error(`No card says ${shown}`)
    const again = asked.includes(card.word)
    asked.push(card.word)
    const wrong = card.word === miss && !again
    await type(wrong ? as : field.placeholder === 'in English' ? card.meaning : kanaToRomaji(card.reading))
    await key('Enter')
    if (wrong) await key('Enter')
  }
  return asked
}

/** The verb and the form being asked. */
export function formAsked(): { verb: (typeof VERBS)[number]; form: (typeof FORMS)[number] } {
  const shown = document.querySelector('.verb')!.cloneNode(true) as HTMLElement
  for (const rt of shown.querySelectorAll('rt, rp')) rt.remove()
  return { verb: VERBS.find((v) => v.dict === tidy(shown.textContent))!, form: FORMS.find((f) => f.name === document.querySelector('.form .jp')!.textContent)! }
}

/** Verb forms, all right. Returns the forms. */
async function conjugateAll(): Promise<string[]> {
  const asked: string[] = []
  while (document.querySelector('.verb')) {
    const { verb, form } = formAsked()
    asked.push(form.id)
    await type(conjugate(verb, form.make).reading)
    await press('Check')
    await press(/^(Next|Finish)$/)
  }
  return asked
}

/** Puts all words of a sentence to build in, the verb last, with は after each other one. */
export async function lay(): Promise<void> {
  const words = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Words"] button:not([disabled])')].map(nameOf)
  const verb = (w: string) => /(ます|ました|ません|でした|です)か?$/.test(w)
  for (const w of words.sort((a, b) => Number(verb(a)) - Number(verb(b)))) {
    await press(w)
    if (!verb(w)) await press('は')
  }
}

/** Sentences to build, mostly wrong. */
async function buildAll(): Promise<string[]> {
  while (document.querySelector('[aria-label="Words"]')) {
    await lay()
    await press('Check')
    if (button('Show answer')) await press('Show answer')
    await press(/^(Next|Finish)$/)
  }
  return []
}

/** Longer than a duel shows that an answer was right. */
const PAUSE = 1000

async function duel(): Promise<string[]> {
  const asked = new Set<string>()
  for (let question; (question = document.querySelector('.question')); await wait(PAUSE)) {
    // Either the English is there, to pick the word for, or the word in a sentence.
    const en = tidy(question.querySelector('.en')?.textContent)
    const card = CARDS.find((c) => (en ? c.meaning === en : question.querySelector('.sentence')!.textContent!.includes(c.word)))!
    asked.add(card.word)
    await press(new RegExp(`^\\d ?${en ? card.word : card.meaning}$`))
  }
  return [...asked]
}

/** Recordings and sentences, which the AI, or without one you, always find right. */
async function translate(): Promise<string[]> {
  while (document.querySelector('textarea')) {
    await type('Something')
    await press('Check')
    if (button('I was right')) {
      await press('I was right')
      continue
    }
    const [next] = ['Next', 'Finish'].filter((name) => button(name))
    await press(next)
  }
  return []
}
