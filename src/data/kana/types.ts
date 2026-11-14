/** A single kana and every romaji spelling we accept for it. `romaji[0]` is the canonical one. */
export interface KanaEntry {
  kana: string
  romaji: string[]
}

/** A row of the kana chart, e.g. the か-row. */
export interface KanaRow {
  id: string
  entries: KanaEntry[]
}

/** A selectable block of rows, e.g. "Dakuten". */
export interface KanaGroup {
  id: string
  name: string
  rows: KanaRow[]
}

export type ScriptId = 'hiragana' | 'katakana'

export interface ScriptDef {
  id: ScriptId
  name: string
  nativeName: string
  groups: KanaGroup[]
}
