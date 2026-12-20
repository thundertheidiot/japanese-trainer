import { isKana, toHiragana } from './kana'

/** A piece of displayed text, optionally with a reading drawn above it. */
export interface Segment {
  text: string
  ruby?: string
}

const KANA_RUN = /([ぁ-ゖァ-ヺー]+)/u

/**
 * Split a word into kanji/kana runs and line the reading up against them,
 * so 食べ物/たべもの becomes 食[た]べ物[もの]. Falls back to one ruby over the whole word.
 */
export function alignFurigana(text: string, reading: string): Segment[] {
  const runs = text.split(KANA_RUN).filter(Boolean)
  const pattern = runs.map((r) => (isKana(r[0]) ? escape(toHiragana(r)) : '(.+?)')).join('')
  const m = new RegExp(`^${pattern}$`, 'u').exec(toHiragana(reading))
  if (!m) return [{ text, ruby: reading }]
  let g = 1
  return runs.map((r) => (isKana(r[0]) ? { text: r } : { text: r, ruby: m[g++] }))
}

/** Parse "お元気[げんき]ですか" markup: a non-kana run directly followed by [reading]. */
export function parseFurigana(src: string): { text: string; reading: string; segments: Segment[] } {
  const segments: Segment[] = []
  const re = /([^ぁ-ゖァ-ヺー[\]、。！？「」『』（）\s]+)\[([^\]]+)\]/gu
  let last = 0
  for (const m of src.matchAll(re)) {
    if (m.index > last) segments.push({ text: src.slice(last, m.index) })
    segments.push({ text: m[1], ruby: m[2] })
    last = m.index + m[0].length
  }
  if (last < src.length) segments.push({ text: src.slice(last) })
  return {
    text: segments.map((s) => s.text).join(''),
    reading: segments.map((s) => s.ruby ?? s.text).join(''),
    segments,
  }
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
