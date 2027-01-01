import type { ItemStat } from '../../server/types'

/** What a short round should be about, at most `max`: the shakiest of the `open` points that are due, then new ones if there is room. Nothing while none is due. */
export function weakest(open: string[], stat: (point: string) => ItemStat | undefined, max: number, now = Date.now()): string[] {
  const due = open.flatMap((id) => {
    const s = stat(id)
    return s?.seen && s.due <= now ? [{ id, s }] : []
  })
  if (!due.length) return []
  due.sort((a, b) => a.s.box - b.s.box || b.s.misses / b.s.seen - a.s.misses / a.s.seen)
  return [...due.map((d) => d.id), ...open.filter((id) => !stat(id)?.seen)].slice(0, max)
}
