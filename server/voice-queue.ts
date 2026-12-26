/** Something being heard, or that somebody waits for; what will probably be next; and what may be wanted some time today. */
export type Urgency = 'now' | 'soon' | 'later'
const ORDER: Record<Urgency, number> = { now: 0, soon: 1, later: 2 }

/** Nobody was waiting for it any more. */
export class Abandoned extends Error {}

interface Asker {
  who: string
  urgency: Urgency
}
interface Job<T> {
  askers: Set<Asker>
  work: () => Promise<T>
  started: boolean
  done: Promise<T>
  resolve: (value: T) => void
  reject: (e: unknown) => void
}

export interface Asked<T> {
  done: Promise<T>
  /** Not needed any more. What nobody needs isn't made, unless it was started. */
  leave: () => void
}

/**
 * Decides what the one engine does next. The most urgent goes first. Among equals people take turns, so somebody with thirty
 * things waiting doesn't hold up somebody with one. What is made ahead waits until it has been quiet for a moment, as
 * whatever has started has to be finished first.
 */
export class VoiceQueue<T> {
  #jobs = new Map<string, Job<T>>()
  /** When each person last had a turn, counted in turns. */
  #served = new Map<string, number>()
  #turns = 0
  #busy = false
  #quiet: number
  #lastWanted = -Infinity
  #timer: NodeJS.Timeout | undefined

  constructor(quiet: number) {
    this.#quiet = quiet
  }

  /** Asking for the same `key` as somebody else makes it once, as soon as the more urgent of them needs it. */
  ask(key: string, who: string, urgency: Urgency, work: () => Promise<T>): Asked<T> {
    let job = this.#jobs.get(key)
    if (!job) {
      let resolve!: Job<T>['resolve']
      let reject!: Job<T>['reject']
      const done = new Promise<T>((a, b) => ([resolve, reject] = [a, b]))
      // Whoever still waits for it hears of a failure; there may be nobody.
      done.catch(() => {})
      this.#jobs.set(key, (job = { askers: new Set(), work, started: false, done, resolve, reject }))
    }
    const mine = job
    const asker = { who, urgency }
    mine.askers.add(asker)
    if (urgency !== 'later') this.#lastWanted = Date.now()
    this.#next()
    return { done: mine.done, leave: () => this.#leave(key, mine, asker) }
  }

  /** Somebody who asked for this in advance needs it now. */
  hurry(key: string, who: string): void {
    for (const a of this.#jobs.get(key)?.askers ?? []) if (a.who === who) a.urgency = 'now'
    this.#lastWanted = Date.now()
    this.#next()
  }

  /** How much somebody has waiting. */
  waiting(who: string, urgency?: Urgency): number {
    let n = 0
    for (const job of this.#jobs.values()) if (!job.started) for (const a of job.askers) if (a.who === who && (!urgency || a.urgency === urgency)) n++
    return n
  }

  /** Gives up on everything that was only to be made ahead. */
  dropLater(): void {
    for (const [key, job] of [...this.#jobs]) for (const a of [...job.askers]) if (a.urgency === 'later') this.#leave(key, job, a)
  }

  #leave(key: string, job: Job<T>, asker: Asker): void {
    job.askers.delete(asker)
    if (job.started || job.askers.size || this.#jobs.get(key) !== job) return
    this.#jobs.delete(key)
    job.reject(new Abandoned('Not needed any more'))
  }

  #next(): void {
    if (this.#busy) return
    clearTimeout(this.#timer)
    let best: { key: string; job: Job<T>; asker: Asker } | null = null
    // In the order they were asked for, so the first of equals stays.
    for (const [key, job] of this.#jobs) for (const asker of job.askers) if (!best || this.#before(asker, best.asker)) best = { key, job, asker }
    if (!best) return
    const left = this.#lastWanted + this.#quiet - Date.now()
    if (best.asker.urgency === 'later' && left > 0) {
      this.#timer = setTimeout(() => this.#next(), left)
      this.#timer.unref()
      return
    }
    void this.#run(best.key, best.job, best.asker)
  }

  #before(a: Asker, b: Asker): boolean {
    const served = (x: Asker) => this.#served.get(x.who) ?? 0
    return ORDER[a.urgency] - ORDER[b.urgency] < 0 || (a.urgency === b.urgency && served(a) < served(b))
  }

  async #run(key: string, job: Job<T>, { who, urgency }: Asker): Promise<void> {
    this.#busy = true
    job.started = true
    this.#served.set(who, ++this.#turns)
    try {
      job.resolve(await job.work())
    } catch (e) {
      job.reject(e)
    }
    this.#jobs.delete(key)
    this.#busy = false
    if (urgency !== 'later') this.#lastWanted = Date.now()
    this.#next()
  }
}
