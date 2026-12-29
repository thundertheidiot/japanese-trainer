import { AiError, ask, type AiOptions, type AiReply } from './ai.ts'
import { customInstructions, withCustom } from './custom.ts'
import { chooseGrammar, findGrammar, GRAMMAR, metGrammar, type GrammarPoint } from './grammar.ts'
import { splitSkill, studyDay } from './schedule.ts'
import type { Store } from './store.ts'
import { Lexicon, newWords, parseMarkup, splitLine } from './story-words.ts'
import { tokenize, type RawToken } from './tokenizer.ts'
import type { StoryEpisode, StoryLine, StoryPerson, StoryQuestion, StoryReply, StoryRequest, StoryState, StorySteer, StudyWord } from './types.ts'

const MAX_WORDS = 2000
const MAX_UPCOMING = 10
const MAX_LINES = 26
const MAX_CAST = 8
const MAX_REWRITES = 2
/** Episodes whose summaries the AI gets to see. */
const REMEMBERED = 5
/** The same, for stories from before there was a summary of the whole. */
const REMEMBERED_WITHOUT = 30
const MAX_WEAK = 8
const WEAK_DAYS = 14
const MAX_NOTES = 5
const MAX_STEER = 500
const MAX_QUESTIONS = 4
const MAX_REPLIES = 20
export const MAX_REPLY = 500
const STEER = 'story-steer'

const INSTRUCTIONS = 'You are a patient Japanese tutor for a beginner (around JLPT N5/N4). Reply with a single JSON object and nothing else.'

const FIRST_CAST: StoryPerson[] = [
  { name: 'アン', about: 'a student from abroad who just moved to a small Japanese town; curious about everything' },
  { name: 'ケン', about: "Ann's friend from school; kind, always hungry, never on time" },
  { name: 'ミカ', about: "Ken's older sister, who knows everybody in town" },
  { name: 'モモ', about: "Ken's cat, who goes wherever it likes" },
]
/** Katakana can't be mistaken for part of a word, so the check can tell names apart. */
const NAME = /^[ァ-ヺー]{2,12}$/

/** What the AI wrote for a line, before it's checked. */
type Draft = Pick<StoryLine, 'speaker' | 'ja' | 'en'>

/** Writes the daily episodes, one at a time. */
export class Stories {
  #store: Store
  #writing: Promise<void> | null = null
  #failed: { day: string; error: string } | null = null
  #rewriting: StoryState['rewriting'] = null

  constructor(store: Store) {
    this.#store = store
  }

  state(now = Date.now()): StoryState {
    const today = studyDay(now)
    return {
      today,
      writing: !!this.#writing,
      rewriting: this.#rewriting,
      error: this.#failed?.day === today ? this.#failed.error : '',
      steer: this.steer(),
      episodes: this.#store.episodeList(),
    }
  }

  steer(): StorySteer {
    return this.#store.setting<StorySteer>(STEER) ?? { text: '', keep: false }
  }

  setSteer(steer: { text: string; keep: boolean }): void {
    this.#store.setSetting(STEER, { text: steer.text.trim().slice(0, MAX_STEER), keep: steer.keep })
  }

  /** Names of everybody in the story so far. */
  cast(): string[] {
    const last = this.#store.episodeList().at(0)
    return ((last && this.#store.episode(last.day)?.cast) || FIRST_CAST).map((p) => p.name)
  }

  /**
   * Starts on today's episode, unless it's there or being written. Doesn't wait for it: that can take
   * minutes, longer than proxies and phones keep a request open. False when there are no words to use.
   */
  write(ai: AiOptions, req: StoryRequest, now = Date.now(), written: (episode: StoryEpisode) => void = () => {}): boolean {
    const day = studyDay(now)
    if (this.#writing || this.#store.episode(day)) return true
    const cleaned = cleanRequest(req)
    if (!cleaned) return false
    this.#start(day, async (wish) => {
      const episode = await writeEpisode(ai, this.#store, cleaned, wish, day, now, this.#before())
      this.#store.addEpisode(episode)
      written(episode)
    })
    return true
  }

  /**
   * Writes the episode of a day and all later ones again, each going on from the new one before it. The old ones
   * stay until all are written, so a failure changes nothing. Like `write`, it doesn't wait.
   */
  rewrite(ai: AiOptions, req: StoryRequest, from: string, now = Date.now(), written: (episodes: StoryEpisode[]) => void = () => {}): boolean {
    if (this.#writing) return true
    const cleaned = cleanRequest(req)
    if (!cleaned) return false
    const days = this.#store.episodeList().map((e) => e.day).filter((d) => d >= from).reverse()
    this.#start(studyDay(now), async (wish) => {
      const before = this.#before(from)
      const fresh: StoryEpisode[] = []
      for (const day of days) {
        this.#rewriting = { at: fresh.length + 1, of: days.length }
        const episode = await writeEpisode(ai, this.#store, cleaned, wish, day, now, [...fresh.toReversed(), ...before], this.#store.episode(day)!)
        fresh.push(episode)
      }
      this.#store.replaceEpisodes(fresh)
      written(fresh)
    })
    return true
  }

  /** The latest episodes, or the latest before a day, newest first. */
  #before(day?: string): StoryEpisode[] {
    return this.#store.episodeList().filter((e) => !day || e.day < day).slice(0, REMEMBERED_WITHOUT).map((e) => this.#store.episode(e.day)!)
  }

  #start(day: string, work: (wish: string) => Promise<void>): void {
    this.#failed = null
    const { text: wish } = this.steer()
    this.#writing = work(wish)
      .then(() => {
        // It may have been changed meanwhile, for the next one.
        const latest = this.steer()
        if (latest.text === wish && !latest.keep) this.setSteer({ text: '', keep: false })
      })
      .catch((e) => {
        if (!(e instanceof AiError)) console.error(e)
        this.#failed = { day, error: e instanceof AiError ? e.message : 'Something went wrong on the server' }
      })
      .finally(() => (this.#writing = this.#rewriting = null))
  }
}

const text = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])

function clean(words: unknown, max: number): StudyWord[] {
  return list(words)
    .slice(0, max)
    .map((w) => ({ id: text(w.id, 60), text: text(w.text, 40), reading: text(w.reading, 60), meaning: text(w.meaning, 200) }))
    .filter((w) => w.id && w.text)
}

export const cleanWords = (words: unknown): StudyWord[] => clean(words, MAX_WORDS)

/** Null when there are no words to use. */
function cleanRequest(req: StoryRequest): StoryRequest | null {
  const words = clean(req.words, MAX_WORDS)
  if (!words.length) return null
  return { words, upcoming: clean(req.upcoming, MAX_UPCOMING), missed: Array.isArray(req.missed) ? req.missed.slice(0, MAX_WORDS) : [] }
}

const drafts = (v: unknown): Draft[] =>
  list(v)
    .map((l) => ({ speaker: text(l.speaker, 20).replace(/^\(?narrator\)?$/i, ''), ja: text(l.ja, 200), en: text(l.en, 300) }))
    .filter((l) => l.ja && l.en)

/** Studied words answered wrong lately, here or in Anki, most often first. Two right answers in a row clear a word here. */
function weakWords(store: Store, { words, missed = [] }: StoryRequest, now: number): StudyWord[] {
  const byId = new Map(words.map((w) => [w.id, w]))
  const byText = new Map<string, StudyWord>(words.flatMap((w) => w.reading.split('、').map((r) => [`vocab:${w.text}|${r}`, w] as const)))
  const answers = new Map<StudyWord, { misses: number; right: number }>()
  for (const e of store.all('SELECT item_id, correct FROM events WHERE at >= ? ORDER BY at', now - WEAK_DAYS * 24 * 60 * 60 * 1000)) {
    const { id } = splitSkill(e.item_id as string)
    const word = byId.get(id) ?? byText.get(id)
    if (!word) continue
    const a = answers.get(word) ?? { misses: 0, right: 0 }
    answers.set(word, e.correct ? { ...a, right: a.right + 1 } : { misses: a.misses + 1, right: 0 })
  }
  const score = new Map<StudyWord, number>()
  for (const [word, a] of answers) if (a.misses && a.right < 2) score.set(word, a.misses)
  for (const id of new Set(missed)) {
    const word = byId.get(id)
    if (word) score.set(word, (score.get(word) ?? 0) + 1)
  }
  // Ties are drawn, so a long list of misses doesn't bring the same words every day.
  return [...score]
    .map(([word, n]) => ({ word, n, tie: Math.random() }))
    .sort((a, b) => b.n - a.n || a.tie - b.tie)
    .slice(0, MAX_WEAK)
    .map((s) => s.word)
}

/** What makes an episode one that can be understood from its context. */
const SENSE = `Rules for the story. They matter most, more than using a certain word:
- Ordinary life in the real world. No magic, no strange or mysterious objects, no dreams, and animals don't talk. Only a wish of the learner can change this.
- One simple plot: somebody wants something ordinary, something ordinary gets in the way, and by the end it's settled.
- The first lines say where we are, who is there and what they want. When the place or time changes, a line says so.
- Every line follows from the ones before it. The learner works out what a line means from what is going on, so nothing happens without a reason they've read, and nobody mentions a thing or person that hasn't come up.
- Every sentence is something a Japanese person would really say in that situation, with things used for what they're for. この本でお母さんを呼びますか has good grammar and known words, but nobody calls their mother with a book: never write a sentence only because the words and the grammar allow it.
- Choose a plot that the words below are enough for. What can't be said naturally with them doesn't happen.`

/** `before` has the earlier episodes, newest first. `old` is the version that this one replaces. */
async function writeEpisode(ai: AiOptions, store: Store, req: StoryRequest, wish: string, day: string, now: number, before: StoryEpisode[], old?: StoryEpisode): Promise<StoryEpisode> {
  // The same for the rewrites, also if it's changed meanwhile.
  const instructions = withCustom(INSTRUCTIONS, customInstructions(store).story)
  const last = before.at(0)
  const past = before.slice(0, last?.soFar ? REMEMBERED : REMEMBERED_WITHOUT)
  const weak = weakWords(store, req, now)
  const notes = store.profile().notes.slice(0, MAX_NOTES).map((n) => text((n as unknown as { text: string }).text, 500))
  const stats = store.grammarStats()
  const { introduce, practise } = old ? plannedGrammar(old) : chooseGrammar(stats, now)
  const met = metGrammar(stats)
  let cast = last?.cast ?? FIRST_CAST
  const rules = `Words the learner knows:
${req.words.map((w) => (w.text === w.reading ? w.text : `${w.text}(${w.reading})`)).join('、')}

Rules for the Japanese:
- Use only those words, the names of the cast, numbers and basic particles and endings. A line may have at most ONE other word, and most lines should have none.
${req.upcoming.length ? `- For those other words, choose from what the learner studies next: ${req.upcoming.map((w) => `${w.text}(${w.reading}) ${w.meaning}`).join('; ')}\n` : ''}- Grammar the learner has met: ${met.map((g) => g.name).join('、') || 'nothing yet, apart from 〜です'}. Keep all other grammar simpler than this.
${introduce ? `- New today, to be used in two or three lines. Choose a plot in which people would say it anyway: ${describe(introduce)}\n` : ''}${practise.length ? `- To be used again, each at least once if it fits. Leave out what would sound forced:\n${practise.map((g) => `  ${describe(g)}`).join('\n')}\n` : ''}- Exactly one short, natural sentence per line.
- Mark the reading of every kanji run in square brackets right after it: 学校[がっこう]へ行[い]きます。`

  let said: AiReply = await ask(
    ai,
    instructions,
    `Write the ${last ? 'next' : 'first'} episode of an ongoing story for a learner of Japanese: ordinary days of a few people, warm and a little funny.

${SENSE}

Cast:
${cast.map((p) => `- ${p.name}: ${p.about}`).join('\n')}
${last?.soFar ? `\nThe story so far:\n${last.soFar}\n` : ''}${last ? `\n${last.soFar ? 'Latest' : 'Earlier'} episodes, oldest first:\n${past.toReversed().map((e) => `${e.number}. ${e.title}: ${e.summary}`).join('\n')}\n\nHow the last one ended:\n${last.lines.slice(-3).map((l) => `${l.speaker || '(narrator)'}: ${l.ja}`).join('\n')}\n\nDon't repeat them: this episode needs a different place, problem and kind of ending. Threads that break the rules for the story are over: don't go on with them.\n` : ''}${old ? `\nThe learner had an earlier version of this episode thrown away. Write a different one, without its plot. It was "${old.title}": ${old.summary}\n` : ''}${wish ? `\nWhat the learner wants from the story now. Follow it, even if the story has to change course, but keep to the rules for the Japanese:\n${wish}\n` : ''}${notes.length ? `\nNotes about the learner, to keep in mind where they matter for a story:\n${notes.map((n) => `- ${n}`).join('\n')}\n` : ''}
${rules}
${weak.length ? `\nWords the learner got wrong lately. Use ${weak.length > 3 ? 'at least three' : 'some'} of them where they fit the story, and leave out those that don't: ${weak.map((w) => `${w.text}(${w.reading}) ${w.meaning}`).join('; ')}\n` : ''}
Write 16 to 22 lines. They are shown as one block of text, so they have to read as one: narration that carries the story, with dialogue in between. You may bring in one new person if the story needs one. Names are always in katakana.

Reply as {"plan": "the plot in three or four English sentences, decided before the lines: who wants what and why, what gets in the way, how it's settled", "title": "short English title", "scene": "one plain English sentence for the learner to read first: who is where, and what they want. Not how it ends", "lines": [{"speaker": "name from the cast, or empty for the narrator", "ja": "...", "en": "literal English translation that keeps the tense and the grammar, as one sentence"}], "summary": "two or three English sentences on what happened, for whoever writes the next episode", "soFar": "the whole story up to and including this episode in at most 150 English words: what matters later", "cast": [{"name": "only someone new", "about": "a few English words"}], "questions": [{"question": "...", "options": ["the right answer", "a wrong one", "another wrong one"], "line": number of the line that says so, counting from 1}], "ask": {"speaker": "...", "ja": "...", "en": "..."}}

questions: ${MAX_QUESTIONS} short English ones about what happens in this episode and why, from different parts of it. Only someone who understood the line can tell: not from other questions, common sense or earlier episodes. The wrong answers fit the scene and are about as long as the right one.
ask: at the very end, one person of the cast turns to the reader with one easy, open question about the reader's own life or opinion that this episode brings up. One sentence, by the same rules for the Japanese.`,
  )
  const reply = said.json
  const written = drafts(reply.lines).slice(0, MAX_LINES)
  if (!written.length) throw new AiError("The AI didn't return a story. Try again.")
  const had = new Set(cast.map((p) => p.name))
  const joined = list(reply.cast)
    .map((p) => ({ name: text(p.name, 20), about: text(p.about, 200) }))
    .filter((p) => NAME.test(p.name) && !had.has(p.name))
  cast = [...cast, ...joined.slice(0, 1)].slice(0, MAX_CAST)

  const check = checker(req, cast)
  const [toReader] = drafts([reply.ask]).filter((d) => had.has(d.speaker) || cast.some((p) => p.name === d.speaker))
  const lines = await check(toReader ? [...written, toReader] : written)
  const asked = toReader && lines.pop()
  /** With a line left out, the numbers no longer say which one a question is about. */
  const questions = written.length === list(reply.lines).length ? plotQuestions(reply.questions, lines.length) : []
  const changed = new Set<number>()
  const isMissing = () => !!introduce && !uses(lines, introduce.id)

  // The first round is for the sense, which only the AI can judge, and always happens.
  for (let round = 0; round < MAX_REWRITES; round++) {
    const reread = round === 0
    const over = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.newWords > 1)
    const missing = isMissing()
    if (!reread && !over.length && !missing) break
    try {
      // The AI still has the rules, the words and what it wrote. A rewrite that didn't help wasn't used.
      said = await ask(
        ai,
        instructions,
        `${reread ? `Read the episode again as the learner, who has only these lines:
${lines.map((l, i) => `${i + 1}. ${l.speaker || '(narrator)'}: ${l.ja}`).join('\n')}

Look for lines that break the rules for the story: that nobody would say, that don't follow from the lines before, or where it isn't clear who does what or why. Rewrite those, so that the episode makes sense from start to end, by the same rules for the Japanese. Leave the others alone. If all is well, "lines" is empty.` : 'Some lines break the rules. Rewrite only those and keep the story going.'} Line numbers count from 1.
${over.length || missing ? `
To rewrite in any case, as they are now:
` : ''}${over.map(({ line, i }) => `- Line ${i + 1} (${line.ja}) has ${line.newWords} words the learner doesn't know: ${newWords(line.pieces).join('、')}. Keep at most one of them.`).join('\n')}
${missing ? `- Nothing uses ${describe(introduce!)}\n  Rewrite two lines where it's natural so that they do.\n` : ''}
Reply as {"lines": [{"number": line number, "speaker": "...", "ja": "...", "en": "..."}]}`,
        said.id,
      )
    } catch (e) {
      // A story with a hard line is better than none.
      if (e instanceof AiError) break
      throw e
    }
    const fixes = [
      ...new Map(
        list(said.json.lines).flatMap((l) => {
          const i = Number(l.number) - 1
          const [draft] = drafts([l])
          return draft && lines[i] ? [[i, { i, draft }] as const] : []
        }),
      ).values(),
    ]
    const checked = await check(fixes.map((f) => f.draft))
    fixes.forEach(({ i }, n) => {
      const line = checked[n]
      const helps = missing && uses([line], introduce!.id) && line.newWords <= Math.max(1, lines[i].newWords)
      const clearer = reread && line.newWords <= Math.max(1, lines[i].newWords)
      if (line.newWords >= lines[i].newWords && !helps && !clearer) return
      lines[i] = line
      changed.add(i)
    })
  }

  const used = new Set(lines.flatMap((l) => l.pieces.flatMap((p) => p.cards)))
  return {
    day,
    number: (last?.number ?? 0) + 1,
    title: text(reply.title, 100) || `Episode ${(last?.number ?? 0) + 1}`,
    scene: text(reply.scene, 300),
    lines,
    summary: text(reply.summary, 800),
    soFar: text(reply.soFar, 2000) || last?.soFar,
    cast,
    words: [...req.words, ...req.upcoming].filter((w) => used.delete(w.id)),
    grammar: {
      introduced: introduce && !isMissing() ? introduce.id : null,
      missing: isMissing() ? introduce!.id : null,
      practised: practise.map((g) => g.id).filter((id) => uses(lines, id)),
      planned: practise.map((g) => g.id),
    },
    // A line that was rewritten may say something else now.
    questions: questions.filter((q) => !changed.has(q.line)),
    ...(asked && asked.newWords <= 1 && { ask: asked }),
  }
}

/** A new version teaches the same as the old one, whose questions may have been answered already. */
function plannedGrammar({ grammar: g }: StoryEpisode): ReturnType<typeof chooseGrammar> {
  const find = (id: string | null) => GRAMMAR.find((p) => p.id === id)
  return { introduce: find(g.introduced ?? g.missing) ?? null, practise: (g.planned ?? g.practised).flatMap((id) => find(id) ?? []) }
}

/** The AI puts the right answer first. */
function plotQuestions(v: unknown, lines: number): StoryQuestion[] {
  return list(v).flatMap((q) => {
    const question = text(q.question, 200)
    const options = Array.isArray(q.options) ? [...new Set(q.options.map((o) => text(o, 120)).filter(Boolean))].slice(0, 4) : []
    const line = Number(q.line) - 1
    if (!question || options.length < 3 || !Number.isInteger(line) || line < 0 || line >= lines) return []
    const [answer] = options
    return [{ question, options: options.map((o) => ({ o, n: Math.random() })).sort((a, b) => a.n - b.n).map((x) => x.o), answer, line }]
  }).slice(0, MAX_QUESTIONS)
}

const REPLY_INSTRUCTIONS = `You are a patient Japanese tutor for a learner around JLPT N5/N4. Someone in a story asked the learner a question, and the learner writes back in Japanese. You correct it, and then answer as that person. Reply with a single JSON object and nothing else:
{"verdict": "...", "corrected": "...", "feedback": "...", "answer": {"ja": "...", "en": "..."}}

verdict: "correct" when it is right and natural; "close" when it is easy to understand but has a real mistake; "wrong" when it can't be understood or isn't an answer in Japanese.
corrected: the learner's text with as little changed as possible, keeping what they wanted to say and their level of politeness. Empty when nothing is wrong. Kana for kanji, missing punctuation and rōmaji are not mistakes; write rōmaji out in Japanese here.
feedback: one to four short sentences in English: what was wrong and why, most important first. Mention a more natural way to say it if there is one. Empty when there is nothing to say.
answer: one or two short, simple sentences in Japanese from the person in the story, reacting to what the learner said and in character, with the English.
Mark the reading of every kanji run in square brackets right after it: 学校[がっこう]へ行[い]きます。`

/** Has what the learner wrote to someone in the story corrected and answered. Null when nobody asked anything. */
export async function replyTo(ai: AiOptions, store: Store, episode: StoryEpisode, said: string, now = Date.now()): Promise<StoryEpisode | null> {
  const { ask: question, cast, lines, replies = [], day } = episode
  if (!question) return null
  const person = cast.find((p) => p.name === question.speaker)
  const met = metGrammar(store.grammarStats())
  const { json } = await ask(
    ai,
    withCustom(REPLY_INSTRUCTIONS, customInstructions(store).story),
    `The story:
${lines.map((l) => `${l.speaker || '(narrator)'}: ${l.ja}`).join('\n')}

${question.speaker}${person?.about ? ` (${person.about})` : ''} asked the learner: ${question.ja} (${question.en})
${replies.slice(-3).map((r) => `The learner wrote: ${JSON.stringify(r.text)}\n${question.speaker} answered: ${r.answer.ja}\n`).join('')}
Grammar the learner knows: ${met.map((g) => g.name).join('、') || 'only the very basics'}

The learner writes now: ${JSON.stringify(said)}`,
  )
  const { verdict } = json
  const [answer] = drafts([json.answer])
  if ((verdict !== 'correct' && verdict !== 'close' && verdict !== 'wrong') || !answer) throw new AiError("The AI's reply wasn't in the expected format. Try again.")
  const reply: StoryReply = {
    at: now, text: said, verdict, corrected: verdict === 'correct' ? '' : text(json.corrected, 2 * MAX_REPLY), feedback: text(json.feedback, 1000), answer: { ja: answer.ja, en: answer.en },
  }
  return store.addReply(day, reply, MAX_REPLIES)
}

const describe = (g: GrammarPoint) => `${g.name} (${g.short}): ${g.explain} Example: ${g.example.ja}`
const uses = (lines: StoryLine[], id: string) => lines.some((l) => l.grammar.some((g) => g.id === id))

/** Checks lines against the learner's cards, going by the tokenizer and not by what the AI says. */
export function checker(req: Pick<StoryRequest, 'words' | 'upcoming'>, cast: StoryPerson[]): (drafts: Draft[]) => Promise<StoryLine[]> {
  const names = new Set(cast.map((p) => p.name))
  const cards = [...req.words, ...req.upcoming].map((w) => w.text)
  let known: { studied: Lexicon; upcoming: Lexicon } | null = null
  return async (drafts) => {
    if (!drafts.length) return []
    const plain = drafts.map((d) => parseMarkup(d.ja).text)
    // The cards go along the first time, as every call loads the whole dictionary.
    const split = await tokenize([...plain.map((t) => hideNames(t, names)), ...(known ? [] : cards)])
    known ??= {
      studied: new Lexicon(req.words, split.slice(plain.length)),
      upcoming: new Lexicon(req.upcoming, split.slice(plain.length + req.words.length)),
    }
    const { studied, upcoming } = known
    return drafts.map((d, i) => {
      const tokens = showNames(plain[i], split[i])
      const pieces = splitLine(d.ja, tokens, studied, upcoming, names)
      const plainTokens = tokens.map(({ text, base, pos, detail, reading }) => ({ text, base, pos, detail, reading }))
      return { ...d, pieces, tokens: plainTokens, grammar: findGrammar(plainTokens), newWords: newWords(pieces).length }
    })
  }
}

/** The tokenizer may not know a name and cut it up, so it gets to see one it does know. */
const STAND_IN = '田中'

function hideNames(line: string, names: Set<string>): string {
  return line.replace(/[ァ-ヺー]+/gu, (run) => (names.has(run) ? STAND_IN : run))
}

/** Puts the names of the original line back. */
function showNames(line: string, tokens: RawToken[]): RawToken[] {
  let at = 0
  return tokens.map((t) => {
    if (t.text !== STAND_IN || line.startsWith(STAND_IN, at)) {
      at += t.text.length
      return t
    }
    const name = /^[ァ-ヺー]+/u.exec(line.slice(at))![0]
    at += name.length
    return { ...t, text: name, base: name, reading: name }
  })
}
