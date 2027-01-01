import { AiError, AiForgotten, ask, type AiOptions } from './ai.ts'
import { customInstructions, withCustom } from './custom.ts'
import { chooseGrammar, FORM_POINTS, GRAMMAR, metGrammar, PARTICLE_POINTS } from './grammar.ts'
import { studyDay } from './schedule.ts'
import type { Store } from './store.ts'
import type { CheckRequest, CheckResult, DuelSentence, DuelSentencesRequest, GenerateRequest, PracticeConversation, PracticeSentence, StudyWord } from './types.ts'

/** What has a drill of its own, so a mistake with it can come back there. */
const DRILLED = GRAMMAR.filter((g) => PARTICLE_POINTS.includes(g.id) || FORM_POINTS.includes(g.id))
const MAX_MISSED = 3
/** When the AI gives none: the second try is there either way. */
const NO_HINT = 'Something is still off. Read it through once more.'

/** Everything that is the same for every request, so it's cached for the whole conversation. */
const INSTRUCTIONS = `You are a patient Japanese tutor for a beginner (around JLPT N5/N4). In this conversation you write practice sentences and check the learner's answers. Reply to every message with a single JSON object and nothing else.

Asked to write sentences, write short, natural Japanese ones:
- Every sentence uses at least one listed word; combine two or three when that sounds natural.
- Keep all other vocabulary very basic. As for grammar, keep to what the request says the learner knows, or to the very basics when it doesn't say.
- Vary the topics and sentence patterns, and don't repeat sentences from earlier in the conversation.
- Come back to what the learner got wrong where it fits.
- Mark the reading of every kanji run in square brackets right after it: 学校[がっこう]へ行[い]きます。
Reply as {"sentences": [{"ja": "...", "en": "natural English translation", "words": [numbers of the listed words used]}]}

Asked to check an answer, judge the meaning, not the wording: any correct translation is fine, and Japanese may be in kana, kanji or romaji. Ignore typos. Judge every answer by itself, however the earlier ones went.
Judge Japanese as a native speaker would. Leaving out what is clear from context is natural and no mistake: 私, "you", or whose relative it is (母は元気です is right for "My mother is well"). Neither is a missing よ or ね. Before you call a word wrong, see whether the answer can be read another way: 今日本に is 今 + 日本に as well as 今日 + 本に.
verdict: "correct"; "close" when the meaning is mostly there with a real mistake; "wrong" otherwise.
feedback: one to three short sentences to the learner in English. For a mistake, say what was misread, or misheard, and why; if they made the same one earlier in the conversation, you may point that out. Empty string if there's nothing to add.
missed: numbers of the studied words the answer got wrong, or left out although they were needed. Not ones that are left out naturally, or said with another word that fits. Empty when it's "correct".
Only for a translation into Japanese that isn't "correct":
grammar: ids from the list below of what the answer got wrong, at most ${MAX_MISSED}. Name what was needed there, not what was used instead: 友達に待ちます needs を, so o. Empty when only words were wrong.
hint: only for "close", one short sentence in English that says where the mistake is without giving away the right word, particle or form: "Check the particle after 駅." The learner sees it before the feedback, and then tries again.
Reply as {"verdict": "...", "feedback": "...", "missed": [], "grammar": [], "hint": ""}

Grammar ids:
${DRILLED.map((g) => `${g.id}: ${g.name}, ${g.short}`).join('\n')}`

/** Everything is sent to the model again with each turn, cached or not, so a conversation shouldn't go on forever. */
const MAX_TURNS = 40
const CONVERSATION = 'practice-conversation'

interface Conversation {
  /** The AI's latest reply. */
  id: string
  day: string
  model: string
  turns: number
  /** When the last request was sent: the cache runs from there. */
  at: number
  tokens: number
  cached: number
  /** The learner's own instructions it started with. They stay, or nothing of it would be cached any more. */
  custom?: string
}

/**
 * How long the cache lasts after each request. Only known for albedo's Claude subscription profile, where it
 * asks for an hour; the others don't promise a time.
 */
const cacheLife = (model: string) => (model.startsWith('claude/') ? 60 * 60 * 1000 : null)

/** The conversation the next request goes on with, if there is one. */
function current(store: Store, model: string, now: number): Conversation | null {
  const c = store.setting<Conversation>(CONVERSATION)
  return c && c.day === studyDay(now) && c.model === model && c.turns < MAX_TURNS ? c : null
}

export function conversation(store: Store, model: string, now = Date.now()): PracticeConversation | null {
  const c = current(store, model, now)
  if (!c) return null
  const age = Math.max(0, now - (c.at ?? 0))
  const life = cacheLife(model)
  return { turns: c.turns, tokens: c.tokens ?? 0, cached: c.cached ?? 0, age, cacheLeft: life && Math.max(0, life - age) }
}

/** The next request starts a new conversation. */
export const forget = (store: Store): void => store.setSetting(CONVERSATION, null)

const listWords = (words: StudyWord[]) => words.map((w, i) => `${i + 1}. ${w.text} (${w.reading}): ${w.meaning}`).join('\n')

/** Turns the 1-based word numbers in a reply back into ids. */
function idsOf(numbers: unknown, words: StudyWord[]): string[] {
  if (!Array.isArray(numbers)) return []
  return [...new Set(numbers.map((n) => words[Number(n) - 1]?.id).filter((id): id is string => !!id))]
}

/** What the AI should know from before this conversation. */
function background(store: Store): string {
  const { sentenceMistakes, notes } = store.profile()
  const mistakes = sentenceMistakes.slice(0, 8).map((m) => {
    const p = m as unknown as { ja: string; answer: string; feedback: string }
    return `- ${p.ja} / answered "${p.answer}" / ${p.feedback}`
  })
  const about = notes.slice(0, 5).map((n) => `- ${(n as unknown as { text: string }).text}`)
  return `${mistakes.length ? `The learner's recent mistakes:\n${mistakes.join('\n')}\n\n` : ''}${about.length ? `Notes about the learner:\n${about.join('\n')}\n\n` : ''}`
}

/** One conversation a day for writing sentences and checking answers, so the AI knows how the earlier ones went. */
async function say(ai: AiOptions, store: Store, input: string, now = Date.now()): Promise<Record<string, unknown>> {
  const open = current(store, ai.model, now)
  let custom = open ? open.custom : customInstructions(store).sentences
  const start = () => ask(ai, withCustom(INSTRUCTIONS, custom), background(store) + input)
  let turns = (open?.turns ?? 0) + 1
  const reply = await (open
    ? ask(ai, withCustom(INSTRUCTIONS, custom), input, open.id).catch((e) => {
        if (!(e instanceof AiForgotten)) throw e
        turns = 1
        custom = customInstructions(store).sentences
        return start()
      })
    : start())
  // Told to start fresh while the AI was busy: then this one isn't gone on with.
  if (!open || store.setting(CONVERSATION))
    store.setSetting(CONVERSATION, {
      id: reply.id, day: studyDay(now), model: ai.model, turns, at: now, tokens: reply.tokens, cached: reply.cached, custom,
    } satisfies Conversation)
  return reply.json
}

/** Which grammar sentences may use. In every request, as it changes in the course of a day. */
function grammarFor(store: Store, now = Date.now()): string {
  const stats = store.grammarStats()
  const met = metGrammar(stats)
  if (!met.length) return ''
  const { practise } = chooseGrammar(stats, now)
  return `\n\nGrammar the learner knows: ${met.map((g) => g.name).join('、')}. Use all of it, not just the easiest, where it sounds natural.${practise.length ? ` These they are still practicing, so use some of them: ${practise.map((g) => `${g.name} (${g.short})`).join('; ')}.` : ''}`
}

export async function generate(ai: AiOptions, store: Store, req: GenerateRequest): Promise<PracticeSentence[]> {
  const reply = await say(
    ai,
    store,
    `Write ${req.count} practice sentences.${req.grammar ? ` Every one practises this grammar point: ${req.grammar}` : ''}${grammarFor(store)}

Words the learner is studying:
${listWords(req.words)}`,
  )
  const list = Array.isArray(reply.sentences) ? (reply.sentences as Record<string, unknown>[]) : []
  const out = list
    .filter((s) => typeof s?.ja === 'string' && s.ja && typeof s.en === 'string' && s.en)
    .map((s) => ({ ja: s.ja as string, en: s.en as string, wordIds: idsOf(s.words, req.words) }))
    .slice(0, req.count)
  if (!out.length) throw new AiError("The AI didn't return any sentences. Try again.")
  return out
}

/** New sentences for a duel, as the ones on the cards are soon known by their look. */
export async function duelSentences(ai: AiOptions, store: Store, { words, count }: DuelSentencesRequest): Promise<DuelSentence[]> {
  const reply = await say(
    ai,
    store,
    `Write sentences for a quiz on two words the learner keeps mixing up. They see one sentence with one of the words marked, and pick which of the two meanings it has.

For each word, write ${count} sentence${count > 1 ? 's' : ''} using it and not the other one. Wrap the word, in the form it has there, in <b></b>: <b>行[い]きました</b>. Where it stays natural, choose a situation that would fit either word, so that only reading the marked word tells which it is.${grammarFor(store)}
Reply as {"sentences": [{"word": number of the word, "ja": "...", "en": "..."}]}

The words:
${listWords(words)}`,
  )
  const list = Array.isArray(reply.sentences) ? (reply.sentences as Record<string, unknown>[]) : []
  return list.flatMap((s) => {
    const word = words[Number(s?.word) - 1]
    if (!word || typeof s.ja !== 'string' || !/<b>[^<]+<\/b>/.test(s.ja) || typeof s.en !== 'string' || !s.en) return []
    return [{ wordId: word.id, ja: s.ja, en: s.en }]
  })
}

export async function check(ai: AiOptions, store: Store, req: CheckRequest): Promise<CheckResult> {
  const toEnglish = req.direction === 'ja-en'
  const reply = await say(
    ai,
    store,
    `Check an answer. The learner ${req.heard ? 'heard a Japanese sentence and wrote down what it means in English' : `translated a sentence into ${toEnglish ? 'English' : 'Japanese'}`}.

Japanese: ${req.sentence.ja}
English: ${req.sentence.en}
Shown to the learner: ${req.heard ? 'nothing, they only heard the Japanese' : `the ${toEnglish ? 'Japanese' : 'English'}`}.
Learner's answer: ${JSON.stringify(req.answer)}
${req.first ? `This is their second try, after the hint. The first was ${JSON.stringify(req.first)}.\n` : ''}${req.grammar ? `Grammar point being practised: ${req.grammar}\n` : ''}
Studied words in it:
${listWords(req.words)}`,
  )
  const verdict = reply.verdict
  if (verdict !== 'correct' && verdict !== 'close' && verdict !== 'wrong') throw new AiError("The AI's reply wasn't in the expected format. Try again.")
  const result: CheckResult = { verdict, feedback: typeof reply.feedback === 'string' ? reply.feedback : '', missedIds: verdict === 'correct' ? [] : idsOf(reply.missed, req.words) }
  if (toEnglish || verdict === 'correct') return result
  const named = Array.isArray(reply.grammar) ? reply.grammar : []
  const missedGrammar = DRILLED.filter((g) => named.includes(g.id)).map((g) => g.id).slice(0, MAX_MISSED)
  const hint = verdict === 'close' && !req.first ? (typeof reply.hint === 'string' && reply.hint.trim()) || NO_HINT : ''
  return { ...result, ...(missedGrammar.length && { missedGrammar }), ...(hint && { hint }) }
}
