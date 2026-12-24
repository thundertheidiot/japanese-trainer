import type { Profile } from './store.ts'
import type { CheckRequest, CheckResult, GenerateRequest, PracticeSentence, StudyWord } from './types.ts'

export interface AiOptions {
  /** OpenAI-compatible API root, e.g. https://openrouter.ai/api/v1 or http://localhost:11434/v1. */
  baseUrl: string
  model: string
  apiKey?: string
}

export class AiError extends Error {}

const TUTOR =
  'You are a patient Japanese tutor for a beginner (around JLPT N5/N4). Reply with a single JSON object and nothing else.'

/** Far more than any answer asked for here. */
const MAX_REPLY = 1024 * 1024

async function readText(res: Response): Promise<string> {
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for await (const c of res.body ?? []) {
      size += c.length
      if (size > MAX_REPLY) break
      chunks.push(c)
    }
  } catch (e) {
    throw new AiError(`The AI service broke off its answer: ${e instanceof Error ? e.message : e}`)
  }
  if (size > MAX_REPLY) throw new AiError('The AI service sent far too long an answer.')
  return Buffer.concat(chunks).toString()
}

/** Asks for a JSON object. */
export async function chat(ai: AiOptions, prompt: string): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(`${ai.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(ai.apiKey && { authorization: `Bearer ${ai.apiKey}` }) },
      body: JSON.stringify({ model: ai.model, messages: [{ role: 'system', content: TUTOR }, { role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (e) {
    throw new AiError(`Can't reach the AI service: ${e instanceof Error ? e.message : e}`)
  }
  const body = await readText(res)
  if (!res.ok) throw new AiError(`The AI service answered ${res.status}: ${body.slice(0, 300)}`)
  try {
    return parseReply((JSON.parse(body) as { choices: { message: { content: string } }[] }).choices[0].message.content)
  } catch {
    throw new AiError("The AI's reply wasn't in the expected format. Try again.")
  }
}

/** The JSON object in a reply, which models like to wrap in prose or a code fence. */
export function parseReply(text: string): Record<string, unknown> {
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
}

const listWords = (words: StudyWord[]) => words.map((w, i) => `${i + 1}. ${w.text} (${w.reading}): ${w.meaning}`).join('\n')

/** Turns the 1-based word numbers in a reply back into ids. */
function idsOf(numbers: unknown, words: StudyWord[]): string[] {
  if (!Array.isArray(numbers)) return []
  return [...new Set(numbers.map((n) => words[Number(n) - 1]?.id).filter((id): id is string => !!id))]
}

export async function generate(ai: AiOptions, req: GenerateRequest, profile: Profile): Promise<PracticeSentence[]> {
  const mistakes = profile.sentenceMistakes.slice(0, 8).map((m) => {
    const p = m as unknown as { ja: string; answer: string; feedback: string }
    return `- ${p.ja} / answered "${p.answer}" / ${p.feedback}`
  })
  const reply = await chat(
    ai,
    `Write ${req.count} short, natural Japanese practice sentences.

Words the learner is studying:
${listWords(req.words)}

Rules:
- Every sentence uses at least one listed word; combine two or three when that sounds natural.
- Keep all other vocabulary and grammar very basic.
- Vary the topics and sentence patterns.
- Mark the reading of every kanji run in square brackets right after it: 学校[がっこう]へ行[い]きます。
${req.grammar ? `- Every sentence practises this grammar point: ${req.grammar}\n` : ''}${mistakes.length ? `\nRecent mistakes, to revisit where it fits:\n${mistakes.join('\n')}\n` : ''}${profile.notes.length ? `\nNotes about the learner:\n${profile.notes.slice(0, 5).map((n) => `- ${(n as unknown as { text: string }).text}`).join('\n')}\n` : ''}
Reply as {"sentences": [{"ja": "...", "en": "natural English translation", "words": [numbers of the listed words used]}]}`,
  )
  const list = Array.isArray(reply.sentences) ? (reply.sentences as Record<string, unknown>[]) : []
  const out = list
    .filter((s) => typeof s?.ja === 'string' && s.ja && typeof s.en === 'string' && s.en)
    .map((s) => ({ ja: s.ja as string, en: s.en as string, wordIds: idsOf(s.words, req.words) }))
    .slice(0, req.count)
  if (!out.length) throw new AiError("The AI didn't return any sentences. Try again.")
  return out
}

export async function check(ai: AiOptions, req: CheckRequest): Promise<CheckResult> {
  const toEnglish = req.direction === 'ja-en'
  const reply = await chat(
    ai,
    `The learner ${req.heard ? 'heard a Japanese sentence and wrote down what it means in English' : `translated a sentence into ${toEnglish ? 'English' : 'Japanese'}`}.

Japanese: ${req.sentence.ja}
English: ${req.sentence.en}
Shown to the learner: ${req.heard ? 'nothing, they only heard the Japanese' : `the ${toEnglish ? 'Japanese' : 'English'}`}.
Learner's answer: ${JSON.stringify(req.answer)}
${req.grammar ? `Grammar point being practised: ${req.grammar}\n` : ''}
Studied words in it:
${listWords(req.words)}

Judge the meaning, not the wording: any correct translation is fine${toEnglish ? '' : ', in kana, kanji or romaji'}. Ignore typos.
verdict: "correct"; "close" when the meaning is mostly there with a real mistake; "wrong" otherwise.
feedback: one to three short sentences to the learner in English. For a mistake, say what was ${req.heard ? 'misheard' : 'misread'} and why. Empty string if there's nothing to add.
missed: numbers of the studied words the answer got wrong or left out.

Reply as {"verdict": "...", "feedback": "...", "missed": []}`,
  )
  const verdict = reply.verdict
  if (verdict !== 'correct' && verdict !== 'close' && verdict !== 'wrong') throw new AiError("The AI's reply wasn't in the expected format. Try again.")
  return { verdict, feedback: typeof reply.feedback === 'string' ? reply.feedback : '', missedIds: idsOf(reply.missed, req.words) }
}
