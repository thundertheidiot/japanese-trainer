import { AiError, AiForgotten, ask, type AiOptions } from './ai.ts'
import { studyDay } from './schedule.ts'
import type { Store } from './store.ts'
import type { CheckRequest, CheckResult, GenerateRequest, PracticeSentence, StudyWord } from './types.ts'

/** Everything that is the same for every request, so it's cached for the whole conversation. */
const INSTRUCTIONS = `You are a patient Japanese tutor for a beginner (around JLPT N5/N4). In this conversation you write practice sentences and check the learner's answers. Reply to every message with a single JSON object and nothing else.

Asked to write sentences, write short, natural Japanese ones:
- Every sentence uses at least one listed word; combine two or three when that sounds natural.
- Keep all other vocabulary and grammar very basic.
- Vary the topics and sentence patterns, and don't repeat sentences from earlier in the conversation.
- Come back to what the learner got wrong where it fits.
- Mark the reading of every kanji run in square brackets right after it: 学校[がっこう]へ行[い]きます。
Reply as {"sentences": [{"ja": "...", "en": "natural English translation", "words": [numbers of the listed words used]}]}

Asked to check an answer, judge the meaning, not the wording: any correct translation is fine, and Japanese may be in kana, kanji or romaji. Ignore typos. Judge every answer by itself, however the earlier ones went.
verdict: "correct"; "close" when the meaning is mostly there with a real mistake; "wrong" otherwise.
feedback: one to three short sentences to the learner in English. For a mistake, say what was misread, or misheard, and why; if they made the same one earlier in the conversation, you may point that out. Empty string if there's nothing to add.
missed: numbers of the studied words the answer got wrong or left out.
Reply as {"verdict": "...", "feedback": "...", "missed": []}`

/** Everything is sent to the model again with each turn, cached or not, so a conversation shouldn't go on forever. */
const MAX_TURNS = 40
const CONVERSATION = 'practice-conversation'

interface Conversation {
  /** The AI's latest reply. */
  id: string
  day: string
  model: string
  turns: number
}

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
  const day = studyDay(now)
  const c = store.setting<Conversation>(CONVERSATION)
  const open = c && c.day === day && c.model === ai.model && c.turns < MAX_TURNS ? c : null
  const start = () => ask(ai, INSTRUCTIONS, background(store) + input)
  let turns = (open?.turns ?? 0) + 1
  const reply = await (open
    ? ask(ai, INSTRUCTIONS, input, open.id).catch((e) => {
        if (!(e instanceof AiForgotten)) throw e
        turns = 1
        return start()
      })
    : start())
  store.setSetting(CONVERSATION, { id: reply.id, day, model: ai.model, turns } satisfies Conversation)
  return reply.json
}

export async function generate(ai: AiOptions, store: Store, req: GenerateRequest): Promise<PracticeSentence[]> {
  const reply = await say(
    ai,
    store,
    `Write ${req.count} practice sentences.${req.grammar ? ` Every one practises this grammar point: ${req.grammar}` : ''}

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
${req.grammar ? `Grammar point being practised: ${req.grammar}\n` : ''}
Studied words in it:
${listWords(req.words)}`,
  )
  const verdict = reply.verdict
  if (verdict !== 'correct' && verdict !== 'close' && verdict !== 'wrong') throw new AiError("The AI's reply wasn't in the expected format. Try again.")
  return { verdict, feedback: typeof reply.feedback === 'string' ? reply.feedback : '', missedIds: idsOf(reply.missed, req.words) }
}
