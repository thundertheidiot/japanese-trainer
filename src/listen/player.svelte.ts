import { AnkiError, invoke } from '../lib/anki'
import type { Segment } from '../lib/japanese/furigana'
import { ankiUrl, server, ServerError } from '../lib/server.svelte'
import { hush, speak, speech } from '../lib/speech.svelte'
import { clip as voiceClip, loadVoice, voice } from '../voice/voice.svelte'
import type { CardClip, SpokenClip } from './clips'

const TYPES: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav' }
export const SLOW = 0.75
/** Which file of which note. */
type Recording = Pick<CardClip, 'noteId' | 'file'>
type Spoken = Pick<SpokenClip, 'spoken'>
const keyOf = (spoken: Segment[]) => JSON.stringify(spoken)

/** The recording's file, or null when Anki doesn't have it. */
export async function fetchClip({ noteId, file }: Recording): Promise<Blob | null> {
  const url = await ankiUrl()
  if (server.online) {
    const res = await fetch(`/api/anki/audio?note=${noteId}&name=${encodeURIComponent(file)}`).catch(() => null)
    if (!res) throw new Error("Can't reach the trainer's server.")
    if (res.ok) return res.blob()
    if (res.status === 404) return null
    if (res.status === 401) server.loginNeeded = true
    throw new ServerError(res.status, (await res.json().catch(() => null))?.error ?? `The trainer's server answered ${res.status}.`)
  }
  const type = TYPES[file.slice(file.lastIndexOf('.') + 1).toLowerCase()]
  if (!type) return null
  let data: string | false
  try {
    data = await invoke<string | false>(url, 'retrieveMediaFile', { filename: file })
  } catch (e) {
    if (e instanceof AnkiError && /unsupported action/i.test(e.message)) throw new AnkiError("This Anki can't hand out recordings. Listening needs a desktop Anki with AnkiConnect.")
    throw e
  }
  return data ? new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }) : null
}

/** Plays recordings and fetches them ahead of time. */
export class Player {
  playing = $state(false)
  /** What stopped the last recording from being heard. */
  problem = $state<'' | 'blocked' | 'broken'>('')
  /** One element for all: a phone that let you start it once then lets it play by itself. */
  #audio = new Audio()
  #urls = new Map<string, Promise<string | null>>()
  /** What VOICEVOX said, which voice/ looks after; null for what the browser has to say. */
  #spoken = new Map<string, string | null>()
  /** Goes up with everything played or stopped. */
  #turn = 0
  #inBrowser = false

  constructor() {
    this.#audio.preservesPitch = true
    this.#audio.onplaying = () => (this.playing = true)
    this.#audio.onpause = this.#audio.onended = () => (this.playing = false)
  }

  /** Fetches a recording; false when Anki doesn't have it. `ahead`: for later. */
  async load(clip: Recording | Spoken, ahead = false): Promise<boolean> {
    if ('spoken' in clip) return this.#loadSpoken(clip.spoken, ahead)
    const key = `${clip.noteId}/${clip.file}`
    let url = this.#urls.get(key)
    if (!url) {
      url = fetchClip(clip).then((b) => b && URL.createObjectURL(b))
      this.#urls.set(key, url)
      // Try again next time.
      url.catch(() => this.#urls.delete(key))
    }
    return !!(await url)
  }

  async #loadSpoken(spoken: Segment[], ahead: boolean): Promise<boolean> {
    // After a failure it isn't asked for a while, unless somebody wants to try again.
    if (!ahead && voice.error) await loadVoice(true)
    let why = ''
    const url = await voiceClip(spoken, {}, { ahead }).catch((e) => {
      why = e instanceof Error ? e.message : String(e)
      return null
    })
    if (!url && !speech.hasJapaneseVoice) throw new Error(why || voice.error || "Can't reach VOICEVOX.")
    this.#spoken.set(keyOf(spoken), url)
    return true
  }

  async play(clip: Recording | Spoken, rate = 1): Promise<void> {
    this.#hush()
    const mine = ++this.#turn
    const url = 'spoken' in clip ? this.#spoken.get(keyOf(clip.spoken)) : await this.#urls.get(`${clip.noteId}/${clip.file}`)
    if (mine !== this.#turn) return
    if (url === null && 'spoken' in clip) {
      this.#audio.pause()
      this.problem = ''
      this.playing = this.#inBrowser = true
      await speak(clip.spoken, { force: true, slow: rate < 1 })
      if (mine === this.#turn) this.playing = this.#inBrowser = false
      return
    }
    if (!url) return
    const audio = this.#audio
    if (audio.src !== url) audio.src = url
    audio.currentTime = 0
    audio.playbackRate = rate
    try {
      await audio.play()
      this.problem = ''
    } catch (e) {
      const name = (e as Error).name
      // Stopped or restarted before it began.
      if (name !== 'AbortError') this.problem = name === 'NotAllowedError' ? 'blocked' : 'broken'
    }
  }

  /** Only what is said from here. */
  #hush(): void {
    if (this.#inBrowser) hush()
    this.playing = this.#inBrowser = false
  }

  stop(): void {
    this.#turn++
    this.#hush()
    this.#audio.pause()
    this.problem = ''
  }

  /** Stops and lets go of all recordings. */
  clear(): void {
    this.stop()
    this.#audio.removeAttribute('src')
    for (const url of this.#urls.values()) void url.then((u) => u && URL.revokeObjectURL(u), () => {})
    this.#urls.clear()
    this.#spoken.clear()
  }
}
