/**
 * Wrong labels for "what does this piece do?", the question for a point nothing better can be asked
 * about. Import it through grammar.ts.
 */
import { GRAMMAR } from './grammar-points.ts'

const lists = (text: string[]) => text.map((line) => line.split(' '))

/** Labels come from points of the same sort: a particle next to verb endings would give itself away. */
const SORTS = lists([
  'wa ka no mo ne yo ga ga-suki o ni-place ni-goal e ni-time de-place de-means to-with to-and kara-from made ni-person yori na-adj',
  'desu da janai datta kunai katta janakatta aru-iru masu masen mashita masendeshita kudasai dict nai ta nakatta tai mashou masenka te-kudasai te-iru te-mo-ii te-wa-ikenai naide-kudasai naru you nakereba koto-dekiru can ta-koto tsumori you-to-omou hou-ga-ii nakute-mo-ii te-ageru te-kureru te-morau te-miru te-shimau te-oku sugiru yasui-nikui you-ni-naru kamoshirenai deshou sou-looks sou-hear hazu passive causative',
  'i-adj te te-kara kara-because node kedo toki mae-ato relative to-quote tara koto-no nagara naide tari ba to-when noni shi tame ni-iku',
])

/** Points whose labels could both be said of one piece. They're never offered against each other. */
const ALIKE = lists([
  // Where, when and with what: the English words overlap.
  'ni-place ni-goal e ni-time ni-person de-place de-means to-with made kara-from no',
  'wa ga ga-suki o',
  // 友達に会う, バスに乗る, 彼と結婚する: English makes these the object.
  'o ni-person ni-goal to-with',
  'wa mo to-and',
  'to-with to-and',
  'desu da masu dict',
  'janai kunai masen nai masenka naide-kudasai te-wa-ikenai',
  'datta katta mashita ta',
  // 時間がなかった is a かった that says "not".
  'katta janakatta nakatta masendeshita',
  'mashou you masenka',
  'ka ne',
  'kudasai te-kudasai naide-kudasai masenka',
  'i-adj relative to-quote',
  'na-adj no',
  'te te-kara mae-ato toki tara',
  // 〜て can give a reason too.
  'te kara-because node',
  'te kedo',
  'koto-dekiru can te-mo-ii you-ni-naru',
  'tsumori you-to-omou mashou you tai masu dict masenka',
  'hou-ga-ii nakereba te-wa-ikenai hazu te-mo-ii',
  'nakute-mo-ii te-mo-ii janai kunai masen nai',
  'te-ageru te-kureru te-morau causative',
  'te-morau passive',
  // "It should", "probably" and "might" are all guesses, and "it is" may only sound surer.
  'kamoshirenai deshou hazu sou-looks sou-hear desu da masu dict',
  'you-ni-naru naru',
  'te-shimau mashita ta te-kara',
  'te-miru te-oku masu dict',
  'sugiru yasui-nikui',
  'koto-no relative i-adj to-quote',
  'ba to-when tara toki',
  'noni kedo',
  'tame ni-iku',
  'shi te tari kara-because node',
  'nagara te toki naide',
  'tame kara-because node',
])

/** These leave their ending outside: い in いました. A label for the ending, like "was", would be half right. */
const BARE = 'te-iru aru-iru tai naru koto-dekiru can ta-koto you-to-omou te-ageru te-kureru te-morau te-miru te-shimau te-oku sugiru you-ni-naru passive causative'.split(' ')
const ENDINGS = 'desu da masu dict janai kunai masen nai datta katta mashita ta janakatta masendeshita nakatta'.split(' ')

const alike = (a: string, b: string) =>
  ALIKE.some((list) => list.includes(a) && list.includes(b)) || (BARE.includes(a) && ENDINGS.includes(b)) || (BARE.includes(b) && ENDINGS.includes(a))
const labelOf = new Map(GRAMMAR.map((p) => [p.id, p.short]))

/** Up to three labels that are wrong for the point, given what else is found on the same tokens. */
export function wrongLabels(id: string, alsoThere: string[], shuffle: (ids: string[]) => string[]): string[] {
  const sort = SORTS.find((list) => list.includes(id)) ?? []
  const wrong = shuffle(sort.filter((other) => other !== id && !alike(id, other) && !alsoThere.includes(other)))
  // Two labels that mean the same can't both be right, so seeing both would rule them out.
  const varied = wrong.filter((a, i) => !wrong.slice(0, i).some((b) => alike(a, b)))
  return [...new Set([...varied, ...wrong])].slice(0, 3).map((other) => labelOf.get(other)!)
}
