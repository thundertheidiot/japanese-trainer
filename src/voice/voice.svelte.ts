import type { VoiceChange, VoicePart, VoiceState, VoiceTone } from '../../server/types'
import { TONES, voiceOf } from '../../server/voice-cast'
import { server, ServerError, serverReady, voiceApi } from '../lib/server.svelte'

/** VOICEVOX on the trainer's server: which voices there are, who has which, and what they said. */
export const voice = $state({
  info: null as VoiceState | null,
  /** Why it can't be used right now. */
  error: '',
  /** Why the last change isn't stored. */
  unsaved: '',
})

/** Clips kept in memory, so repeating one needs no request. */
const MAX_CLIPS = 60
const RETRY_MS = 60_000
const SAVE_MS = 500
/** What the "slower" buttons do to the chosen speed. */
const SLOWER = 0.7

let loading: Promise<void> | null = null
let failedAt = 0
/** Changes on their way to the server. */
let pending: VoiceChange = {}

function apply(change: VoiceChange) {
  if (!voice.info) return
  const { cast, ...rest } = change
  Object.assign(voice.info.settings, rest)
  if (cast !== undefined) voice.info.settings.cast = cast ? { ...voice.info.settings.cast, ...cast } : {}
}

/** `force` looks again, for what other devices changed and who joined the story, or whether the engine is back. */
export function loadVoice(force = false): Promise<void> {
  if (force) failedAt = 0
  if (!force && (voice.info || Date.now() - failedAt < RETRY_MS)) return Promise.resolve()
  return (loading ??= serverReady
    .then(async () => {
      if (!server.voice || server.loginNeeded) return
      voice.info = await voiceApi.state()
      apply(pending)
      voice.error = ''
    })
    .catch(failed)
    .finally(() => (loading = null)))
}

function failed(e: unknown) {
  // Refusing one text says nothing about the next.
  if (e instanceof ServerError && e.status === 400) return
  failedAt = Date.now()
  voice.error = e instanceof Error ? e.message : String(e)
}

export interface Manner {
  /** Someone in the story, '' for its narrator; left out: the main voice. */
  speaker?: string
  slow?: boolean
  /** Try out this style instead. */
  style?: number
}

interface Clip {
  url: Promise<string>
  /** How many want it; given up on when nobody does. */
  users: number
  ready: boolean
  stop: AbortController
}
const clips = new Map<string, Clip>()

function drop(key: string, c: Clip) {
  if (clips.get(key) === c) clips.delete(key)
  c.stop.abort()
  void c.url.then((u) => URL.revokeObjectURL(u), () => {})
}

/** A URL to play, or null when there's no VOICEVOX and the browser should speak. `signal`: not needed any more. */
export async function clip(parts: VoicePart[], { speaker, slow, style }: Manner = {}, signal?: AbortSignal): Promise<string | null> {
  await loadVoice()
  const s = voice.info?.settings
  if (!s || signal?.aborted) return null
  const tone: VoiceTone = { speed: Math.max(TONES.speed.min, slow ? s.speed * SLOWER : s.speed), pitch: s.pitch, intonation: s.intonation, pause: s.pause }
  const req = { parts, style: style ?? (speaker === undefined ? s.main : voiceOf(speaker, s)), ...tone }
  const key = JSON.stringify(req)
  let c = clips.get(key)
  if (!c) {
    // After a failure the browser speaks for a while, instead of every word waiting for the engine first.
    if (Date.now() - failedAt < RETRY_MS) return null
    const stop = new AbortController()
    const mine: Clip = { url: voiceApi.speak(req, stop.signal).then((b) => URL.createObjectURL(b)), users: 0, ready: false, stop }
    mine.url.then(
      () => {
        mine.ready = true
        voice.error = ''
      },
      (e) => {
        if (clips.get(key) === mine) clips.delete(key)
        if (!stop.signal.aborted) failed(e)
      },
    )
    c = mine
  }
  const wanted = c
  wanted.users++
  signal?.addEventListener('abort', () => --wanted.users === 0 && !wanted.ready && drop(key, wanted), { once: true })
  // Newest last, whether it's new or used again.
  clips.delete(key)
  clips.set(key, wanted)
  if (clips.size > MAX_CLIPS) drop(...(clips.entries().next().value as [string, Clip]))
  return wanted.url
}

let timer: ReturnType<typeof setTimeout> | undefined

/** Changes settings here at once, and for all devices shortly after. */
export function changeVoice(change: VoiceChange): void {
  if (!voice.info) return
  apply(change)
  const cast = change.cast && pending.cast ? { ...pending.cast, ...change.cast } : change.cast
  pending = { ...pending, ...change, ...(cast !== undefined && { cast }) }
  clearTimeout(timer)
  timer = setTimeout(saveVoice, SAVE_MS)
}

/** Stores changes right away. */
export async function saveVoice(): Promise<void> {
  clearTimeout(timer)
  const sending = pending
  if (!Object.keys(sending).length) return
  pending = {}
  try {
    await voiceApi.save(sending)
    voice.unsaved = ''
  } catch (e) {
    // Whatever was changed since goes on top.
    pending = { ...sending, ...pending }
    voice.unsaved = `Not saved: ${e instanceof Error ? e.message : e}`
  }
}

/** The credits the voices ask for: every character in use. */
export function credits(): string[] {
  if (!voice.info) return []
  const { settings: s, voices, cast } = voice.info
  const used = new Set([s.main, s.narrator, ...cast.map((name) => voiceOf(name, s))])
  return voices.filter((v) => v.styles.some((x) => used.has(x.id))).map((v) => `VOICEVOX:${v.name}`)
}
