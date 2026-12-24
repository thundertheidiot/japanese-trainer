import { studyDay } from './schedule.ts'
import type { Store } from './store.ts'
import type { DayDone } from './types.ts'

const SETTING = 'today-done'
const DAY = 24 * 60 * 60 * 1000

/** Adds the steps a device finished to the others of that day, and returns them all. Only today's are kept. */
export function addDone(store: Store, { day, done }: DayDone, now = Date.now()): DayDone {
  const kept = store.setting<DayDone>(SETTING)
  const same = kept?.day === day ? kept.done : []
  const all = { day, done: [...new Set([...same, ...done])] }
  // Devices may be in another time zone, or have sent this late. A clock that is far off mustn't put an end to the real days.
  const near = [-DAY, 0, DAY].some((d) => studyDay(now + d) === day)
  if (near && (!kept || kept.day <= day) && all.done.length > same.length) store.setSetting(SETTING, all)
  return all
}
