import { chmod, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Anything that can put a complete copy of itself in a new file. */
export interface Copied {
  copyTo(path: string): Promise<unknown>
}

/** Days to keep. A mistake may take a while to notice. */
const KEEP = 14
const EVERY = 60 * 60 * 1000
const NAME = /^trainer-\d{4}-\d{2}-\d{2}\.db$/
const PART = /^trainer-\d{4}-\d{2}-\d{2}\.db\.part(-journal|-wal|-shm)?$/

/** Copies the database once a day (UTC) and drops the oldest copies. Returns the new copy, or null when there is one already. */
export async function backUp(store: Copied, dir: string, now = Date.now(), keep = KEEP): Promise<string | null> {
  // It holds everything about the learner.
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, `trainer-${new Date(now).toISOString().slice(0, 10)}.db`)
  const isNew = !(await stat(path).catch(() => null))
  // Renamed into place, so a copy that broke off doesn't count as one. Those are cleared away here, whatever day they are from.
  for (const name of await readdir(dir)) if (PART.test(name)) await rm(join(dir, name), { force: true })
  if (isNew) {
    const part = `${path}.part`
    await store.copyTo(part)
    await chmod(part, 0o600)
    await rename(part, path)
  }
  const copies = (await readdir(dir)).filter((name) => NAME.test(name)).sort()
  for (const name of copies.slice(0, -keep)) await rm(join(dir, name), { force: true })
  return isNew ? path : null
}

/**
 * Backs up everything there is, each in a directory of its own, now and then every day. A failure, also to `open` one, is logged and
 * tried again an hour later; the others and the trainer go on.
 */
export function keepBackups(all: () => { open: () => Copied; dir: string }[]): void {
  let running = false
  const run = async () => {
    if (running) return
    running = true
    try {
      for (const { open, dir } of all())
        try {
          await backUp(open(), dir)
        } catch (e) {
          console.error(`backup in ${dir} failed:`, e)
        }
    } catch (e) {
      console.error('backup failed:', e)
    } finally {
      running = false
    }
  }
  void run()
  setInterval(run, EVERY).unref()
}
