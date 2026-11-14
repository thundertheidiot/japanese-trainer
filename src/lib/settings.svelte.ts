import { SCRIPTS } from '../data/kana'
import type { VocabKind } from '../data/vocab/types'
import { persisted } from './persisted.svelte'
import { rowKey } from './quiz/selection'

export interface VocabSettings {
  /** Kana rows the words may use (same keys as the kana selection). */
  selection: string[]
  kinds: Record<VocabKind, boolean>
  includeKanji: boolean
  showFurigana: boolean
  /** Allow っ and ー, which aren't rows of their own. */
  allowSpecial: boolean
  /** Only the N most common dictionary entries; 0 = all. Curated phrases are always in. */
  topN: number
  /** Min / max length in kana units; 0 = no limit. */
  minLength: number
  maxLength: number
  /** Items per round; 0 = all matching. */
  count: number
}

export interface Settings {
  sourceId: string
  /** Selected kana rows for the kana source (see lib/quiz/selection.ts). */
  selection: string[]
  vocab: VocabSettings
  modeId: string
  showScriptLabel: boolean
  /** Per-mode option values, keyed by mode id then option key. */
  modeOptions: Record<string, Record<string, boolean>>
}

const allHiragana = SCRIPTS[0].groups.flatMap((g) => g.rows.map((r) => rowKey('hiragana', g.id, r.id)))

export const settings = persisted<Settings>('kana-quiz:settings:v1', {
  sourceId: 'kana',
  selection: ['hiragana:main:a'],
  vocab: {
    selection: allHiragana,
    kinds: { word: true, expression: false, phrase: true },
    includeKanji: true,
    showFurigana: true,
    allowSpecial: true,
    topN: 2500,
    minLength: 0,
    maxLength: 0,
    count: 20,
  },
  modeId: 'single',
  showScriptLabel: false,
  modeOptions: {},
})
