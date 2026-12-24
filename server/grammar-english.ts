/**
 * Just enough English to know what a translation says: its tense, whether it's a "not", and, for
 * short sentences, how to say the opposite. When unsure it returns null, and nothing gets asked.
 */

/** Verbs a beginner's sentences use: base, past, participle when it isn't the past. */
const IRREGULAR = `be was been|become became become|begin began begun|break broke broken|bring brought|build built|buy bought|catch caught|choose chose chosen|come came come|do did done|draw drew drawn|drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feel felt|fight fought|find found|fly flew flown|forget forgot forgotten|get got gotten|give gave given|go went gone|grow grew grown|have had|hear heard|hold held|keep kept|know knew known|leave left|lend lent|lose lost|make made|meet met|pay paid|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said|see saw seen|sell sold|send sent|shake shook shaken|show showed shown|sing sang sung|sit sat|sleep slept|speak spoke spoken|spend spent|stand stood|steal stole stolen|swim swam swum|take took taken|teach taught|tell told|think thought|throw threw thrown|understand understood|wake woke woken|wear wore worn|win won|write wrote written`
  .split('|')
  .map((v) => v.split(' '))
const REGULAR =
  'ask call change clean close cook cry dance enjoy finish help like listen live look love move need open play rain rest return smoke start stay stop study talk travel turn use visit wait walk want wash watch work'.split(' ')

const PAST = new Map(IRREGULAR.map(([base, past]) => [base, past]))
for (const v of REGULAR) PAST.set(v, v === 'stop' ? 'stopped' : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : v.endsWith('e') ? `${v}d` : `${v}ed`)
PAST.delete('be')
const PASTS = new Set([
  ...IRREGULAR.map(([, past]) => past),
  // Known only as signs of the past.
  ...'bent bit bled blew bound burnt crept dealt dreamt dug fed fled froze hid hung knelt laid lay leapt learnt led lit meant sank sewed shone shot slid spelt spilt spun stuck struck stung swept swore tore undid upset wept wound'.split(' '),
])
const PARTICIPLES = new Set(IRREGULAR.map(([, past, part]) => part ?? past))
const BASE_OF_PAST = new Map([...PAST].map(([base, past]) => [past, base]))

/** Same word in the past and now, or a word that only looks like a past. */
const EITHER = /\b(read|put|cut|let|hit|hurt|set|shut|cost|bet|quit|spread|would|could|should|might|ought|supposed|used to)\b/
const NOT_PAST = /^(need|bed|red|feed|speed|indeed|seed|hundred|kindred|shed|sacred|naked|wicked|exceed|succeed|proceed|breed|bleed|weed|greed|agreed|embed|crooked|ragged|tired|excited|interested|bored|worried|married|surprised|scared|closed|used)$/

const clean = (en: string) =>
  en
    .replace(/[’`]/g, "'")
    .toLowerCase()
    // "It's cold, isn't it?" is one statement, not a "not".
    .replace(/, *(is|are|was|were|do|does|did|have|has|can|will|wo|ca|aren|isn|don|doesn|didn|wasn|won)(n't|'t)? (i|you|he|she|it|we|they|there)\?/g, '.')
    .replace(/^(no|yes|oh|well), /, '')

/** When the English takes place, or null if it's mixed or doesn't say. "will" counts as present, like ます. */
export function tenseOf(en: string): 'past' | 'present' | null {
  let s = clean(en)
  const participle = (w: string) => PARTICIPLES.has(w) || /[a-z]{2}ed$/.test(w)
  let past = false
  // "I've eaten", "he's already gone": done, so た.
  s = s.replace(/(\b(?:have|has|haven't|hasn't)|'ve|'s)((?: (?:already|just|never|ever|not|you|he|she|they|we|i))*) ([a-z]+)/g, (all, aux: string, _mid, w: string) => {
    if (!participle(w) || (aux === "'s" && NOT_PAST.test(w)) || w === 'had') return all
    past = true
    return ' '
  })
  // "I'm tired", "it's closed": a state now.
  s = s.replace(/(\b(?:am|is|are|isn't|aren't)|'m|'re|'s)((?: (?:not|very|so|too|really|all|[a-z]+ly))*) [a-z]+ed\b/g, '$1')
  if (EITHER.test(s)) return null
  const list = s.replace(/[^a-z' ]/g, ' ').split(/\s+/)
  past ||= list.some((w) => PASTS.has(w) || /^(were|did|didn't|wasn't|weren't|couldn't)$/.test(w) || (/[a-z]{2}ed$/.test(w) && !NOT_PAST.test(w)))
  const present =
    /\b(am|is|are|isn't|aren't|do|does|don't|doesn't|will|won't|can|can't|cannot|must|let's|please|wants?|needs?|likes?|has|have|knows?|thinks?)\b|'(m|re|ll|ve)\b|\b(it|he|she|that|what|there|here|who|where)'s\b/.test(s)
  return past ? (present ? null : 'past') : 'present'
}

/** Does it say that something is not so? */
export const isNegative = (en: string): boolean =>
  /n't\b|\b(not|never|no|none|nobody|nothing|nowhere|neither|nor|cannot|without|hardly|unable|no one)\b/.test(clean(en))

export type Mood = 'plain' | 'want' | 'please' | 'lets' | 'may' | 'must' | 'mustNot'
export interface Clause {
  mood: Mood
  past: boolean
  not: boolean
  /** Wrong readings: the same words with another tense, "not", or wish. */
  others: string[]
}

const DET = 'My|Your|His|Her|Our|Their|The'
const NAMES = "(?!(?:Please|Let|Lets|What|Where|Who|How|Why|When|Which|Do|Does|Did|Is|Are|Was|Were|Can|Could|May|Will|Would|Should|No|Not|Never|Nobody|Nothing|Every|Everyone|All|Some|One|Today|Tomorrow|Yesterday|Tonight|Here|If|And|But|So|Then|Maybe|Don|Go|Come)\\b)[A-Z][a-z]+"
const SUBJECT = `(I|You|We|They|He|She|It|This|That|There|(?:${DET}) [a-z]+(?: [a-z]+)?|${NAMES})`
/** More than one statement, a time that would give the tense away, or words that only fit one of the readings. */
const UNFIT =
  /[,;:"“”()—–]|'(?:ll|m|re|d|ve)\b|\b(?:I|he|she|we|they|is|am|are|was|were|will|would|can|could|has|had|used?)\b|\b(and|but|because|when|if|so|who|which|before|after|while|or|since|until|as|than|yesterday|tomorrow|today|tonight|last|next|ago|now|later|soon|always|often|usually|sometimes|every|already|yet|just|ever|never|still|again|once|any|anyone|anybody|anything|anywhere|some|someone|something|much|either|too|also|at all|no|nothing|nobody|please|anymore|bit|word|whole)\b|\b\w+ that\b/i

/** Reads a short English statement, or returns null. */
export function readClause(english: string): Clause | null {
  const en = english.replace(/[’`]/g, "'").trim()
  const end = en.slice(-1)
  if (!/^[^.?!]+[.?!]$/.test(en)) return null
  const body = en.slice(0, -1)
  const say = (list: string[]) => list.map((s) => s.trim().replace(/\s+/g, ' ') + end)

  let m = /^Please (don't )?([a-z]+)( .+)?$/.exec(body)
  if (m) {
    const [, dont, verb, rest = ''] = m
    // "Please tell me" can't become "I want to tell me".
    if (!PAST.has(verb) || UNFIT.test(rest) || /\b(me|my|us|our|your|you|yourself)\b/.test(rest)) return null
    return {
      mood: 'please',
      past: false,
      not: !!dont,
      others: say([dont ? `Please ${verb}${rest}` : `Please don't ${verb}${rest}`, `I want to ${verb}${rest}`, `I didn't ${verb}${rest}`]),
    }
  }
  m = /^Let's ([a-z]+)( .+)?$/.exec(body)
  if (m) {
    const [, verb, rest = ''] = m
    if (!PAST.has(verb) || UNFIT.test(rest)) return null
    return { mood: 'lets', past: false, not: false, others: say([`We ${PAST.get(verb)}${rest}`, `We don't want to ${verb}${rest}`, `Please don't ${verb}${rest}`]) }
  }
  m = /^(?:May|Can) I ([a-z]+)( .+)?$/.exec(body)
  if (m && end === '?') {
    const [, verb, rest = ''] = m
    if (!PAST.has(verb) || UNFIT.test(rest)) return null
    return { mood: 'may', past: false, not: false, others: say([`Do I have to ${verb}${rest}`, `Did I ${verb}${rest}`, `Do I want to ${verb}${rest}`]) }
  }
  if (end === '?') return null

  m = new RegExp(`^${SUBJECT}(?:'(m|re|s)| (am|is|are|was|were)(n't)?)( not)? (.+)$`).exec(body)
  if (m) {
    const [, who, short, long, nt, not, rest] = m
    const first = rest.split(' ')[0]
    // "He's gone" is "has", and "She is called" isn't about being.
    if (UNFIT.test(rest) || (short && (PARTICIPLES.has(first) || first === 'got')) || /^(not|able|about|supposed)$/.test(first)) return null
    if (short && !/^(I|You|We|They|He|She|It|This|That|There)$/.test(who)) return null
    const now = short ? { m: 'am', re: 'are', s: 'is' }[short]! : long === 'was' ? (who === 'I' ? 'am' : 'is') : long === 'were' ? 'are' : long
    const then = now === 'are' ? 'were' : 'was'
    const past = long === 'was' || long === 'were'
    const negative = !!(nt || not)
    const isNow = short ? `${who}'${short}` : `${who} ${now}`
    const all: [past: boolean, not: boolean, text: string][] = [
      [false, false, `${isNow} ${rest}`],
      [false, true, now === 'am' || short ? `${isNow} not ${rest}` : `${who} ${now}n't ${rest}`],
      [true, false, `${who} ${then} ${rest}`],
      [true, true, `${who} ${then}n't ${rest}`],
    ]
    return { mood: 'plain', past, not: negative, others: say(all.filter((o) => o[0] !== past || o[1] !== negative).map((o) => o[2])) }
  }

  m = new RegExp(`^${SUBJECT}('ll|'d)? (.+)$`).exec(body)
  if (!m) return null
  // A two-word subject swallows the verb, so try the shorter one too.
  for (const who of [m[1], m[1].split(' ').slice(0, 2).join(' ')]) {
    const found = readVerb(who, body.slice(who.length), say)
    if (found) return found
  }
  return null
}

const add_s = (v: string) => (v === 'have' ? 'has' : /(s|sh|ch|x|o)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`)

function readVerb(who: string, after: string, say: (list: string[]) => string[]): Clause | null {
  // Plurals, which would need "they" forms, and a few names with them.
  if (/^(This|That|There)$/.test(who) || /(s|children|people|men|women)$/.test(who)) return null
  const third = !/^(I|You|We|They)$/.test(who)
  const dont = third ? "doesn't" : "don't"
  const m =
    /^( don't| doesn't| do not| does not| didn't| did not)? wants? to ([a-z]+)( .+)?$/.exec(after) ??
    /^( would|'d) like to ([a-z]+)( .+)?$/.exec(after)
  if (m) {
    const [, aux = '', verb, rest = ''] = m
    if (!PAST.has(verb) || UNFIT.test(rest) || /did/.test(aux)) return null
    const not = / do/.test(aux)
    const want = `${who} ${third ? 'wants' : 'want'} to ${verb}${rest}`
    const others = [not ? want : `${who} ${dont} want to ${verb}${rest}`, `${who} ${PAST.get(verb)}${rest}`, `${who} ${not ? "didn't" : "won't"} ${verb}${rest}`]
    return { mood: 'want', past: false, not, others: say(others) }
  }
  const must = /^ (must not|mustn't|must|may not|may|have to|has to|need to|needs to) ([a-z]+)( .+)?$/.exec(after)
  if (must) {
    const [, aux, verb, rest = ''] = must
    if (!PAST.has(verb) || UNFIT.test(rest)) return null
    const mood = /not|n't/.test(aux) ? 'mustNot' : aux === 'may' ? 'may' : 'must'
    const readings: [Mood, string][] = [
      ['must', `${who} must ${verb}${rest}`],
      ['mustNot', `${who} must not ${verb}${rest}`],
      ['may', `${who} may ${verb}${rest}`],
      ['plain', `${who} didn't ${verb}${rest}`],
    ]
    return { mood, past: false, not: false, others: say(readings.filter((r) => r[0] !== mood).map((r) => r[1])) }
  }

  const aux = /^( don't| doesn't| do not| does not| didn't| did not| won't| will not| will|'ll) ([a-z]+)( .+)?$/.exec(after)
  const plain = /^ ([a-z]+)( .+)?$/.exec(after)
  let verb = '', rest = '', past = false, not = false, will = false
  if (aux) {
    ;[, , verb, rest = ''] = aux
    past = /did/.test(aux[1])
    not = /n't|not/.test(aux[1])
    will = /wo|will|'ll/.test(aux[1])
  } else if (plain) {
    const [, word] = plain
    rest = plain[2] ?? ''
    const base = BASE_OF_PAST.get(word)
    past = !!base
    verb = base ?? [...PAST.keys()].find((v) => (third ? add_s(v) : v) === word) ?? ''
  }
  // "had to go", "has been" and "used to go" aren't about having or using.
  if (!PAST.has(verb) || UNFIT.test(rest) || (/^(have|use)$/.test(verb) && /^ (to|been|had)\b/.test(rest)) || / (to have|been)\b/.test(rest)) return null
  if (verb === 'have' && rest && PARTICIPLES.has(rest.trim().split(' ')[0])) return null
  const all: [past: boolean, not: boolean, text: string][] = [
    [false, false, will ? `${who} will ${verb}${rest}` : `${who} ${third ? add_s(verb) : verb}${rest}`],
    [false, true, `${who} ${will ? "won't" : dont} ${verb}${rest}`],
    [true, false, `${who} ${PAST.get(verb)}${rest}`],
    [true, true, `${who} didn't ${verb}${rest}`],
  ]
  return { mood: 'plain', past, not, others: say(all.filter((o) => o[0] !== past || o[1] !== not).map((o) => o[2])) }
}
