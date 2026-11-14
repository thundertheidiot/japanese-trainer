import type { QuizItem } from './quiz/types'
import { settings } from './settings.svelte'

/** Text-to-speech via the browser's built-in voices. Quality depends on the OS/browser. */
export const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window

let voice: SpeechSynthesisVoice | null = null
export const speech = $state({ hasJapaneseVoice: false })

function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => /^ja\b|^ja[-_]/i.test(v.lang))
  // Prefer the higher-quality voices when several are installed.
  voice = voices.find((v) => /google|kyoko|o-ren|haruka|nanami|ayumi|natural/i.test(v.name)) ?? voices[0] ?? null
  speech.hasJapaneseVoice = !!voice
}

if (speechSupported) {
  pickVoice()
  speechSynthesis.addEventListener('voiceschanged', pickVoice)
}

/** Say a Japanese string (cancels anything still speaking). */
export function speak(text: string, force = false): void {
  if (!speechSupported || (!settings.speak && !force)) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'ja-JP'
  if (voice) u.voice = voice
  u.rate = 0.9
  speechSynthesis.speak(u)
}

/** Say an item's reading: the kana, so kanji with several readings aren't misread. */
export function speakItem(item: QuizItem, force = false): void {
  speak(item.reading ?? item.prompt, force)
}
