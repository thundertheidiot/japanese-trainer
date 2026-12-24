import { SCRIPTS } from '../../data/kana'
import { isKana } from './kana'

/**
 * Romaji for every kana unit in the chart data (single kana and combos like きゃ / ファ).
 * Words can only be quizzed if they tokenize into these units, so the chart data stays the
 * single source of truth for both modes.
 */
const UNITS = new Map<string, string[]>()
for (const s of SCRIPTS) for (const g of s.groups) for (const r of g.rows) for (const e of r.entries) UNITS.set(e.kana, e.romaji)

export const SOKUON = new Set(['っ', 'ッ'])
export const CHOON = 'ー'
/** Characters in a reading that are not typed. */
const IGNORED = /[\s、。！？!?・〜～「」『』（）()…]/u

/** Split a kana reading into chart units, っ and ー. Returns null if it contains anything else. */
export function tokenize(reading: string): string[] | null {
  const chars = [...reading]
  const out: string[] = []
  for (let i = 0; i < chars.length; ) {
    const c = chars[i]
    if (IGNORED.test(c)) {
      i++
      continue
    }
    const pair = c + (chars[i + 1] ?? '')
    if (chars[i + 1] && UNITS.has(pair)) {
      out.push(pair)
      i += 2
    } else if (UNITS.has(c) || SOKUON.has(c) || c === CHOON) {
      out.push(c)
      i++
    } else {
      return null
    }
  }
  return out
}

export interface CompiledReading {
  /** Matches any accepted romaji spelling of the whole reading (input must be normalized). */
  pattern: RegExp
  /** Wāpuro-style spelling shown as the answer, e.g. "toukyou". */
  canonical: string
  /** Accepted spellings per kana unit, in order; `pattern` is these concatenated. */
  parts: string[][]
}

export interface CompileOptions {
  /** Accept は as "wa" and へ as "e" (particles in phrases). */
  lenientParticles?: boolean
}

function altsFor(token: string, next: string | undefined, opts: CompileOptions): string[] | null {
  if (token === 'ん' || token === 'ン') {
    // Before a vowel or y, a bare "n" would read as な/にゃ etc., so require nn or n'.
    const following = next ? UNITS.get(next)?.[0] : undefined
    return following && /^[aiueoy]/.test(following) ? ["n'", 'nn'] : ['n', 'nn', "n'"]
  }
  const base = UNITS.get(token)
  if (!base) return null
  const alts = [...base]
  if (opts.lenientParticles && token === 'は') alts.push('wa')
  if (opts.lenientParticles && token === 'へ') alts.push('e')
  return alts
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function compileReading(reading: string, opts: CompileOptions = {}): CompiledReading | null {
  const tokens = tokenize(reading)
  if (!tokens?.length) return null
  const parts: string[][] = []

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (SOKUON.has(t)) {
      // Small tsu doubles the next consonant: っか → kka, っち → tchi / cchi.
      const next = tokens[i + 1]
      const alts = next && !SOKUON.has(next) && next !== CHOON ? altsFor(next, tokens[i + 2], opts) : null
      if (!alts || alts.some((a) => /^[aiueon]/.test(a))) return null
      parts.push(alts.flatMap((a) => (a.startsWith('ch') ? ['t' + a, 'c' + a] : [a[0] + a])))
      i++
    } else if (t === CHOON) {
      // Long-vowel mark repeats the previous vowel: コーヒー → koohii (or ko-hi-).
      const v = parts.at(-1)?.[0].at(-1)
      if (!v || !'aiueo'.includes(v)) return null
      parts.push([v, '-'])
    } else {
      const alts = altsFor(t, tokens[i + 1], opts)
      if (!alts) return null
      parts.push(alts)
    }
  }

  return {
    pattern: new RegExp('^' + parts.map((p) => `(?:${p.map(escape).join('|')})`).join('') + '$'),
    canonical: parts.map((p) => p[0]).join(''),
    parts,
  }
}

/** Typed kana as romaji, so it's graded and compared like the rest. Anything else stays as typed. */
export function kanaToRomaji(typed: string): string {
  return [...typed].some(isKana) ? (compileReading(typed)?.canonical ?? typed) : typed
}
