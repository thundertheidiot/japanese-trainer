/** What particles do in a sentence. Each job is a point of the grammar syllabus, so に has several. */

/** In a fixed order, so that a hand learns where they are. */
export const PARTICLES = ['は', 'が', 'を', 'に', 'で', 'と', 'へ', 'の', 'も', 'から', 'まで'] as const

export type JobId =
  | 'topic' | 'too' | 'object' | 'goal' | 'onto' | 'person' | 'giver' | 'be-at' | 'place' | 'means' | 'with' | 'from' | 'until'
  | 'clock' | 'day' | 'bare' | 'there' | 'liked' | 'become' | 'owner' | 'and'

export interface Job {
  /** The id in GRAMMAR (server/grammar-points.ts). */
  point: string
  /** The one shown in the answer; '' for none. */
  particle: string
  /** Just as right. `point` is what using it shows you know, if anything. */
  also?: { particle: string; point?: string; note?: string }[]
  /** Possible Japanese, but with another shade than was asked for: neither right nor wrong. */
  maybe?: Record<string, string>
  /** What the word does here, to think of the particle by. Doesn't name it. */
  asks: string
  /** The rule. */
  why: string
  /** Where it goes in the Japanese, small first, before the verb's own words in the order of the frame. */
  order: number
}

const TOPIC = 'は is possible, but makes this the topic, as in "as for…". Which particle says what it does?'

export const JOBS: Record<JobId, Job> = {
  topic: {
    point: 'wa', particle: 'は', order: 0, asks: 'who or what the sentence is about', why: 'は marks who or what the sentence is about.',
    also: [{ particle: 'が', note: 'が works too. It stresses that it is this one and nobody else; は is the usual choice.' }],
  },
  too: { point: 'mo', particle: 'も', order: 0, asks: 'the one this is true of too', why: 'も means "too". It takes the place of は.' },
  bare: { point: 'ni-time', particle: '', order: 1, asks: 'a time that moves along with today', why: 'Times counted from now, such as yesterday, tomorrow and every day, take no particle.', also: [{ particle: 'は' }] },
  day: { point: 'ni-time', particle: 'に', order: 1, asks: 'a day you can point to in a calendar', why: 'に marks a time you can point to on a calendar or clock. After days of the week it can be left out.', also: [{ particle: '' }, { particle: 'は' }] },
  clock: { point: 'ni-time', particle: 'に', order: 2, asks: 'the time on the clock when it happens', why: 'に marks a time you can point to on a clock or calendar.', maybe: { は: TOPIC } },
  from: { point: 'kara-from', particle: 'から', order: 3, asks: 'where or when it starts', why: 'から marks where or when something starts.' },
  until: { point: 'made', particle: 'まで', order: 4, asks: 'where or when it ends', why: 'まで marks where or when something ends: until, as far as.' },
  place: { point: 'de-place', particle: 'で', order: 5, asks: 'the place where the action happens', why: 'で marks the place where someone does something. に is only for where something is or ends up.' },
  with: { point: 'to-with', particle: 'と', order: 6, asks: 'who it is done together with', why: 'と marks the person you do something together with.' },
  means: { point: 'de-means', particle: 'で', order: 7, asks: 'what is used to do it', why: 'で marks what you use to do something: a vehicle, a tool or a language.' },
  goal: {
    point: 'ni-goal', particle: 'に', order: 8, asks: 'where the movement ends up', why: 'に marks the place you go to and arrive at.',
    also: [{ particle: 'へ', point: 'e' }],
    maybe: { まで: 'まで is possible, but says "as far as". Which one simply marks where you are going?', は: TOPIC },
  },
  onto: { point: 'ni-goal', particle: 'に', order: 8, asks: 'where something or someone ends up', why: 'に marks what you get into or onto, and where you put something.' },
  person: { point: 'ni-person', particle: 'に', order: 8, asks: 'the person the action is directed at', why: 'に marks the person you give, tell, show or ask something.' },
  giver: { point: 'kara-from', particle: 'から', order: 8, asks: 'who it comes from', why: 'から marks where something comes from.', also: [{ particle: 'に', note: 'に works too: with receiving and hearing, the person it comes from can take either.' }] },
  'be-at': { point: 'ni-place', particle: 'に', order: 8, asks: 'where someone or something simply is', why: 'に marks where someone or something is, rather than where something is done, so not で.' },
  object: { point: 'o', particle: 'を', order: 8, asks: 'what the action is done to', why: 'を marks what the action is done to.', maybe: { は: TOPIC } },
  there: { point: 'ga', particle: 'が', order: 8, asks: 'the thing that turns out to be there, as news', why: 'が marks what is there when you first mention it: "there is a…". は would mean one you were already talking about: "the…".' },
  liked: { point: 'ga-suki', particle: 'が', order: 8, asks: 'what sets off the liking, wanting or understanding', why: 'With 好き, ほしい, 分かる and できる, the thing takes が. English makes it the object, Japanese does not.', maybe: { は: TOPIC } },
  become: { point: 'naru', particle: 'に', order: 8, asks: 'what someone turns into', why: 'With なる, に marks what someone or something becomes.' },
  owner: { point: 'no', particle: 'の', order: 8, asks: 'whose it is', why: 'の links two nouns. The owner comes first, then の, then the thing.' },
  and: { point: 'to-and', particle: 'と', order: 8, asks: 'the first of two things listed', why: 'と joins nouns into a list. The last one takes the particle for all of them.' },
}
