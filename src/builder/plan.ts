import type { ItemStat } from '../../server/types'
import type { Check } from './check'
import { FRAMES } from './frames'
import { JOBS } from './jobs'
import { ALWAYS, makeSentence, type Sentence, type Wish } from './make'
import { NOUNS } from './words'

/** In the order they are brought in, by how much can be said with them. */
export const ORDER = ['wa', 'o', 'ni-goal', 'de-place', 'ni-person', 'to-with', 'ni-place', 'ga', 'no', 'ni-time', 'de-means', 'ga-suki', 'mo', 'kara-from', 'made', 'to-and', 'naru']

/** What can be practiced. The pairs are uses that are easily mixed up, side by side. */
export const FOCUS: { id: string; label: string; points: string[] | null }[] = [
  { id: 'next', label: 'Step by step', points: null },
  { id: 'all', label: 'Everything', points: ORDER.filter((p) => p !== ALWAYS) },
  { id: 'o-ni', label: 'を or に', points: ['o', 'ni-person', 'ni-goal'] },
  { id: 'ni-de', label: 'に or で', points: ['ni-place', 'de-place', 'ni-goal', 'de-means'] },
  { id: 'wa-ga', label: 'は or が', points: ['ga', 'wa', 'ga-suki'] },
  { id: 'ni', label: 'All uses of に', points: ['ni-goal', 'ni-place', 'ni-person', 'ni-time'] },
  { id: 'to-no', label: 'と, の and も', points: ['to-with', 'no', 'to-and', 'mo'] },
  { id: 'kara', label: 'から and まで', points: ['kara-from', 'made'] },
]

/** There from the start: enough for real sentences, and を, に and で to choose between. */
const FIRST = 4
/** Points brought in per round after that, fewer while others go wrong. */
const NEW = 2

/** Points far enough along to be asked, given the schedule of each. */
export function openPoints(stat: (point: string) => ItemStat | undefined): string[] {
  const met = ORDER.filter((p) => stat(p)?.seen)
  const shaky = met.filter((p) => stat(p)!.box === 0).length
  const room = Math.max(FIRST - met.length, NEW - shaky, 0)
  const next = ORDER.filter((p) => !met.includes(p)).slice(0, room)
  return ORDER.filter((p) => met.includes(p) || next.includes(p))
}

/** Points where some verb has this noun with this particle. */
function usesWith(noun: string, particle: string): string[] {
  const tags = NOUNS.find((n) => n.id === noun)?.tags ?? []
  const slots = FRAMES.flatMap((f) => f.slots).filter((s) => JOBS[s.job].particle === particle && s.of.split(' ').some((t) => tags.includes(t)))
  return [...new Set(slots.map((s) => JOBS[s.job].point))]
}

/** Chooses what each sentence of a round is about, and answers mistakes with the same rule in another sentence. */
export class Plan {
  readonly open: ReadonlySet<string>
  readonly targets: string[]
  /** Sentences so far. */
  readonly made: Sentence[] = []
  #queue: { target: string; noun?: string }[] = []
  #asked = new Map<string, number>()
  readonly #stat: (point: string) => ItemStat | undefined
  readonly #known: Wish['known']
  readonly #random: () => number

  constructor(focus: string, stat: (point: string) => ItemStat | undefined, known: Wish['known'], random: () => number = Math.random) {
    const points = FOCUS.find((f) => f.id === focus)?.points ?? null
    const open = points ?? openPoints(stat)
    this.targets = open.filter((p) => points || p !== ALWAYS)
    // Sentences need a topic and mostly an object, whatever they are for.
    this.open = new Set([ALWAYS, 'o', ...open])
    this.#stat = stat
    this.#known = known
    this.#random = random
  }

  next(now = Date.now()): Sentence {
    const queued = this.#queue.shift()
    const last = this.made.at(-1)
    // Now and then the last noun again with another particle: it isn't the noun that decides.
    const noun = queued?.noun ?? (last && this.#random() < 0.35 ? last.nouns[Math.floor(this.#random() * last.nouns.length)] : undefined)
    const wish = { open: this.open, known: this.#known, recent: this.made, random: this.#random, noun }
    const tries = [queued?.target, this.#pick(now), ...this.targets].filter((t): t is string => !!t)
    for (const target of tries) {
      const s = makeSentence({ ...wish, target })
      if (!s) continue
      this.made.push(s)
      this.#asked.set(target, (this.#asked.get(target) ?? 0) + 1)
      return s
    }
    throw new Error('No sentence can be made for this.')
  }

  /** Points least asked in this round first; among those, what is due or shaky. */
  #pick(now: number): string {
    const weight = (p: string) => {
      const s = this.#stat(p)
      const need = !s ? 2 : s.due <= now ? 3 : s.box < 2 ? 1.5 : 1
      return need / (1 + 2 * (this.#asked.get(p) ?? 0))
    }
    let r = this.#random() * this.targets.reduce((n, p) => n + weight(p), 0)
    return this.targets.find((p) => (r -= weight(p)) < 0) ?? this.targets[0]
  }

  /** After a first try: a rule that went wrong comes back with another verb, then the one it was taken for with the same noun. */
  learn(result: Check): void {
    const missed = result.phrases.find((p) => p.state === 'wrong')
    if (!missed) return
    const { point } = JOBS[missed.phrase.job]
    const noun = missed.phrase.piece.id
    const meant = usesWith(noun, missed.given).filter((p) => p !== point && this.open.has(p))
    const next = [{ target: point }, ...(meant.length ? [{ target: meant[Math.floor(this.#random() * meant.length)], noun }] : [])]
    this.#queue = [...next.filter((x) => x.target !== ALWAYS), ...this.#queue].slice(0, 4)
  }
}
