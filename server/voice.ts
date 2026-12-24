import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { VoiceCharacter, VoicePart, VoiceRequest } from './types.ts'
import { cleanTone } from './voice-cast.ts'

export class VoiceError extends Error {}

const MAX_CHARS = 300
const MAX_PARTS = 120
/** Room for some 3,000 sentences; the ones not heard for longest go first. */
const MAX_BYTES = 300 * 1024 * 1024
const PRUNE_EVERY = 50
const TIMEOUT_MS = 60_000
/** The engine restarts when it has loaded too many voices, which takes a few seconds. */
const RETRY_MS = [1000, 2000, 4000]

interface Query {
  kana: string
  [setting: string]: unknown
}

/** Speaks through a VOICEVOX engine, and keeps what was said, as saying it takes a second or two. */
export class Voice {
  #url: string
  #dir: string
  #retry: number[]
  #voices: VoiceCharacter[] | null = null
  /** Being made right now, so asking twice makes it once. */
  #making = new Map<string, Promise<Buffer>>()
  /** One at a time: the machine has other things to do as well. */
  #last: Promise<unknown> = Promise.resolve()
  #made = 0

  constructor(url: string, dir: string, retry = RETRY_MS) {
    this.#url = url.replace(/\/+$/, '')
    this.#dir = dir
    this.#retry = retry
  }

  /** Voices that can talk; some only sing. */
  async voices(): Promise<VoiceCharacter[]> {
    if (this.#voices) return this.#voices
    const all = (await (await this.#call('GET', '/speakers')).json()) as { name: string; styles: { id: number; name: string; type?: string }[] }[]
    const voices = all
      .map((v) => ({ name: v.name, styles: v.styles.filter((s) => (s.type ?? 'talk') === 'talk').map(({ id, name }) => ({ id, name })) }))
      .filter((v) => v.styles.length)
    return (this.#voices = voices)
  }

  async has(style: unknown): Promise<boolean> {
    return (await this.voices()).some((v) => v.styles.some((s) => s.id === style))
  }

  /** A WAV of the text, or null when the request makes no sense. */
  async speak(raw: Partial<VoiceRequest>): Promise<Buffer | null> {
    const parts = cleanParts(raw.parts)
    if (!parts) return null
    const tone = cleanTone(raw)
    const style = Number(raw.style)
    const key = createHash('sha256').update(JSON.stringify([1, parts, style, tone.speed, tone.pitch, tone.intonation, tone.pause])).digest('hex')
    const path = join(this.#dir, `${key}.wav`)
    try {
      const data = await readFile(path)
      const now = new Date()
      await utimes(path, now, now)
      return data
    } catch {
      /* not said yet */
    }
    if (!(await this.has(raw.style))) return null
    let job = this.#making.get(key)
    if (!job) {
      job = this.#inTurn(async () => {
        const query = await this.#read(parts, style)
        Object.assign(query, { speedScale: tone.speed, pitchScale: tone.pitch, intonationScale: tone.intonation, pauseLengthScale: tone.pause })
        const data = Buffer.from(await (await this.#call('POST', `/synthesis?speaker=${style}`, query)).arrayBuffer())
        // Speaking matters more than keeping it, as when the disk is full.
        await this.#keep(path, data).catch((e) => console.error(e))
        return data
      }).finally(() => this.#making.delete(key))
      this.#making.set(key, job)
    }
    return job
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.#last.then(work)
    this.#last = mine.catch(() => {})
    return mine
  }

  /**
   * How to say it. The engine reads kanji by itself, with the right melody, but sometimes picks another
   * reading than the furigana (方, 一日). Only those words are given to it in kana.
   */
  async #read(parts: VoicePart[], style: number): Promise<Query> {
    const ask = async (p: VoicePart[]) =>
      (await (await this.#call('POST', `/audio_query?speaker=${style}&text=${encodeURIComponent(p.map((x) => x.text).join(''))}`)).json()) as Query
    let said = parts
    let query = await ask(said)
    for (const [i, part] of parts.entries()) {
      if (!part.ruby || sound(query.kana).includes(sound(part.ruby))) continue
      const inKana = said.with(i, { text: part.ruby })
      const other = await ask(inKana)
      // は in kana may be taken for the particle, "wa"; then the kanji was the better guess.
      if (sound(other.kana).includes(sound(part.ruby))) [said, query] = [inKana, other]
    }
    return query
  }

  async #call(method: string, path: string, body?: unknown): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await fetch(this.#url + path, {
          method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS),
        })
      } catch (e) {
        if (attempt >= this.#retry.length || (e as Error).name === 'TimeoutError') throw new VoiceError("The trainer's server can't reach VOICEVOX. Is it running?")
        await new Promise((r) => setTimeout(r, this.#retry[attempt]))
        continue
      }
      if (!res.ok) throw new VoiceError(`VOICEVOX answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
      return res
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
