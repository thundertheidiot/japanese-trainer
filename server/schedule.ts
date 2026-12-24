import type { ItemStat } from './types.ts'

const DAY = 24 * 60 * 60 * 1000
/** Days until the next review after reaching box N (index = box). */
const INTERVAL_DAYS = [0, 1, 2, 4, 8, 16, 32, 64, 128]
const MAX_BOX = INTERVAL_DAYS.length - 1
/** Boxes at or above this (a week or more between reviews) count as known. */
export const KNOWN_BOX = 4

/** Boxes count up to "known" in each skill; a flower takes nearly three known skills, whichever they are. */
const STAGES = [2, 4, 7, 10]
/** Kana are only ever read, so reading alone makes them bloom. */
export const growth = (id: string, box: number): number => Math.min(box, KNOWN_BOX) * (/^(hira|kata)/.test(id) ? 3 : 1)
/** 0 seed, 1 sprout, 2 leaves, 3 bud, 4 in bloom, from the `growth` of all skills together. */
export const stageOf = (points: number): number => STAGES.filter((n) => points >= n).length

/** What an answer shows you can do with an item. Each skill has a schedule of its own. */
export type Skill = 'reading' | 'meaning' | 'listening' | 'production'
/** Production is coming up with the Japanese for the English. */
export const SKILLS: Skill[] = ['reading', 'meaning', 'listening', 'production']

/** History id of an item's skill: "anki:1" for reading, "anki:1#meaning" for the others. */
export const skillId = (id: string, skill: Skill): string => (skill === 'reading' ? id : `${id}#${skill}`)

export function splitSkill(id: string): { id: string; skill: Skill } {
  const m = /^(.+)#(meaning|listening|production)$/.exec(id)
  return m ? { id: m[1], skill: m[2] as Skill } : { id, skill: 'reading' }
}

/** Study day, changing at 4am like Anki's default. */
export function studyDay(now = Date.now()): string {
  const d = new Date(now)
  // By the clock, not by subtracting hours: some nights have 23 or 25.
  if (d.getHours() < 4) d.setDate(d.getDate() - 1)
  // By hand, as formatting dates is slow and some pages do this for every answer ever given.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** An item's schedule after an answer. Shared by the app and the server, so both come to the same result. */
export function afterAnswer(before: ItemStat | null | undefined, correct: boolean, at: number): ItemStat {
  const s = before ? { ...before } : { box: 0, due: 0, seen: 0, misses: 0, last: 0 }
  s.seen++
  if (!correct) s.misses++
  // An answer from a device that was offline arrives after newer ones: count it, but leave the schedule.
  if (at < s.last) return s
  s.last = at
  if (!correct) {
    s.box = Math.max(0, s.box - 2)
    s.due = at
  } else if (s.due <= at) {
    // Reviewing early (not yet due) doesn't stretch the interval further.
    s.box = Math.min(s.box + 1, MAX_BOX)
    s.due = at + INTERVAL_DAYS[s.box] * DAY
  }
  return s
}
