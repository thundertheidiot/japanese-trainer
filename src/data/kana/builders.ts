import type { KanaEntry, KanaGroup, KanaRow } from './types'

/**
 * Compact row syntax: `row('sa', 'さ sa', 'し shi|si', ...)`.
 * Each spec is "<kana> <romaji>[|alternate...]".
 */
export function row(id: string, ...specs: string[]): KanaRow {
  return {
    id,
    entries: specs.map((spec): KanaEntry => {
      const [kana, romaji] = spec.trim().split(/\s+/)
      return { kana, romaji: romaji.split('|') }
    }),
  }
}

export function group(id: string, name: string, rows: KanaRow[]): KanaGroup {
  return { id, name, rows }
}

/** Shift hiragana codepoints into the katakana block (ぁ–ゖ → ァ–ヶ). */
export function toKatakana(text: string): string {
  return [...text]
    .map((c) => {
      const cp = c.codePointAt(0)!
      return cp >= 0x3041 && cp <= 0x3096 ? String.fromCodePoint(cp + 0x60) : c
    })
    .join('')
}

export function mapGroupKana(g: KanaGroup, fn: (kana: string) => string): KanaGroup {
  return {
    ...g,
    rows: g.rows.map((r) => ({ ...r, entries: r.entries.map((e) => ({ ...e, kana: fn(e.kana) })) })),
  }
}
