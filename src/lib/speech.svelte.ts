import type { VoicePart } from '../../server/types'
import { clip, makeAhead, type Manner } from '../voice/voice.svelte'
import type { Segment } from './japanese/furigana'
import type { QuizItem } from './quiz/types'
import { server } from './server.svelte'
import { settings } from './settings.svelte'

/** Reads Japanese aloud: with VOICEVOX when the server has it, else with the browser's own voices. */
const inBrowser = typeof window !== 'undefined' && 'speechSynthesis' in window

let browserVoice: SpeechSynthesisVoice | null = null
export const speech = $state({ hasJapaneseVoice: false })

export const canSpeak = (): boolean => server.voice || inBrowser

function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => /^ja\b|^ja[-_]/i.test(v.lang))
  // Prefer the higher-quality voices when several are installed.
  browserVoice = voices.find((v) => /google|kyoko|o-ren|haruka|nanami|ayumi|natural/i.test(v.name)) ?? voices[0] ?? null
  speech.hasJapaneseVoice = !!browserVoice
}

if (inBrowser) {
  pickVoice()
  speechSynthesis.addEventListener('voiceschanged', pickVoice)
}

/** One element for all: a phone that let you start it once then lets it play by itself. */
let audio: HTMLAudioElement | null = null
/** Goes up with everything said, so a clip that arrives late doesn't talk over the next. */
let turn = 0
let settle: ((finished: boolean) => void) | null = null
let waiting: AbortController | null = null
/** How late a reading may start once the next answer is being typed. */
const LATE_MS = 300
let typedAt = 0
if (typeof window !== 'undefined') window.addEventListener('input', () => (typedAt = Date.now()), { capture: true })

/** Clips take a moment to arrive, by when a phone has forgotten the tap that asked for them. So the first tap anywhere plays nothing, which counts. */
function unlock() {
  if (!server.voice || audio) return
  const silence = Uint8Array.from('RIFF\x26\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0data\x02\0\0\0\0\0', (c) => c.charCodeAt(0))
  audio = new Audio(URL.createObjectURL(new Blob([silence], { type: 'audio/wav' })))
  audio.play().catch(() => {})
}
if (typeof window !== 'undefined') for (const type of ['pointerup', 'keydown']) window.addEventListener(type, unlock, { capture: true })

/** Stops whatever is being said. */
export function hush(): void {
  turn++
  waiting?.abort()
  waiting = null
  audio?.pause()
  if (inBrowser) speechSynthesis.cancel()
  settle?.(false)
  settle = null
}

export interface Speaking extends Manner {
  /** Also when reading aloud is turned off, because someone pressed a button. */
  force?: boolean
}

/** Says something, instead of what is still being said. True once it was heard to the end. What nobody pressed a button for is skipped when it comes too late. */
export async function speak(what: string | Segment[], { force = false, ...manner }: Speaking = {}): Promise<boolean> {
  if (!force && !settings.speak) return false
  hush()
  const mine = turn
  const asked = Date.now()
  waiting = new AbortController()
  const parts: VoicePart[] = typeof what === 'string' ? [{ text: what }] : what.map(({ text, ruby }) => (ruby ? { text, ruby } : { text }))
  const url = await clip(parts, manner, { signal: waiting.signal }).catch(() => null)
  if (mine !== turn) return false
  if (!force && typedAt > asked && Date.now() - asked > LATE_MS) return false
  return new Promise((resolve) => {
    settle = resolve
    const end = (finished: boolean) => {
      if (mine !== turn) return
      settle = null
      resolve(finished)
    }
    const instead = () => mine === turn && sayInBrowser(parts, !!manner.slow, end)
    if (!url) return void instead()
    audio ??= new Audio()
    audio.onended = () => end(true)
    audio.src = url
    // Blocked or broken: the browser's own voice may still do.
    audio.play().catch((e: Error) => e.name !== 'AbortError' && instead())
  })
}

function sayInBrowser(parts: VoicePart[], slow: boolean, end: (finished: boolean) => void) {
  if (!inBrowser) return end(false)
  // A single word goes in kana, so kanji with several readings aren't misread.
  const u = new SpeechSynthesisUtterance(parts.length === 1 ? (parts[0].ruby ?? parts[0].text) : parts.map((p) => p.text).join(''))
  u.lang = 'ja-JP'
  if (browserVoice) u.voice = browserVoice
  u.rate = slow ? 0.6 : 0.9
  u.onend = () => end(true)
  u.onerror = () => end(false)
  speechSynthesis.speak(u)
}

/** Fetches something that will probably be said next. */
export function prepare(what: Segment[], manner: Manner = {}): void {
  void clip(what.map(({ text, ruby }) => (ruby ? { text, ruby } : { text })), manner, { ahead: true }).catch(() => {})
}

/** An item as it's read on its card. */
const asRead = (item: QuizItem): Segment[] => [{ text: item.prompt, ruby: item.reading }]

/** How many items are made ahead: the one being asked and what follows, as easy ones are answered faster than a clip is made. */
const AHEAD = 3

/** Fetches what will be read aloud after the next answers. `items` starts with the one being asked. */
export function prepareItems(items: QuizItem[]): void {
  if (settings.speak) for (const item of items.slice(0, AHEAD)) prepare(asRead(item))
}

/** Has the server make the readings of items for later today, so they're there when they're needed. */
export function prepareForLater(items: QuizItem[]): void {
  if (settings.speak && server.voice) void makeAhead(items.map(asRead))
}

/** Says an item. */
export function speakItem(item: QuizItem, force = false): void {
  void speak(asRead(item), { force })
}
