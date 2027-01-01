import { GRAMMAR, type GrammarPoint } from '../../server/grammar'
import type { VerbForms } from '../../server/grammar-forms'
import type { ItemStat } from '../../server/types'
import { shuffle } from '../lib/quiz/shuffle'
import { conjugate, KINDS, looksLikeRu, VERBS, type Verb } from './verbs'

export interface Form {
  /** The id of its point in the grammar list. */
  id: string
  /** What to turn the verb into, on screen. */
  name: string
  make: (f: VerbForms) => string
}

/** In the order they are brought in. */
export const FORMS: Form[] = [
  { id: 'masu', name: '〜ます', make: (f) => `${f.stem}ます` },
  { id: 'masen', name: '〜ません', make: (f) => `${f.stem}ません` },
  { id: 'mashita', name: '〜ました', make: (f) => `${f.stem}ました` },
  { id: 'nai', name: '〜ない', make: (f) => f.not },
  { id: 'te', name: '〜て', make: (f) => f.te },
  { id: 'ta', name: '〜た', make: (f) => f.ta },
  { id: 'nakatta', name: '〜なかった', make: (f) => f.wasNot },
  { id: 'tai', name: '〜たい', make: (f) => `${f.stem}たい` },
  { id: 'you', name: '〜よう・〜おう', make: (f) => f.let },
  { id: 'ba', name: '〜ば', make: (f) => f.ba },
  { id: 'can', name: '〜える・〜られる', make: (f) => f.can },
  { id: 'passive', name: '〜れる・〜られる', make: (f) => f.done },
  { id: 'causative', name: '〜せる・〜させる', make: (f) => f.make },
]
export const formOf = (id: string): Form => FORMS.find((f) => f.id === id)!
export const pointOf = (id: string): GrammarPoint => GRAMMAR.find((g) => g.id === id)!

export const FOCUS: { id: string; label: string; forms: string[] | null }[] = [
  { id: 'next', label: 'Step by step', forms: null },
  { id: 'all', label: 'Everything', forms: FORMS.map((f) => f.id) },
  { id: 'polite', label: 'Polite', forms: ['masu', 'masen', 'mashita'] },
  { id: 'plain', label: 'Casual', forms: ['nai', 'ta', 'nakatta'] },
  { id: 'te', label: '〜て and 〜た', forms: ['te', 'ta'] },
  { id: 'want', label: '〜たい, 〜よう and 〜ば', forms: ['tai', 'you', 'ba'] },
  { id: 'voice', label: 'Can, passive and causative', forms: ['can', 'passive', 'causative'] },
]

/** Forms brought in at once, fewer while others go wrong. */
const NEW = 2

/** The forms far enough along to be asked: practiced here, known from the grammar list, and the next ones after those. */
export function openForms(stat: (id: string) => ItemStat | undefined, knowsPoint: (id: string) => boolean): string[] {
  const met = FORMS.filter((f) => stat(f.id)?.seen || knowsPoint(f.id)).map((f) => f.id)
  const shaky = met.filter((id) => stat(id)?.box === 0).length
  const next = FORMS.filter((f) => !met.includes(f.id)).slice(0, Math.max(0, NEW - shaky)).map((f) => f.id)
  return FORMS.map((f) => f.id).filter((id) => met.includes(id) || next.includes(id))
}

/** How the verb gets there, with its own sounds. */
export function reason(v: Verb, form: Form): string {
  const { text } = conjugate(v, form.make)
  if (v.kind === 'irregular') return `${v.dict} is irregular: ${text} has to be learned as it is.`
  const root = v.dict.slice(0, -1)
  const added = text.slice(root.length)
  if (v.kind === 'ru') return form.id === 'ba' ? `${v.dict} changes its る to れば.` : `${v.dict} drops its る and adds ${added}.`
  const like = looksLikeRu(v) ? ` It looks like 食べる, but changes like 作る.` : ''
  if (form.id === 'te' || form.id === 'ta') {
    if (v.dict === '行く') return `行く is an exception: ${text}, not ${root}い${added.slice(1)}.`
    const same: Record<string, string> = { う: 'う, つ and る', つ: 'う, つ and る', る: 'う, つ and る', む: 'む, ぶ and ぬ', ぶ: 'む, ぶ and ぬ', ぬ: 'む, ぶ and ぬ' }
    return `Verbs in ${same[v.kind] ?? v.kind} change it to ${added}.${like}`
  }
  const wa = v.kind === 'う' && added[0] === 'わ' ? ' (わ, not あ)' : ''
  return `The ${v.kind} becomes ${added[0]}${wa}, then ${added.slice(1)}.${like}`
}

/** What is said in place of the form that was asked for, though not counted as right: 食べれる. */
export function spoken(v: Verb, form: Form): { text: string; reading: string } | null {
  if (form.id !== 'can' || !(v.kind === 'ru' || v.dict === '来る')) return null
  const { text, reading } = conjugate(v, form.make)
  return { text: text.replace('られる', 'れる'), reading: reading.replace('られる', 'れる') }
}

export interface Question {
  verb: Verb
  form: Form
}

/** 死ぬ is the only verb of its kind, and する and 来る only two: they come up now and then. */
const RARE = /^(ぬ|irregular)$/
/** Of each kind, so that a mistake can come back with another verb. */
const OF_A_KIND = 3

/** Picks what to ask: every form about equally often, and for each a different kind of verb each time. */
export class Plan {
  readonly forms: Form[]
  readonly #verbs: Verb[]
  readonly #random: () => number
  readonly #weight: (id: string) => number
  #made: Question[] = []
  #again: { at: number; form: Form; kind: string }[] = []
  /** Still to be asked once, before anything is left to chance. */
  #first: Form[]

  /** `studied`: whether a verb is on a card. `weight`: how much a form needs practice. `inOrder`: each form is asked once first, as they are listed. */
  constructor(forms: string[], studied: (v: Verb) => boolean, weight: (id: string) => number, random: () => number = Math.random, inOrder = false) {
    this.forms = forms.map(formOf)
    this.#first = inOrder ? [...this.forms] : []
    const mine = VERBS.filter(studied)
    // Whatever is on the cards, every kind has to be there.
    this.#verbs = [...KINDS.values()].flatMap((all) => {
      const known = all.filter((v) => mine.includes(v))
      return [...known, ...all.filter((v) => !known.includes(v)).slice(0, Math.max(0, OF_A_KIND - known.length))]
    })
    this.#weight = weight
    this.#random = random
  }

  next(): Question {
    const n = this.#made.length
    const due = this.#again.findIndex((a) => a.at <= n)
    const [again] = due < 0 ? [] : this.#again.splice(due, 1)
    const form = again?.form ?? this.#first.shift() ?? this.#pickForm()
    const q = { form, verb: this.#pickVerb(form, again?.kind) }
    this.#made.push(q)
    return q
  }

  /** The same change comes back soon, with another verb. */
  missed(q: Question): void {
    this.#again.push({ at: this.#made.length + 2, form: q.form, kind: q.verb.kind })
  }

  #pickForm(): Form {
    const last = this.#made.at(-1)?.form
    const need = (f: Form) => (f === last && this.forms.length > 1 ? 0 : this.#weight(f.id) / (1 + 2 * this.#made.filter((q) => q.form === f).length))
    let r = this.#random() * this.forms.reduce((n, f) => n + need(f), 0)
    return this.forms.find((f) => (r -= need(f)) < 0) ?? this.forms[0]
  }

  #pickVerb(form: Form, kind?: string): Verb {
    const used = (v: Verb) => this.#made.filter((q) => q.verb === v).length
    const kinds = shuffle([...new Set(this.#verbs.map((v) => v.kind))], this.#random)
    const asked = (k: string) => this.#made.filter((q) => q.form === form && q.verb.kind === k).length + (RARE.test(k) ? 0.5 + this.#random() : 0)
    const want = kind ?? kinds.sort((a, b) => asked(a) - asked(b))[0]
    const verbs = shuffle(this.#verbs.filter((v) => v.kind === want), this.#random)
    return verbs.sort((a, b) => used(a) - used(b))[0]
  }
}
