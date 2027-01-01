import { parseFurigana, type Segment } from '../lib/japanese/furigana'
import { FRAMES, type Frame, type Slot } from './frames'
import { JOBS, type JobId } from './jobs'
import { ASKED, NOUNS, TIMES, type Noun, type Time } from './words'

/** A word to drag. */
export interface Piece {
  /** Unique in its sentence. */
  id: string
  text: string
  segments: Segment[]
  gloss: string
  /** Not among the words you study, so it comes with its meaning. */
  isNew: boolean
}

/** One or two words, and what the particle after them has to do. */
export interface Phrase {
  piece: Piece
  job: JobId
  /** Said about this verb in particular. */
  why?: string
  maybe: Record<string, string>
  /** This word belongs right in front of the next phrase's: an owner, or the first of two things. */
  joined?: 'owner' | 'and'
}

export interface Sentence {
  frame: string
  en: string
  /** In the usual order, without the verb. */
  phrases: Phrase[]
  end: Piece
  /** The nouns in it, to use again or to avoid. */
  nouns: string[]
}

export interface Wish {
  /** Points (jobs' `point`) a sentence may use. */
  open: ReadonlySet<string>
  /** The point it has to use. */
  target: string
  /** Whether a word, as in a dictionary, is among the ones studied. */
  known: (word: string) => boolean
  /** Lately used sentences, newest last. */
  recent?: Sentence[]
  /** Getting it right has to show that you know the point: a time without a particle doesn't for に. */
  counts?: boolean
  /** A noun to use again, in another role. */
  noun?: string
  random?: () => number
}

/** Points a sentence always has, so they are never what it's for. は itself is asked for where が is close. */
export const ALWAYS = 'wa'
/** Tried for each sentence; the one that fits the learner best is taken. */
const TRIES = 60

const has = (n: Noun, tags: string) => tags.split(' ').some((t) => n.tags.includes(t))

/** 出来る and ほしい are on some cards in kanji and on others not. */
const SPELLED: Record<string, string[]> = { ほしい: ['欲しい'], 勉強する: ['勉強'], 誰: ['だれ'], お茶: ['茶'], 田中さん: ['さん'], 椅子: ['いす', 'イス'], 卵: ['玉子', 'たまご'], ある: ['有る'], いる: ['居る'], もらう: ['貰う'], 七時: ['七', '七つ'], 九時: ['九', '九つ'], 五時: ['五', '五つ'] }

type Tense = 'now' | 'past' | 'future'
type Mood = 'yes' | 'no' | 'ask' | 'wh'

/** Builds one sentence at random, or null if the dice made one that isn't allowed. */
function attempt(frame: Frame, { open, target, known, noun: wanted, random = Math.random }: Wish): Sentence | null {
  const chance = (p: number) => random() < p
  const pick = <T,>(list: T[]): T | undefined => list[Math.floor(random() * list.length)]
  /** Words you know are likelier, and so is the one asked for. */
  const choose = (list: Noun[]): Noun | undefined => {
    const again = list.find((n) => n.id === wanted)
    if (again && chance(0.8)) return again
    const mine = list.filter((n) => known(n.id))
    return pick(mine.length && chance(0.75) ? mine : list)
  }
  const point = (job: JobId) => JOBS[job].point
  const isOpen = (job: JobId) => open.has(point(job))

  const used = new Set<string>()
  const take = (list: Noun[]): Noun | undefined => {
    const n = choose(list.filter((x) => !used.has(x.id)))
    if (n) used.add(n.id)
    return n
  }

  const subject = frame.who ? take(NOUNS.filter((n) => has(n, frame.who!))) : null
  if (subject === undefined) return null

  const slots = frame.slots.filter((s) => (!s.extra || (isOpen(s.job) && (point(s.job) === target || chance(0.3)))))
  if (!slots.every((s) => isOpen(s.job))) return null

  // When it happens. 七時 needs に and 昨日 doesn't take it, which can only be learned with some of each.
  let when: Time | undefined
  let clock: Time | undefined
  if (frame.who && !frame.lasting) {
    if (target === 'ni-time' ? chance(0.6) : chance(0.35)) when = pick(TIMES.filter((t) => (t.kind === 'bare' && !(frame.once && t.tense === 'now')) || (t.kind === 'day' && isOpen('day'))))
    if (frame.clock && isOpen('clock') && when?.kind !== 'day' && chance(target === 'ni-time' ? 0.7 : 0.15)) clock = pick(TIMES.filter((t) => t.kind === 'clock'))
  }
  const tense: Tense = frame.lasting || (!frame.who && !chance(0.3)) ? 'now' : (when?.tense ?? (chance(0.5) ? 'past' : frame.once ? 'future' : 'now'))

  const too = !!subject && isOpen('too') && target !== ALWAYS && (target === 'mo' || chance(0.1))
  if (target === 'mo' && !too) return null
  const self = subject?.id === '私'
  let mood: Mood = 'yes'
  if (!too && target !== 'no' && target !== 'to-and') {
    const r = random()
    if (r < 0.12) mood = 'no'
    else if (r < 0.2 && !self) mood = 'ask'
    else if (r < 0.36 && !self) mood = 'wh'
  }
  // "There isn't a dog" takes は, and "doesn't every day" can mean two things.
  if (mood === 'no' && (!frame.who || when?.id === '毎日' || frame.whole?.[1] === '')) mood = 'yes'

  // The words that go with the verb.
  interface Filled { slot: Slot; noun?: Noun; time?: Time; owner?: Noun; second?: Noun; asked?: keyof typeof ASKED }
  const filled: Filled[] = []
  for (const slot of slots) {
    if (slot.of === 'clock') {
      const t = pick(TIMES.filter((x) => x.kind === 'clock' && !filled.some((f) => f.time === x)))!
      filled.push({ slot, time: t })
      continue
    }
    const fits = NOUNS.filter((n) => has(n, slot.of))
    // Nobody takes a bus to Japan.
    if (slot.job === 'means' && used.has('日本') && slot.of === 'vehicle') continue
    const n = take(target === 'no' && isOpen('owner') ? (fits.some((x) => x.bare) ? fits.filter((x) => x.bare) : fits) : fits)
    if (!n) return null
    filled.push({ slot, noun: n })
  }

  const owners = () => NOUNS.filter((n) => n.whose)
  let owned = false
  for (const f of filled) {
    const { slot, noun: n } = f
    if (!n?.bare || slot.nobodys) continue
    const must = !!slot.owned?.includes(n.id)
    if (must && !isOpen('owner')) return null
    // 家 alone is "at home"; "there is my book" isn't news.
    const may = isOpen('owner') && !owned && slot.job !== 'there' && slot.job !== 'liked' && slot.job !== 'means' && (slot.job === 'object' || n.id === '家')
    if (!must && !(may && (target === 'no' || chance(0.15)))) continue
    f.owner = take(owners())
    if (!f.owner) return null
    owned = true
  }
  for (const f of filled) {
    if (!isOpen('and') || f.owner || !f.noun || f.slot.job !== 'object') continue
    // 友達と先生を待つ would also be "wait for the teacher with a friend".
    if (f.noun.tags.includes('person') || f.noun.tags.includes('vehicle')) continue
    if (target !== 'to-and' && !chance(0.1)) continue
    f.second = take(NOUNS.filter((n) => has(n, f.slot.of) && !n.tags.includes('person') && !n.tags.includes('vehicle') && !f.slot.owned?.includes(n.id)))
  }

  if (mood === 'wh') {
    const could = filled.filter((f) => f.noun && !f.owner && !f.second && !f.slot.noAsking && f.slot.job !== 'means' && f.slot.job !== 'become' && !f.noun.tags.includes('animal') && !(f.slot.job === 'there' && f.noun.tags.includes('building')))
    const f = (chance(0.6) && could.find((x) => point(x.slot.job) === target)) || pick(could)
    // "Where is there a dog?"
    if (!f || (!frame.who && (f.slot.job !== 'there' || used.has('そこ')))) mood = 'ask'
    else f.asked = f.noun!.tags.includes('person') || f.noun!.tags.includes('there') ? 'who' : f.noun!.at && f.slot.job !== 'liked' ? 'where' : 'what'
  }

  // The Japanese.
  const piece = (id: string, ja: string, gloss: string, word = id): Piece => {
    const { text, segments } = parseFurigana(ja)
    return { id, text, segments, gloss, isNew: !known(word) }
  }
  const phrases: Phrase[] = []
  const add = (job: JobId, p: Piece, slot?: Slot, joined?: Phrase['joined']) =>
    phrases.push({ piece: p, job, why: slot?.why, maybe: { ...JOBS[job].maybe, ...slot?.maybe }, joined })
  if (subject) add(too ? 'too' : 'topic', piece(subject.id, subject.ja, subject.gloss))
  if (when) add(when.kind === 'day' ? 'day' : 'bare', piece(when.id, when.ja, when.gloss))
  if (clock) add('clock', piece(clock.id, clock.ja, clock.gloss))
  // Array.sort keeps the order of the frame among equals; 本を comes last, as usual.
  const last = (f: Filled) => (f.slot.job === 'object' && frame.id !== 'put' ? 1 : 0)
  for (const f of [...filled].sort((a, b) => JOBS[a.slot.job].order - JOBS[b.slot.job].order || last(a) - last(b))) {
    if (f.asked) {
      const w = ASKED[f.asked]
      add(f.slot.job, piece(w.id, w.ja, w.gloss), f.slot)
      // は can't follow a question word.
      delete phrases.at(-1)!.maybe.は
      continue
    }
    const n = f.noun ?? f.time!
    if (f.owner) add('owner', piece(f.owner.id, f.owner.ja, f.owner.gloss), undefined, 'owner')
    if (f.second) add('and', piece(n.id, n.ja, n.gloss), undefined, 'and')
    const head = f.second ?? n
    add(f.slot.job, piece(head.id, head.ja, head.gloss), f.slot)
  }
  if (target !== ALWAYS && !phrases.some((p) => point(p.job) === target)) return null

  const asking = mood === 'ask' || mood === 'wh'
  const past = tense === 'past'
  const ending = mood === 'no' ? (past ? 'ませんでした' : 'ません') : past ? 'ました' : 'ます'
  const end = piece('=', (frame.whole ? frame.whole[mood === 'no' ? 1 : 0] : frame.stem + ending) + (asking ? 'か' : ''), frame.gloss, frame.dict)

  return { frame: frame.id, en: english(), phrases, end, nouns: [...used] }

  function english(): string {
    const nounEn = (f: Filled): string => {
      if (f.time) return f.time.en
      const n = f.noun!
      if (f.owner) return `${f.owner.whose} ${n.bare}`
      const one = (x: Noun) => (f.slot.job === 'liked' && frame.id !== 'want' ? (x.any ?? x.en) : f.slot.job === 'there' || f.slot.job === 'become' || frame.id === 'want' ? (x.some ?? x.en) : (x.object ?? x.en))
      return f.second ? `${one(n)} and ${one(f.second)}` : one(n)
    }
    const words = (f: Filled): string => {
      const { slot, noun: n } = f
      if (slot.job === 'means' && !n!.tags.includes('vehicle')) return `${n!.tags.includes('language') ? 'in' : 'with'} ${n!.en}`
      if (slot.job === 'means') return `by ${n!.en.replace(/^(an?|the) /, '')}`
      // At a friend's house, to a friend's house; otherwise a place knows its own way of saying it.
      if (n?.at && !slot.prep && slot.job !== 'liked') return f.owner ? `${slot.job === 'goal' ? 'to' : 'at'} ${nounEn(f)}` : slot.job === 'goal' ? n.to! : n.at
      return slot.prep ? `${slot.prep} ${nounEn(f)}` : nounEn(f)
    }
    const tail = [clock && `at ${clock.en}`, when?.en].filter(Boolean) as string[]
    const asked = filled.find((f) => f.asked)
    const wh = asked?.asked
    const close = (parts: (string | undefined | false)[], mark = '.') => {
      const s = [...parts, ...tail].filter(Boolean).join(' ')
      return s[0].toUpperCase() + s.slice(1) + mark
    }

    if (!frame.who) {
      const thing = filled.find((f) => f.slot.job === 'there')!
      const where = words(filled.find((f) => f.slot.job === 'be-at')!)
      const many = !!thing.noun!.plural && !asked
      const be = past ? (many ? 'were' : 'was') : many ? 'are' : 'is'
      if (wh) return close([wh, be, where], '?')
      return mood === 'ask' ? close([be, 'there', nounEn(thing), where], '?') : close(['there', be, nounEn(thing), where])
    }

    const who = subject!.en
    if (!frame.en) {
      const be = past ? 'was' : self ? 'am' : 'is'
      const where = filled.map(words).join(' ')
      if (tense === 'future') return mood === 'wh' ? close(['where will', who, 'be'], '?') : mood === 'ask' ? close(['will', who, 'be', where], '?') : close([who + (too ? ', too,' : ''), mood === 'no' ? "won't be" : 'will be', where])
      if (mood === 'wh') return close(['where', be, who], '?')
      return mood === 'ask' ? close([be, who, where], '?') : close([who + (too ? ', too,' : ''), be, mood === 'no' && 'not', where])
    }

    const [base, third, was] = frame.en
    const rest = filled.map((f) => (f.asked ? (wh === 'where' ? '' : f.slot.prep) : words(f)))
    const help = tense === 'future' ? 'will' : past ? 'did' : self ? 'do' : 'does'
    if (mood === 'wh') return close([wh, help, who, base, ...rest], '?')
    if (mood === 'ask') return close([help, who, base, ...rest], '?')
    const not = { will: "won't", did: "didn't", do: "don't", does: "doesn't" }[help]
    const verb = mood === 'no' ? `${not} ${base}` : tense === 'future' ? `will ${base}` : past ? was : self ? base : third
    return close([who + (too ? ', too,' : ''), verb, ...rest])
  }
}

/** The Japanese as it's usually said, in pieces for showing and reading aloud. */
export function answerOf(s: Sentence): { segments: Segment[]; text: string } {
  const segments = [...s.phrases.flatMap((p) => [...p.piece.segments, { text: JOBS[p.job].particle }]), ...s.end.segments, { text: '。' }].filter((x) => x.text)
  return { segments, text: segments.map((x) => x.text).join('') }
}

/** Makes a sentence for a point, from words you know and unlike the last ones. Null if no verb can use that point with what is open. */
export function makeSentence(wish: Wish): Sentence | null {
  const { recent = [], random = Math.random, target } = wish
  const known = (word: string) => wish.known(word) || !!SPELLED[word]?.some(wish.known)
  // は or が is only a question where something simply is somewhere.
  const frames = target === ALWAYS ? FRAMES.filter((f) => f.id === 'be') : FRAMES
  const could = frames.filter((f) => target === ALWAYS || mayUse(f, target))
  let best: { s: Sentence; score: number } | null = null
  const before = new Set(recent.map((s) => answerOf(s).text))
  for (let i = 0; i < TRIES; i++) {
    const frame = could[Math.floor(random() * could.length)]
    const s = frame && attempt(frame, { ...wish, known })
    if (!s || before.has(answerOf(s).text)) continue
    if (wish.counts && !s.phrases.some((p) => JOBS[p.job].point === target && JOBS[p.job].particle)) continue
    const fresh = [...s.phrases.map((p) => p.piece), s.end].filter((p) => p.isNew).length
    const words = s.phrases.length + 1
    const ago = recent.length - 1 - recent.findLastIndex((r) => r.frame === s.frame)
    const same = recent.some((r) => r.frame === s.frame) ? 6 / (ago + 1) : 0
    const tired = recent.slice(-3).reduce((n, r) => n + s.nouns.filter((x) => x !== wish.noun && r.nouns.includes(x)).length, 0)
    const score = random() * 3 - (fresh > 1 ? fresh * 2 : fresh * 0.7) - same - tired * 0.6 - Math.max(0, words - 5) * 3 - (words < 3 ? 1 : 0) + (wish.noun && s.nouns.includes(wish.noun) ? 3 : 0)
    if (!best || score > best.score) best = { s, score }
  }
  return best?.s ?? null
}

const mayUse = (f: Frame, target: string): boolean =>
  f.slots.some((s) => JOBS[s.job].point === target) ||
  (target === 'ni-time' && !!f.who && !f.lasting) ||
  (target === 'mo' && !!f.who) ||
  (target === 'no' && f.slots.some((s) => (s.job === 'object' && !s.nobodys) || s.owned || /goal|room|place/.test(s.of))) ||
  (target === 'to-and' && f.slots.some((s) => s.job === 'object'))
