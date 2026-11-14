import { hiraganaGroups } from './hiragana'
import { katakanaGroups } from './katakana'
import type { ScriptDef, ScriptId } from './types'

export * from './types'

/** Every script the app can quiz on. Add a new ScriptDef here to expose it in the UI. */
export const SCRIPTS: ScriptDef[] = [
  { id: 'hiragana', name: 'Hiragana', nativeName: 'ひらがな', groups: hiraganaGroups },
  { id: 'katakana', name: 'Katakana', nativeName: 'カタカナ', groups: katakanaGroups },
]

export function getScript(id: ScriptId): ScriptDef {
  return SCRIPTS.find((s) => s.id === id)!
}
