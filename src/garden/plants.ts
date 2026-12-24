import { growth, SKILLS, skillId, stageOf } from '../../server/schedule'
import { history } from '../lib/history.svelte'

/** How far a word has grown, by the answers this browser knows of. `id` is without the skill. */
export const stageById = (id: string): number => stageOf(SKILLS.reduce((n, s) => n + growth(id, history[skillId(id, s)]?.box ?? 0), 0))

/** How much of a drawing is empty above the plant, by stage, of its height of 1. Rows use it to be only as tall as what grows in them. */
export const BARE = [76, 50, 32, 0, 0].map((y) => y / 92)

const DAYS: Record<string, number> = { d: 1, mo: 30, y: 365 }

/** How far an Anki card has grown, by how long Anki would wait after "Good", e.g. "<10m", "4d" or "1.2mo". */
export function stageOfInterval(text = ''): number {
  const [, n, unit] = /([\d.,]+)\D*?(mo|[smhdy])/.exec(text) ?? []
  const days = Number(n?.replace(',', '.')) * (DAYS[unit] ?? 0)
  return !days ? 1 : days < 7 ? 2 : days < 30 ? 3 : 4
}

/** The same small number for the same word every time, so its plant always looks the same. */
export function seedOf(text: string): number {
  let n = 7
  for (const c of text) n = (n * 31 + c.codePointAt(0)!) % 100_003
  return n
}
