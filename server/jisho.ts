import type { JishoPage, JishoWord } from './types.ts'

/** Searches jisho.org, whose API answers other servers but not other pages. It takes Japanese in any form, romaji, English, and tags like #jlpt-n5. */

const URL_WORDS = 'https://jisho.org/api/v1/search/words'
/** It refuses programs that don't say what they are. */
const HEADERS = { 'user-agent': 'japanese-trainer (+https://github.com/thundertheidiot/japanese-trainer)' }
const TIMEOUT = 10_000
/** Searches kept in memory. Entries hardly ever change. */
const KEPT = 500
/** The least a full page has; some have more. */
const FULL = 10
const WIKIPEDIA = 'Wikipedia definition'

export class JishoError extends Error {}

/** What is used of a reply. */
interface Raw {
  data: {
    slug: string
    is_common?: boolean
    jlpt?: string[]
    japanese: { word?: string; reading?: string }[]
    senses: { english_definitions: string[]; parts_of_speech: string[]; tags?: string[]; info?: string[]; see_also?: string[] }[]
  }[]
}

export function readWords({ data }: Raw): JishoWord[] {
  return data.map((w) => {
    // It says the same again, in other words. Names may have nothing else.
    const own = w.senses.filter((s) => !s.parts_of_speech.includes(WIKIPEDIA))
    return {
      slug: w.slug,
      common: !!w.is_common,
      // A word can be on several lists. The easiest is when you'd learn it.
      jlpt: Math.max(0, ...(w.jlpt ?? []).map((l) => Number(/\d/.exec(l)?.[0] ?? 0))),
      forms: w.japanese.map((j) => (j.word && j.reading && j.word !== j.reading ? { text: j.word, reading: j.reading } : { text: j.word ?? j.reading ?? w.slug })),
      senses: (own.length ? own : w.senses).map((s) => ({
        meaning: s.english_definitions.join('; '),
        kind: s.parts_of_speech.join(', '),
        notes: [...(s.tags ?? []), ...(s.info ?? [])],
        see: s.see_also ?? [],
      })),
    }
  })
}

export class Jisho {
  readonly #url: string
  readonly #kept = new Map<string, JishoPage>()

  constructor(url = URL_WORDS) {
    this.#url = url
  }

  async search(keyword: string, page = 1): Promise<JishoPage> {
    const key = `${page} ${keyword}`
    const found = this.#kept.get(key) ?? (await this.#ask(keyword, page))
    // Last again, so what goes first is what wasn't asked for in the longest time.
    this.#kept.delete(key)
    this.#kept.set(key, found)
    if (this.#kept.size > KEPT) this.#kept.delete(this.#kept.keys().next().value!)
    return found
  }

  async #ask(keyword: string, page: number): Promise<JishoPage> {
    let res: Response
    let words: JishoWord[]
    try {
      res = await fetch(`${this.#url}?${new URLSearchParams({ keyword, page: String(page) })}`, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT) })
    } catch {
      throw new JishoError("Can't reach Jisho.")
    }
    if (!res.ok) throw new JishoError(`Jisho answered ${res.status}.`)
    try {
      words = readWords((await res.json()) as Raw)
    } catch {
      throw new JishoError("Can't read Jisho's answer.")
    }
    return { words, more: words.length >= FULL }
  }
}
