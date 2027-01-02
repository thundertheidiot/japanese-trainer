import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { VoiceCharacter, VoicePart, VoiceRequest, VoiceTone } from './types.ts'
import { cleanTone } from './voice-cast.ts'
import { VoiceQueue, type Urgency } from './voice-queue.ts'

export class VoiceError extends Error {}
/** Nothing can be said at the moment, whatever it is. */
class VoiceGone extends VoiceError {}
/** Somebody has too much waiting already. */
export class VoiceBusy extends VoiceError {}

const MAX_CHARS = 300
const MAX_PARTS = 120
/** Room for some 3,000 sentences; the ones not heard for longest go first. */
const MAX_BYTES = 300 * 1024 * 1024
const PRUNE_EVERY = 50
const TIMEOUT_MS = 60_000
/** The engine restarts when it has loaded too many voices, which takes a few seconds. */
const RETRY_MS = [1000, 2000, 4000]
/** How long nobody may have asked for anything before something is made ahead. */
const QUIET_MS = 2000
/** What one person can have waiting. The app itself never comes close to the first. */
const MAX_WAITING = 40
const MAX_AHEAD = 200
/** A wait worth a line in the log: it says if the machine is too slow for everybody using it. */
const LONG_WAIT_MS = 3000

interface Said {
  parts: VoicePart[]
  style: number
  tone: VoiceTone
  key: string
}

interface Mora {
  consonant: string | null
  vowel: string
  vowel_length: number
}

interface Query {
  kana: string
  accent_phrases?: { moras: Mora[]; pause_mora: Mora | null }[]
  [setting: string]: unknown
}

/** Speaks through a VOICEVOX engine, and keeps what was said, as saying it takes a second or two. */
export class Voice {
  #url: string
  #dir: string
  #retry: number[]
  #voices: VoiceCharacter[] | null = null
  /** One at a time: the engine itself can't do more, and the machine has other things to do as well. */
  #queue: VoiceQueue<Buffer>
  #made = 0

  constructor(url: string, dir: string, { retry = RETRY_MS, quiet = QUIET_MS } = {}) {
    this.#url = url.replace(/\/+$/, '')
    this.#dir = dir
    this.#retry = retry
    this.#queue = new VoiceQueue(quiet)
  }

  /** Voices that can talk; some only sing. */
  async voices(): Promise<VoiceCharacter[]> {
    if (this.#voices) return this.#voices
    const all = (await this.#json('GET', '/speakers')) as { name: string; styles: { id: number; name: string; type?: string }[] }[]
    const voices = all
      .map((v) => ({ name: v.name, styles: v.styles.filter((s) => (s.type ?? 'talk') === 'talk').map(({ id, name }) => ({ id, name })) }))
      .filter((v) => v.styles.length)
    return (this.#voices = voices)
  }

  async has(style: unknown): Promise<boolean> {
    return (await this.voices()).some((v) => v.styles.some((s) => s.id === style))
  }

  /** A WAV of the text, or null when the request makes no sense. What `signal` gives up on isn't made. */
  async speak(raw: Partial<VoiceRequest>, who: string, signal?: AbortSignal): Promise<Buffer | null> {
    const said = understand(raw)
    if (!said) return null
    const path = this.#path(said)
    try {
      const data = await readFile(path)
      const now = new Date()
      await utimes(path, now, now)
      return data
    } catch {
      /* not said yet */
    }
    if (!(await this.has(said.style))) return null
    if (this.#queue.waiting(who) - this.#queue.waiting(who, 'later') >= MAX_WAITING) throw new VoiceBusy('Too much is waiting to be said already.')
    const from = Date.now()
    const { done, leave } = this.#queue.ask(said.key, who, raw.ahead ? 'soon' : 'now', () => {
      const waited = Date.now() - from
      if (waited > LONG_WAIT_MS && !raw.ahead) console.log(`voice: somebody waited ${(waited / 1000).toFixed(1)} s for their turn`)
      return this.#make(said)
    })
    if (signal?.aborted) leave()
    else signal?.addEventListener('abort', leave, { once: true })
    return done
  }

  /** What was asked for with `ahead` is needed now. */
  hurry(raw: Partial<VoiceRequest>, who: string): void {
    const said = understand(raw)
    if (said) this.#queue.hurry(said.key, who)
  }

  /** Makes what will probably be heard later, whenever nobody needs anything else. */
  async prepare(all: Partial<VoiceRequest>[], who: string): Promise<void> {
    const urgency: Urgency = 'later'
    for (const said of all.map(understand)) {
      if (!said || this.#queue.waiting(who, urgency) >= MAX_AHEAD) continue
      if (await stat(this.#path(said)).catch(() => null)) continue
      if (!(await this.has(said.style))) continue
      // Without the engine the rest would fail as well, and everything is made when it's needed anyway. A text it refuses says nothing about the others.
      this.#queue.ask(said.key, who, urgency, () => this.#make(said)).done.catch((e) => e instanceof VoiceGone && this.#queue.dropLater())
    }
  }

  #path({ key }: Said): string {
    return join(this.#dir, `${key}.wav`)
  }

  async #make(said: Said): Promise<Buffer> {
    const { parts, style, tone } = said
    const query = await this.#read(parts, style)
    partVowels(query)
    Object.assign(query, { speedScale: tone.speed, pitchScale: tone.pitch, intonationScale: tone.intonation, pauseLengthScale: tone.pause })
    const data = await this.#call('POST', `/synthesis?speaker=${style}`, query)
    // Speaking matters more than keeping it, as when the disk is full.
    await this.#keep(this.#path(said), data).catch((e) => console.error(e))
    return data
  }

  /**
   * How to say it. The engine reads kanji by itself, with the right melody, but sometimes picks another
   * reading than the furigana (方, 一日). Only those words are given to it in kana.
   */
  async #read(parts: VoicePart[], style: number): Promise<Query> {
    const ask = async (p: VoicePart[]) =>
      (await this.#json('POST', `/audio_query?speaker=${style}&text=${encodeURIComponent(p.map((x) => x.text).join(''))}`)) as Query
    let said = parts
    let query = await ask(said)
    // Goes from left to right, so everything before a word is right already, and the word's place is known.
    let at: number | null = 0
    let from = 0
    for (const [i, part] of parts.entries()) {
      const want = sound((parts[i - 1]?.ruby ?? parts[i - 1]?.text ?? '') + (part.ruby ?? part.text)).slice(sound(parts[i - 1]?.ruby ?? parts[i - 1]?.text ?? '').length)
      if (!part.ruby) {
        // Kanji without furigana, or digits: no telling how long they are.
        if (/[\p{Script=Han}\p{N}a-z]/iu.test(part.text)) at = null
        else if (at !== null) at += want.length
        if (at !== null) from = at
        continue
      }
      const place = (q: Query): number => (at === null ? sound(q.kana).indexOf(want, from) : sound(q.kana).startsWith(want, at) ? at : -1)
      let found = place(query)
      if (found < 0) {
        const inKana = said.with(i, { text: part.ruby })
        const other = await ask(inKana)
        // は in kana may be taken for the particle, "wa"; then the kanji was the better guess.
        found = place(other)
        if (found >= 0) [said, query] = [inKana, other]
      }
      at = found >= 0 ? found + want.length : null
      if (at !== null) from = at
    }
    return query
  }

  async #json(method: string, path: string): Promise<unknown> {
    return JSON.parse((await this.#call(method, path)).toString())
  }

  async #call(method: string, path: string, body?: unknown): Promise<Buffer> {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(this.#url + path, {
          method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        const data = Buffer.from(await res.arrayBuffer())
        if (res.ok) return data
        throw new VoiceError(`VOICEVOX answered ${res.status}: ${data.toString().slice(0, 200)}`)
      } catch (e) {
        if (e instanceof VoiceError) throw e
        if (attempt >= this.#retry.length || (e as Error).name === 'TimeoutError') throw new VoiceGone("The trainer's server can't reach VOICEVOX. Is it running?")
        await new Promise((r) => setTimeout(r, this.#retry[attempt]))
      }
    }
  }

  async #keep(path: string, data: Buffer): Promise<void> {
    await mkdir(this.#dir, { recursive: true })
    // Renamed into place, so nobody reads half a file.
    await writeFile(`${path}.part`, data)
    await rename(`${path}.part`, path)
    if (this.#made++ % PRUNE_EVERY === 0) await prune(this.#dir, MAX_BYTES)
  }
}

/** Two vowels in a row shorter than this many normal ones sound like one, and get the length most voices give them. */
const MERGED = 1.8
const APART = 2.2

/**
 * Lengthens a word's first vowel, and the same one right before it, when they'd be heard as one: No.7 says
 * どれがあなた like どれがなた. Other voices hardly ever do.
 */
export function partVowels({ accent_phrases: phrases = [] }: Pick<Query, 'accent_phrases'>): void {
  // The last one is drawn out.
  const normal = phrases.flatMap((p) => p.moras).slice(0, -1).filter((m) => m.consonant && /^[aiueo]$/.test(m.vowel)).map((m) => m.vowel_length).sort((a, b) => a - b)
  if (!normal.length) return
  const one = normal[normal.length >> 1]
  for (const [i, { moras: [first] }] of phrases.entries()) {
    const before = phrases[i - 1]
    const last = before?.moras.at(-1)
    if (!last || before.pause_mora || first.consonant || first.vowel !== last.vowel || !/^[aiueo]$/.test(first.vowel)) continue
    if (last.vowel_length + first.vowel_length >= MERGED * one) continue
    last.vowel_length = Math.max(last.vowel_length, one)
    first.vowel_length = Math.max(first.vowel_length, APART * one - last.vowel_length)
  }
}

/** Deletes the files not used for longest until the rest fits. */
export async function prune(dir: string, max: number): Promise<void> {
  const files = await Promise.all((await readdir(dir)).map(async (name) => ({ path: join(dir, name), ...(await stat(join(dir, name)).then(({ size, mtimeMs }) => ({ size, mtimeMs }))) })))
  let total = files.reduce((n, f) => n + f.size, 0)
  for (const f of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= max) return
    await rm(f.path, { force: true })
    total -= f.size
  }
}

/** Null for what makes no sense. Whatever sounds the same has the same key. */
function understand(raw: Partial<VoiceRequest>): Said | null {
  const parts = cleanParts(raw?.parts)
  if (!parts || typeof raw.style !== 'number') return null
  const tone = cleanTone(raw)
  const key = createHash('sha256').update(JSON.stringify([3, parts, raw.style, tone.speed, tone.pitch, tone.intonation, tone.pause])).digest('hex')
  return { parts, style: raw.style, tone, key }
}

function cleanParts(raw: unknown): VoicePart[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PARTS) return null
  const parts: VoicePart[] = []
  for (const p of raw) {
    if (typeof p?.text !== 'string') return null
    if (!p.text) continue
    const ruby = typeof p.ruby === 'string' && /^[ぁ-ゖァ-ヺー]+$/u.test(p.ruby) && p.ruby !== p.text ? p.ruby : undefined
    parts.push(ruby ? { text: p.text, ruby } : { text: p.text })
  }
  const all = parts.map((p) => p.text + (p.ruby ?? '')).join('')
  return all.length <= MAX_CHARS && /[\p{L}\p{N}]/u.test(all) ? parts : null
}

const VOWELS: [string, string][] = [
  ['ア', 'アカサタナハマヤラワガザダバパァャヮ'], ['イ', 'イキシチニヒミリギジヂビピィ'], ['ウ', 'ウクスツヌフムユルグズヅブプゥュヴ'],
  ['エ', 'エケセテネヘメレゲゼデベペェ'], ['オ', 'オコソトノホモヨロヲゴゾドボポォョ'],
]
const vowelOf = (c: string) => VOWELS.find(([, all]) => all.includes(c))?.[0] ?? ''

/** Kana as it sounds: がっこう and the engine's ガッコオ are the same. Drops its marks for the melody. */
export function sound(kana: string): string {
  let out = ''
  for (const raw of kana.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))) {
    if (!/[ァ-ヺー]/.test(raw)) continue
    const c = { ヂ: 'ジ', ヅ: 'ズ', ヲ: 'オ' }[raw] ?? raw
    const before = vowelOf(out.at(-1) ?? '')
    if (c === 'ー') out += before
    else if (c === 'ウ' && before === 'オ') out += 'オ'
    else if (c === 'イ' && before === 'エ') out += 'エ'
    else out += c
  }
  return out
}
