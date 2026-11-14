import { persisted } from './persisted.svelte'

export interface Settings {
  /** Selected row keys (see lib/quiz/selection.ts). */
  selection: string[]
  modeId: string
  showScriptLabel: boolean
  /** Per-mode option values, keyed by mode id then option key. */
  modeOptions: Record<string, Record<string, boolean>>
}

export const settings = persisted<Settings>('kana-quiz:settings:v1', {
  selection: ['hiragana:main:a'],
  modeId: 'single',
  showScriptLabel: false,
  modeOptions: {},
})
