import type { ScriptId } from '../../data/kana'

/** Selection keys look like "hiragana:main:ka". */
export function rowKey(script: ScriptId, groupId: string, rowId: string): string {
  return `${script}:${groupId}:${rowId}`
}

/** If every key is selected, deselect them all; otherwise select them all. */
export function toggleKeys(selection: string[], keys: string[]): string[] {
  const set = new Set(selection)
  const allOn = keys.every((k) => set.has(k))
  for (const k of keys) allOn ? set.delete(k) : set.add(k)
  return [...set]
}
