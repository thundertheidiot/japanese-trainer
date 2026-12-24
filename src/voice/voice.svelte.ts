import type { VoicePart, VoiceSettings, VoiceState, VoiceTone } from '../../server/types'
import { TONES, voiceOf } from '../../server/voice-cast'
import { server, serverReady, voiceApi } from '../lib/server.svelte'

/** VOICEVOX on the trainer's server: which voices there are, who has which, and what they said. */
export const voice = $state({
  info: null as VoiceState | null,
  /** Why it can't be used right now. */
  error: '',
})

/** Clips kept in memory, so repeating one needs no request. */
const MAX_CLIPS = 60
const RETRY_MS = 60_000
const SAVE_MS = 500
/** What the "slower" buttons do to the chosen speed. */
const SLOWER = 0.7

let loading: Promise<void> | null = null
let failedAt = 0

export function loadVoice(force = false): Promise<void> {
  // Asked for by hand: don't wait until the last failure is forgotten.
  if (force) failedAt = 0
  if (voice.info || Date.now() - failedAt < RETRY_MS) return Promise.resolve()
  return (loading ??= serverReady
    .then(async () => {
      if (!server.voice || server.loginNeeded) return
      voice.info = await voiceApi.state()
      voice.error = ''
    })
    .catch((e) => {
      failedAt = Date.now()
      voice.error = e instanceof Error ? e.message : String(e)
    })
    .finally(() => (loading = null)))
}

export interface Manner {
  /** Someone in the story, '' for its narrator; left out: the main voice. */
  speaker?: string
  slow?: boolean
  /** Try out this style instead. */
  style?: number
}

const clips = new Map<string, Promise<string>>()

/** A URL to play, or null when there's no VOICEVOX and the browser should speak. */
export async function clip(parts: VoicePart[], { speaker, slow, style }: Manner = {}): Promise<string | null> {
  await loadVoice()
  const s = voice.info?.settings
  // After a failure the browser speaks for a while, instead of every word waiting for the engine first.
  if (!s || Date.now() - failedAt < RETRY_MS) return null
  const tone: VoiceTone = { speed: Math.max(TONES.speed.min, slow ? s.speed * SLOWER : s.speed), pitch: s.pitch, intonation: s.intonation, pause: s.pause }
  const req = { parts, style: style ?? (speaker === undefined ? s.main : voiceOf(speaker, s)), ...tone }
  const key = JSON.stringify(req)
  let url = clips.get(key)
  if (!url) {
    url = voiceApi.speak($state.snapshot(req)).then((b) => URL.createObjectURL(b))
    url.then(
      () => (voice.error = ''),
      (e) => {
        clips.delete(key)
        failedAt = Date.now()
        voice.error = e instanceof Error ? e.message : String(e)
      },
    )
  }
  // Newest last, whether it's new or used again.
  clips.delete(key)
  clips.set(key, url)
  if (clips.size > MAX_CLIPS) {
    const [oldest, old] = clips.entries().next().value!
    clips.delete(oldest)
    void old.then((u) => URL.revokeObjectURL(u), () => {})
  }
  return url
}

let timer: ReturnType<typeof setTimeout> | undefined

/** Changes settings here at once, and for all devices shortly after. */
export function changeVoice(change: Partial<VoiceSettings>): void {
  if (!voice.info) return
  Object.assign(voice.info.settings, change)
  clearTimeout(timer)
  timer = setTimeout(async () => {
    try {
      await voiceApi.save($state.snapshot(voice.info!.settings))
      voice.error = ''
    } catch (e) {
      voice.error = `Not saved: ${e instanceof Error ? e.message : e}`
    }
  }, SAVE_MS)
}

/** The credits the voices ask for: every character in use. */
export function credits(): string[] {
  if (!voice.info) return []
  const { settings: s, voices, cast } = voice.info
  const used = new Set([s.main, s.narrator, ...cast.map((name) => voiceOf(name, s))])
  return voices.filter((v) => v.styles.some((x) => used.has(x.id))).map((v) => `VOICEVOX:${v.name}`)
}
