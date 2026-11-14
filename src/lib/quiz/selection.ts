import { SCRIPTS, type ScriptId } from '../../data/kana'
import type { QuizItem } from './types'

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

/** Expand a row selection into quiz items, in chart order. */
export function buildPool(selection: Iterable<string>): QuizItem[] {
  const selected = new Set(selection)
  const pool: QuizItem[] = []
  for (const script of SCRIPTS)
    for (const group of script.groups)
      for (const row of group.rows) {
        const key = rowKey(script.id, group.id, row.id)
        if (!selected.has(key)) continue
        for (const e of row.entries)
          pool.push({ id: `${script.id}:${e.kana}`, kana: e.kana, answers: e.romaji, script: script.id, rowKey: key })
      }
  return pool
}
