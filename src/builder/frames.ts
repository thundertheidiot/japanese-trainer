import type { JobId } from './jobs'

/** A place for a word next to a verb. */
export interface Slot {
  job: JobId
  /** Tags of the nouns that fit. */
  of: string
  /** English in front of it. Places have their own ("at school"), unless this is set. */
  prep?: string
  /** Only there now and then. */
  extra?: boolean
  /** What is special about this verb, after the rule. */
  why?: string
  /** Nouns that need an owner here to make sense. */
  owned?: string[]
  /** Somebody's would be odd: 田中さんの手紙を書く. */
  nobodys?: boolean
  /** Its question would make poor English. */
  noAsking?: boolean
  /** Not right, but not wrong either with this verb. */
  maybe?: Record<string, string>
}

export interface Frame {
  id: string
  /** The verb up to ます; whole forms for what isn't a verb. */
  stem: string
  /** As in a dictionary, and how it's found among the studied words. */
  dict: string
  gloss: string
  /** wait, waits, waited. Left out with いる and ある. */
  en?: [base: string, third: string, past: string]
  /** After the topic. In the English, they come in this order. */
  slots: Slot[]
  /** Tags of who can do it. Without, nobody is named: "there is…". */
  who: string | null
  /** No ます: what to put at the end for yes and no. */
  whole?: [yes: string, no: string]
  /** Lasts, so there's only now, and no times. */
  lasting?: boolean
  /** Done once rather than as a habit: "will give", not "gives every day". */
  once?: boolean
  /** Can happen at a time on the clock. */
  clock?: boolean
}

const PLACE = (of: string): Slot => ({ job: 'place', of, extra: true })
const WITH: Slot = { job: 'with', of: 'person', prep: 'with', extra: true }
/** 母へ手紙を書く is fine too, but not what this is about. */
const TOWARDS = { へ: 'へ is possible: it goes towards that person. Which one marks who gets it?' }
const BY: Slot = { job: 'means', of: 'vehicle', prep: 'by', extra: true }

/**
 * Verbs with the words they take. Everything in a sentence comes from here, so its right answers are known.
 * A slot must not allow a second reading of the English: ここに書く is "write it here", so 書く has no place.
 */
export const FRAMES: Frame[] = [
  // The object, also where English has a "for" or "at".
  { id: 'wait', stem: '待[ま]ち', dict: '待つ', gloss: 'to wait', who: 'who', en: ['wait', 'waits', 'waited'], slots: [{ job: 'object', of: 'person awaited', prep: 'for', why: '待つ needs no word for "for": who you wait for is the object.' }, PLACE('meet')] },
  { id: 'read', stem: '読[よ]み', dict: '読む', gloss: 'to read', who: 'who', en: ['read', 'reads', 'read'], slots: [{ job: 'object', of: 'read' }, PLACE('study room')] },
  { id: 'write', stem: '書[か]き', dict: '書く', gloss: 'to write', who: 'who', en: ['write', 'writes', 'wrote'], slots: [{ job: 'object', of: 'written', nobodys: true }, { job: 'person', of: 'person', prep: 'to', extra: true, maybe: TOWARDS }, { job: 'means', of: 'pen language', prep: 'in', extra: true }] },
  { id: 'watch', stem: '見[み]', dict: '見る', gloss: 'to watch', who: 'who', en: ['watch', 'watches', 'watched'], slots: [{ job: 'object', of: 'watched' }, PLACE('room'), WITH] },
  { id: 'look', stem: '見[み]', dict: '見る', gloss: 'to look at', who: 'who', en: ['look', 'looks', 'looked'], slots: [{ job: 'object', of: 'looked', prep: 'at', why: '見る needs no word for "at": what you look at is the object.' }] },
  { id: 'eat', stem: '食[た]べ', dict: '食べる', gloss: 'to eat', who: 'who', en: ['eat', 'eats', 'ate'], clock: true, slots: [{ job: 'object', of: 'food' }, PLACE('eat room'), WITH] },
  { id: 'drink', stem: '飲[の]み', dict: '飲む', gloss: 'to drink', who: 'who', en: ['drink', 'drinks', 'drank'], slots: [{ job: 'object', of: 'drink' }, PLACE('eat room'), WITH] },
  { id: 'buy', stem: '買[か]い', dict: '買う', gloss: 'to buy', who: 'who', en: ['buy', 'buys', 'bought'], once: true, slots: [{ job: 'object', of: 'bought', nobodys: true }, PLACE('shop')] },
  { id: 'use', stem: '使[つか]い', dict: '使う', gloss: 'to use', who: 'who', en: ['use', 'uses', 'used'], slots: [{ job: 'object', of: 'used', why: 'With 使う, the tool itself is the object. で is for a tool that helps with another action.' }] },
  { id: 'study', stem: '勉強[べんきょう]し', dict: '勉強する', gloss: 'to study', who: 'who', en: ['study', 'studies', 'studied'], slots: [{ job: 'object', of: 'language' }, PLACE('study room place'), WITH] },
  { id: 'think', stem: '考[かんが]え', dict: '考える', gloss: 'to think about', who: 'who', en: ['think', 'thinks', 'thought'], once: true, slots: [{ job: 'object', of: 'heard said', prep: 'about', owned: ['名前', '話'], why: '考える needs no word for "about": what you think about is the object.' }] },

  // People: the other side of the action
  { id: 'meet', stem: '会[あ]い', dict: '会う', gloss: 'to meet', who: 'who', en: ['meet', 'meets', 'met'], slots: [{ job: 'person', of: 'person', why: 'In Japanese you "meet to" someone, so 会う takes に and never を.', maybe: { と: 'と is possible, and sounds like you had arranged it. 会う has another particle for whom you meet.' } }, PLACE('meet')] },
  { id: 'ask', stem: '聞[き]き', dict: '聞く', gloss: 'to ask', who: 'who', en: ['ask', 'asks', 'asked'], once: true, slots: [{ job: 'person', of: 'person', why: 'With 聞く, the person you ask takes に. を is for what you ask.', noAsking: true }, { job: 'object', of: 'told', owned: ['名前'] }] },
  { id: 'teach', stem: '教[おし]え', dict: '教える', gloss: 'to teach', who: 'who', en: ['teach', 'teaches', 'taught'], slots: [{ job: 'person', of: 'person', noAsking: true }, { job: 'object', of: 'language' }, PLACE('study place')] },
  { id: 'say', stem: '言[い]い', dict: '言う', gloss: 'to say', who: 'who', en: ['say', 'says', 'said'], once: true, slots: [{ job: 'object', of: 'said', owned: ['名前'] }, { job: 'person', of: 'person', prep: 'to', maybe: TOWARDS }] },
  { id: 'give', stem: 'あげ', dict: 'あげる', gloss: 'to give', who: 'who', en: ['give', 'gives', 'gave'], once: true, slots: [{ job: 'object', of: 'gift' }, { job: 'person', of: 'person', prep: 'to', maybe: TOWARDS }] },
  { id: 'give-me', stem: 'くれ', dict: 'くれる', gloss: 'to give (to me)', who: 'person', en: ['give', 'gives', 'gave'], once: true, slots: [{ job: 'object', of: 'gift' }, { job: 'person', of: 'me', prep: 'to', noAsking: true, why: 'くれる is giving towards me. I am the one who gets it, so に.' }] },
  { id: 'receive', stem: 'もらい', dict: 'もらう', gloss: 'to receive', who: 'who', en: ['get', 'gets', 'got'], once: true, slots: [{ job: 'object', of: 'gift' }, { job: 'giver', of: 'person', prep: 'from' }] },
  { id: 'hear', stem: '聞[き]き', dict: '聞く', gloss: 'to hear', who: 'who', en: ['hear', 'hears', 'heard'], once: true, slots: [{ job: 'object', of: 'heard' }, { job: 'giver', of: 'person', prep: 'from' }] },
  { id: 'talk', stem: '話[はな]し', dict: '話す', gloss: 'to talk', who: 'who', en: ['talk', 'talks', 'talked'], slots: [{ job: 'with', of: 'person', prep: 'with', why: 'Talking goes both ways, so 話す takes と.', maybe: { に: 'に is possible for talking to someone. Which one says you talk with each other?' } }, { job: 'means', of: 'language', prep: 'in', extra: true, maybe: { を: 'を is possible with 話す: "speak Japanese". Which one says what the talk is held in?' } }, PLACE('meet')] },

  // Moving, and where it ends up
  { id: 'go', stem: '行[い]き', dict: '行く', gloss: 'to go', who: 'who', en: ['go', 'goes', 'went'], clock: true, slots: [{ job: 'goal', of: 'goal', owned: ['家'] }, BY, WITH] },
  { id: 'come', stem: '来[き]', dict: '来る', gloss: 'to come', who: 'person', en: ['come', 'comes', 'came'], clock: true, slots: [{ job: 'goal', of: 'come' }, BY, WITH] },
  { id: 'return', stem: '帰[かえ]り', dict: '帰る', gloss: 'to go back', who: 'who', en: ['go back', 'goes back', 'went back'], clock: true, slots: [{ job: 'goal', of: 'back' }, BY, WITH] },
  { id: 'ride', stem: '乗[の]り', dict: '乗る', gloss: 'to get on, to ride', who: 'who', en: ['get', 'gets', 'got'], slots: [{ job: 'onto', of: 'ridden', prep: 'on', why: 'You get onto it, so 乗る takes に. で would be for going somewhere by it.' }, PLACE('stop')] },
  { id: 'enter', stem: '入[はい]り', dict: '入る', gloss: 'to enter', who: 'who', en: ['go', 'goes', 'went'], once: true, slots: [{ job: 'onto', of: 'enter building', prep: 'into', why: 'You end up inside, so 入る takes に.', maybe: { へ: 'へ is possible, but only says which way. Which one marks where you end up?' } }] },
  { id: 'put', stem: '置[お]き', dict: '置く', gloss: 'to put', who: 'who', en: ['put', 'puts', 'put'], once: true, slots: [{ job: 'object', of: 'small' }, { job: 'onto', of: 'surface spot seat', why: 'The place is where the thing ends up, so 置く takes に, not で.', maybe: { へ: 'へ is possible, but only says which way. Which one marks where it ends up?' } }] },
  { id: 'sit', stem: '座[すわ]り', dict: '座る', gloss: 'to sit down', who: 'who', en: ['sit down', 'sits down', 'sat down'], once: true, slots: [{ job: 'be-at', of: 'seat', why: 'Sitting down puts you on it, and there you are, so 座る takes に too.' }] },
  { id: 'walk', stem: '歩[ある]き', dict: '歩く', gloss: 'to walk', who: 'who', en: ['walk', 'walks', 'walked'], slots: [{ job: 'from', of: 'walk', prep: 'from', noAsking: true }, { job: 'until', of: 'walk', prep: 'to', noAsking: true, maybe: { に: 'に can be heard here, but which one pairs up with から for "from… to…"?', へ: 'へ can be heard here, but which one pairs up with から for "from… to…"?' } }, WITH] },

  // Being somewhere, and doing something somewhere
  { id: 'live', stem: '住[す]んでい', dict: '住む', gloss: 'to live (somewhere)', who: 'who', en: ['live', 'lives', 'lived'], lasting: true, slots: [{ job: 'be-at', of: 'live', why: 'Living counts as being somewhere, so 住む takes に.' }] },
  { id: 'be', stem: 'い', dict: 'いる', gloss: 'to be (people, animals)', who: 'person', slots: [{ job: 'be-at', of: 'goal place spot' }] },
  { id: 'there-someone', stem: 'い', dict: 'いる', gloss: 'to be there (people, animals)', who: null, slots: [{ job: 'be-at', of: 'building room outside' }, { job: 'there', of: 'animal there' }] },
  { id: 'there-something', stem: 'あり', dict: 'ある', gloss: 'to be there (things)', who: null, slots: [{ job: 'be-at', of: 'surface spot room' }, { job: 'there', of: 'small' }] },
  { id: 'there-building', stem: 'あり', dict: 'ある', gloss: 'to be there (things)', who: null, slots: [{ job: 'be-at', of: 'district spot yonder' }, { job: 'there', of: 'building' }] },
  { id: 'work', stem: '働[はたら]き', dict: '働く', gloss: 'to work', who: 'who', en: ['work', 'works', 'worked'], slots: [{ job: 'place', of: 'work live', why: 'Working is an action, so 働く takes で, unlike 住む.' }, WITH] },
  { id: 'work-hours', stem: '働[はたら]き', dict: '働く', gloss: 'to work', who: 'who', en: ['work', 'works', 'worked'], slots: [{ job: 'from', of: 'clock', prep: 'from' }, { job: 'until', of: 'clock', prep: 'until' }, PLACE('work')] },
  { id: 'get-up', stem: '起[お]き', dict: '起きる', gloss: 'to get up', who: 'who', en: ['get up', 'gets up', 'got up'], slots: [{ job: 'clock', of: 'clock', prep: 'at' }] },
  { id: 'go-to-bed', stem: '寝[ね]', dict: '寝る', gloss: 'to go to bed', who: 'who', en: ['go to bed', 'goes to bed', 'went to bed'], slots: [{ job: 'clock', of: 'clock', prep: 'at' }] },

  // が for what isn't an object in Japanese
  { id: 'like', stem: '', dict: '好き', gloss: 'liked', who: 'who', en: ['like', 'likes', 'liked'], lasting: true, whole: ['好[す]きです', '好[す]きじゃないです'], slots: [{ job: 'liked', of: 'liked' }] },
  { id: 'love', stem: '', dict: '大好き', gloss: 'loved', who: 'who', en: ['love', 'loves', 'loved'], lasting: true, whole: ['大好[だいす]きです', ''], slots: [{ job: 'liked', of: 'liked' }] },
  { id: 'understand', stem: '分[わ]かり', dict: '分かる', gloss: 'to understand', who: 'who', en: ['understand', 'understands', 'understood'], lasting: true, slots: [{ job: 'liked', of: 'grasped', noAsking: true, why: '分かる is more like "to be clear": what is clear takes が.' }] },
  { id: 'want', stem: '', dict: 'ほしい', gloss: 'wanted', who: 'me', en: ['want', 'wants', 'wanted'], lasting: true, whole: ['ほしいです', 'ほしくないです'], slots: [{ job: 'liked', of: 'wanted' }] },
  { id: 'become', stem: 'なり', dict: 'なる', gloss: 'to become', who: 'who', en: ['become', 'becomes', 'became'], once: true, slots: [{ job: 'become', of: 'job', maybe: { と: 'と is possible in formal writing. Which one is used every day?' } }] },
]
