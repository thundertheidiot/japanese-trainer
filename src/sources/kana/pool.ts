import { SCRIPTS } from '../../data/kana'
import { rowKey } from '../../lib/quiz/selection'
import type { QuizItem } from '../../lib/quiz/types'

/** Expand a row selection into quiz items, in chart order. */
export function buildKanaPool(selection: Iterable<string>): QuizItem[] {
  const selected = new Set(selection)
  const pool: QuizItem[] = []
  for (const script of SCRIPTS)
    for (const group of script.groups)
      for (const row of group.rows) {
        if (!selected.has(rowKey(script.id, group.id, row.id))) continue
        for (const e of row.entries)
          pool.push({ id: `${script.id}:${e.kana}`, prompt: e.kana, answers: e.romaji, script: script.id })
      }
  return pool
}
