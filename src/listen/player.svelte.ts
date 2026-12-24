import { AnkiError, invoke } from '../lib/anki'
import { ankiUrl, server, ServerError } from '../lib/server.svelte'
import type { Clip } from './clips'

const TYPES: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav' }
export const SLOW = 0.75
/** Which file of which note. */
type Recording = Pick<Clip, 'noteId' | 'file'>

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
    if (e instanceof AnkiError && /unsupported action/i.test(e.message)) throw new AnkiError("This headless Anki only syncs cards, not their recordings. Listening needs a desktop Anki with AnkiConnect.")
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

  constructor() {
    this.#audio.preservesPitch = true
    this.#audio.onplaying = () => (this.playing = true)
    this.#audio.onpause = this.#audio.onended = () => (this.playing = false)
  }

  /** Fetches a recording; false when Anki doesn't have it. */
  async load(clip: Recording): Promise<boolean> {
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

  async play(clip: Recording, rate = 1): Promise<void> {
    const url = await this.#urls.get(`${clip.noteId}/${clip.file}`)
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

  stop(): void {
    this.#audio.pause()
    this.problem = ''
  }

  /** Stops and lets go of all recordings. */
  clear(): void {
    this.stop()
    this.#audio.removeAttribute('src')
    for (const url of this.#urls.values()) void url.then((u) => u && URL.revokeObjectURL(u), () => {})
    this.#urls.clear()
  }
}
