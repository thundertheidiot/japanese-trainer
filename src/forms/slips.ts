import type { VerbForms } from '../../server/grammar-forms'
import { compileReading } from '../lib/japanese/romaji'
import { isWord } from '../lib/quiz/produce'
import { FORMS, pointOf, type Form } from './forms'
import { conjugate, type Verb } from './verbs'

/** Names what went wrong with a form, when it's a mistake with a rule behind it. */

/** What goes on the changed verb. */
const ENDING: Record<string, string> = { masu: 'ます', masen: 'ません', mashita: 'ました', nai: 'ない', te: 'て', ta: 'た', nakatta: 'なかった', tai: 'たい' }
/** 〜ている in the forms a beginner has met, mostly said without its い. */
const GOING_ON = ['ます', 'ません', 'ました', 'ない', 'なかった', 'る', 'た', 'て'].flatMap((e) => [`い${e}`, e])
const SOUNDS: [te: string, ta: string, of: string][] = [
  ['って', 'った', 'う, つ and る'], ['いて', 'いた', 'く'], ['いで', 'いだ', 'ぐ'], ['んで', 'んだ', 'む, ぶ and ぬ'], ['して', 'した', 'す'],
]

const root = (f: VerbForms) => f.dict.slice(0, -1)
function asTsukuru(f: VerbForms): VerbForms {
  const r = root(f)
  return { dict: f.dict, stem: `${r}り`, not: `${r}らない`, wasNot: `${r}らなかった`, te: `${r}って`, ta: `${r}った`, let: `${r}ろう`, can: `${r}れる`, ba: `${r}れば`, done: `${r}られる`, make: `${r}らせる` }
}
function asTaberu(f: VerbForms): VerbForms {
  const r = root(f)
  return { dict: f.dict, stem: r, not: `${r}ない`, wasNot: `${r}なかった`, te: `${r}て`, ta: `${r}た`, let: `${r}よう`, can: `${r}られる`, ba: `${r}れば`, done: `${r}られる`, make: `${r}させる` }
}
const beforeNai = (f: VerbForms) => f.not.slice(0, -2)

/** Everything recognised for a verb and the form asked for, what is real Japanese first. */
function* mistakes(v: Verb, form: Form): Generator<[make: (f: VerbForms) => string, note: string]> {
  const named = (f: Form) => `${f.name}: "${pointOf(f.id).short}"`
  const text = (f: Form) => conjugate(v, f.make).text
  // 食べられる is two of them.
  for (const other of FORMS) if (other !== form) yield [other.make, `That is ${FORMS.filter((f) => text(f) === text(other)).map(named).join(', or ')}. Here it's ${named(form)}.`]
  yield [(f) => f.dict, `That is ${v.dict} as it's in the dictionary, without ${form.name}.`]
  for (const e of GOING_ON) yield [(f) => f.te + e, `That is real Japanese, but it's 〜ている: what is going on, or how things are now. Here it's ${form.name} of ${v.dict} itself.`]

  const end = ENDING[form.id]
  if (end) {
    // 来 alone doesn't show that it's き in one and こ in the other.
    const said = (make: (f: VerbForms) => string) => conjugate(v, make)[v.dict === '来る' ? 'reading' : 'text']
    yield [(f) => f.stem + end, `${said((f) => f.stem)} is what it becomes before 〜ます.`]
    yield [(f) => beforeNai(f) + end, `${said(beforeNai)} is what it becomes before 〜ない.`]
    yield [(f) => f.dict + end, `${end} can't go on ${v.dict} as it is: the verb changes first.`]
  }
  const last = v.dict.slice(-1)
  if (v.kind === 'ru' || v.kind === 'irregular') yield [(f) => form.make(asTsukuru(f)), `That changes ${v.dict} the way 作る does.`]
  if (v.kind !== 'ru') yield [(f) => form.make(asTaberu(f)), `That drops the ${last} the way 食べる drops its る, but ${v.dict} isn't that kind of verb.`]
  if ((form.id === 'te' || form.id === 'ta') && v.kind !== 'irregular') {
    const ta = form.id === 'ta'
    for (const [te, past, of] of SOUNDS) yield [(f) => root(f) + (ta ? past : te), `${ta ? past : te} is for verbs in ${of}.`]
    yield [(f) => `${root(f)}ん${end}`, `After ん it's ${ta ? 'だ, not た' : 'で, not て'}.`]
  }
}

/** What was done instead, or null when it's no mistake known here. `typed` can be kanji, kana or rōmaji. */
export function slipOf(v: Verb, form: Form, typed: string): string | null {
  const given = inOwnKanji(v, typed)
  const isIt = (make: (f: VerbForms) => string) => {
    const { text, reading } = conjugate(v, make)
    const c = compileReading(reading)
    return isWord({ id: text, prompt: text, answers: [c?.canonical ?? reading], pattern: c?.pattern, script: 'kanji' }, given)
  }
  if (isIt(form.make)) return null
  for (const [make, note] of mistakes(v, form)) if (isIt(make)) return note
  return null
}

const KANJI = /^[\p{Script=Han}々]+/u
const kanjiOf = (s: string) => KANJI.exec(s.trim())?.[0] ?? ''

/** The answer with the verb's own kanji where it begins with others: keyboards offer 課さない for かさない. */
export function inOwnKanji(v: Verb, typed: string): string {
  const [mine, theirs] = [kanjiOf(v.dict), kanjiOf(typed)]
  return mine && theirs ? mine + typed.trim().slice(theirs.length) : typed
}

/** Said when only the kanji is wrong: that says nothing about knowing the form, so it isn't counted. */
export const kanjiSlip = (v: Verb, typed: string): string => `The form is right, but ${v.dict} isn't written with ${kanjiOf(typed)}. Type it again.`
