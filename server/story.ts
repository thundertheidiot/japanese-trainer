import { AiError, chat, type AiOptions } from './ai.ts'
import { chooseGrammar, findGrammar, GRAMMAR, grammarItemId, type GrammarPoint } from './grammar.ts'
import { studyDay } from './schedule.ts'
import type { Store } from './store.ts'
import { Lexicon, newWords, parseMarkup, splitLine } from './story-words.ts'
import { tokenize, type RawToken } from './tokenizer.ts'
import type { StoryEpisode, StoryLine, StoryPerson, StoryRequest, StoryState, StudyWord } from './types.ts'

const MAX_WORDS = 2000
const MAX_UPCOMING = 10
const MAX_LINES = 26
const MAX_CAST = 8
const MAX_REWRITES = 2
/** Episodes whose summaries the AI gets to see. */
const REMEMBERED = 5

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

  constructor(store: Store) {
    this.#store = store
  }

  state(now = Date.now()): StoryState {
    const today = studyDay(now)
    return {
      today,
      writing: !!this.#writing,
      error: this.#failed?.day === today ? this.#failed.error : '',
      episodes: this.#store.episodeList(),
    }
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
  write(ai: AiOptions, req: StoryRequest, now = Date.now()): boolean {
    const day = studyDay(now)
    if (this.#writing || this.#store.episode(day)) return true
    const words = clean(req.words, MAX_WORDS)
    if (!words.length) return false
    this.#failed = null
    this.#writing = writeEpisode(ai, this.#store, { words, upcoming: clean(req.upcoming, MAX_UPCOMING) }, day, now)
      .then((episode) => this.#store.addEpisode(episode))
      .catch((e) => {
        if (!(e instanceof AiError)) console.error(e)
        this.#failed = { day, error: e instanceof AiError ? e.message : 'Something went wrong on the server' }
      })
      .finally(() => (this.#writing = null))
    return true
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

const drafts = (v: unknown): Draft[] =>
  list(v)
    .map((l) => ({ speaker: text(l.speaker, 20).replace(/^\(?narrator\)?$/i, ''), ja: text(l.ja, 200), en: text(l.en, 300) }))
    .filter((l) => l.ja && l.en)

async function writeEpisode(ai: AiOptions, store: Store, req: StoryRequest, day: string, now: number): Promise<StoryEpisode> {
  const past = store.episodeList().slice(0, REMEMBERED).map((e) => store.episode(e.day)!)
  const last = past.at(0)
  const stats = store.grammarStats()
  const { introduce, practise } = chooseGrammar(stats, now)
  const met = GRAMMAR.filter((g) => stats[grammarItemId(g.id)])
  let cast = last?.cast ?? FIRST_CAST
  const rules = `Words the learner knows:
${req.words.map((w) => (w.text === w.reading ? w.text : `${w.text}(${w.reading})`)).join('、')}

Rules for the Japanese:
- Use only those words, the names of the cast, numbers and basic particles and endings. A line may have at most ONE other word, and most lines should have none.
${req.upcoming.length ? `- For those other words, choose from what the learner studies next: ${req.upcoming.map((w) => `${w.text}(${w.reading}) ${w.meaning}`).join('; ')}\n` : ''}- Grammar the learner has met: ${met.map((g) => g.name).join('、') || 'nothing yet, apart from 〜です'}. Keep all other grammar simpler than this.
${introduce ? `- New today, to be used in two or three lines: ${describe(introduce)}\n` : ''}${practise.length ? `- To be used again, each at least once:\n${practise.map((g) => `  ${describe(g)}`).join('\n')}\n` : ''}- Exactly one short, natural sentence per line.
- Mark the reading of every kanji run in square brackets right after it: 学校[がっこう]へ行[い]きます。`

  const reply = await chat(
    ai,
    `Write the ${last ? 'next' : 'first'} episode of an ongoing story for a learner of Japanese: small everyday adventures, warm and a little funny, with something left open at the end.

Cast:
${cast.map((p) => `- ${p.name}: ${p.about}`).join('\n')}
${last ? `\nEarlier episodes, oldest first:\n${past.toReversed().map((e) => `${e.number}. ${e.title}: ${e.summary}`).join('\n')}\n\nHow the last one ended:\n${last.lines.slice(-3).map((l) => `${l.speaker || '(narrator)'}: ${l.ja}`).join('\n')}\n` : ''}
${rules}

Write 16 to 22 lines. They are shown as one block of text, so they have to read as one: narration that carries the story, with dialogue in between. You may bring in one new person if the story needs one. Names are always in katakana.

Reply as {"title": "short English title", "lines": [{"speaker": "name from the cast, or empty for the narrator", "ja": "...", "en": "literal English translation that keeps the tense and the grammar, as one sentence"}], "summary": "two or three English sentences on what happened and what is still open, for whoever writes the next episode", "cast": [{"name": "only someone new", "about": "a few English words"}]}`,
  )
  const written = drafts(reply.lines).slice(0, MAX_LINES)
  if (!written.length) throw new AiError("The AI didn't return a story. Try again.")
  const had = new Set(cast.map((p) => p.name))
  const joined = list(reply.cast)
    .map((p) => ({ name: text(p.name, 20), about: text(p.about, 200) }))
    .filter((p) => NAME.test(p.name) && !had.has(p.name))
  cast = [...cast, ...joined.slice(0, 1)].slice(0, MAX_CAST)

  const check = checker(req, cast)
  const lines = await check(written)
  const isMissing = () => !!introduce && !uses(lines, introduce.id)

  for (let round = 0; round < MAX_REWRITES; round++) {
    const over = lines.map((line, i) => ({ line, i })).filter(({ line }) => line.newWords > 1)
    const missing = isMissing()
    if (!over.length && !missing) break
    let again: Record<string, unknown>
    try {
      again = await chat(
        ai,
        `Some lines of this story for a learner of Japanese break the rules. Rewrite only those and keep the story going.

${lines.map((l, i) => `${i + 1}. ${l.speaker || '(narrator)'}: ${l.ja}`).join('\n')}

To rewrite:
${over.map(({ line, i }) => `- Line ${i + 1} has ${line.newWords} words the learner doesn't know: ${newWords(line.pieces).join('、')}. Keep at most one of them.`).join('\n')}
${missing ? `- Nothing uses ${describe(introduce!)}\n  Rewrite two lines of your choice so that they do.\n` : ''}
${rules}

Reply as {"lines": [{"number": line number, "speaker": "...", "ja": "...", "en": "..."}]}`,
      )
    } catch (e) {
      // A story with a hard line is better than none.
      if (e instanceof AiError) break
      throw e
    }
    const fixes = [
      ...new Map(
        list(again.lines).flatMap((l) => {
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
      if (line.newWords < lines[i].newWords || helps) lines[i] = line
    })
  }

  const used = new Set(lines.flatMap((l) => l.pieces.flatMap((p) => p.cards)))
  return {
    day,
    number: (last?.number ?? 0) + 1,
    title: text(reply.title, 100) || `Episode ${(last?.number ?? 0) + 1}`,
    lines,
    summary: text(reply.summary, 800),
    cast,
    words: [...req.words, ...req.upcoming].filter((w) => used.delete(w.id)),
    grammar: {
      introduced: introduce && !isMissing() ? introduce.id : null,
      missing: isMissing() ? introduce!.id : null,
      practised: practise.map((g) => g.id).filter((id) => uses(lines, id)),
      planned: practise.map((g) => g.id),
    },
  }
}

const describe = (g: GrammarPoint) => `${g.name} (${g.short}): ${g.explain} Example: ${g.example.ja}`
const uses = (lines: StoryLine[], id: string) => lines.some((l) => l.grammar.some((g) => g.id === id))

/** Checks lines against the learner's cards, going by the tokenizer and not by what the AI says. */
function checker(req: StoryRequest, cast: StoryPerson[]): (drafts: Draft[]) => Promise<StoryLine[]> {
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
