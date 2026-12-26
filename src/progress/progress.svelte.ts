import type { Badge, ProgressState } from '../../server/types'
import { persisted } from '../lib/persisted.svelte'
import { onSynced, progressApi, server, serverReady } from '../lib/server.svelte'

/** What was earned since the last look. */
export interface Gain {
  xp: number
  quests: string[]
  badges: Badge[]
  goal: boolean
  /** Levels are celebrated separately. */
  level: number | null
}

export const progress = $state({
  now: null as ProgressState | null,
  /** Shown for a moment. */
  gain: null as Gain | null,
  /** Shown until it's closed. */
  levelUp: null as { level: number; first: boolean } | null,
})

/** What this device has shown already, so reviews done elsewhere are news here. */
const shown = persisted('japanese:progress:v1', { xp: -1, level: 0, day: '', goal: false, quests: [] as string[], badges: [] as string[] })

/** Compares with what was shown before, and remembers it as shown. */
export function gainSince(last: { xp: number; level: number; day: string; goal: boolean; quests: string[]; badges: string[] }, now: ProgressState): Gain {
  const sameDay = last.day === now.today.day
  const goal = now.today.xp >= now.today.goal
  const done = now.quests.filter((q) => q.done >= q.goal)
  const earned = now.badges.filter((b) => b.earned)
  const gain: Gain = {
    xp: last.xp < 0 ? 0 : Math.max(0, now.xp - last.xp),
    quests: done.filter((q) => !sameDay || !last.quests.includes(q.id)).map((q) => q.text),
    badges: earned.filter((b) => !last.badges.includes(b.id)),
    goal: goal && !(sameDay && last.goal),
    level: now.level > last.level ? now.level : null,
  }
  Object.assign(last, { xp: now.xp, level: now.level, day: now.today.day, goal, quests: done.map((q) => q.id), badges: earned.map((b) => b.id) })
  return gain
}

const SHOW_MS = 4500
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0

/** Fetches the latest and shows what's new. Without a server there's nothing to count. */
export async function refreshProgress(reviewed = false): Promise<void> {
  await serverReady
  if (!server.online || server.loginNeeded) return
  const mine = ++asked
  const now = await progressApi.state(reviewed).catch(() => null)
  if (!now || mine !== asked) return
  const first = shown.xp < 0
  const gain = gainSince(shown, now)
  progress.now = now
  // Somebody new starts at level 1 without having done anything for it.
  if (gain.level && (now.xp || !first)) progress.levelUp = { level: gain.level, first }
  // The very first time everything is new: one greeting is enough.
  if (first || !(gain.xp || gain.quests.length || gain.badges.length || gain.goal)) return
  progress.gain = gain
  clearTimeout(timer)
  timer = setTimeout(() => (progress.gain = null), SHOW_MS)
}
onSynced.add(() => void refreshProgress())

export async function setGoal(goal: number): Promise<void> {
  await progressApi.goal(goal)
  await refreshProgress()
}
