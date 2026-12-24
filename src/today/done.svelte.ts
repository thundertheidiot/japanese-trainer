import type { DayDone } from '../../server/types'
import { persisted } from '../lib/persisted.svelte'
import { sendDone, server, serverReady } from '../lib/server.svelte'
import type { SessionStep } from './session'
import { studyDay } from './today'

export type Step = SessionStep | 'story'

/** What was finished today, on any device once the server has been asked. */
const progress = persisted<{ day: string; done: string[] }>('japanese:today:v1', { day: '', done: [] })

export const doneToday = (step: Step, day = studyDay()): boolean => progress.day === day && progress.done.includes(step)
/** Whether the day's session, rather than just the story, was begun. */
export const begunToday = (day = studyDay()): boolean => progress.day === day && progress.done.some((s) => s !== 'story')

function add({ day, done }: DayDone) {
  if (progress.day !== day) Object.assign(progress, { day, done: [] })
  for (const step of done) if (!progress.done.includes(step)) progress.done.push(step)
}

export function markDone(step: Step): void {
  add({ day: studyDay(), done: [step] })
  void syncDone()
}

/** Tells the server what was done here and takes over what was done elsewhere. Without a connection, the next time does. */
export async function syncDone(): Promise<void> {
  await serverReady
  if (!server.online || server.loginNeeded) return
  const day = studyDay()
  const all = await sendDone({ day, done: progress.day === day ? $state.snapshot(progress.done) : [] }).catch(() => null)
  // The day may have ended meanwhile.
  if (all?.day === day && day === studyDay()) add(all)
}
