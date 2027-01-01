import { AnkiCallError, type AnkiCall } from './anki.ts'
import { ankiReviews, answers, findItems, overview, rounds, sentences } from './learner.ts'
import { SKILLS } from './schedule.ts'
import type { Store } from './store.ts'

/**
 * A Model Context Protocol server over HTTP, so AI agents can look at the learner's progress.
 * Stateless: every request is a POST answered with one JSON object. No sessions, no streams.
 */

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

const INSTRUCTIONS = `Study data of one person learning Japanese (beginner). Start with "overview".
- Drills in the trainer (kana, vocabulary, sentences) are stored here answer by answer; "correct" means right on the first try, "wrong" lists what was typed.
- Knowing how a word is read, what it means, recognising it by ear and producing it from the English are separate skills, each with its own schedule: "skill" says which one was tested. Until December 2026 every answer counted as reading, so older reading progress includes some meaning practice.
- Modes: single and grid (type the reading), type (speed typing, reading only; a word broken off by accident isn't stored), meaning (type the English), match (pair words with meanings), listen (by ear, type the English), dictation (by ear, type what was said), produce (see the English, type the Japanese), duel (two easily confused items; "against" is the other one), sentences (translation; counts as meaning, or as production when translating into Japanese), story (grammar questions about a story), build (particles in a sentence), conjugate (turn a verb into a given form; counts for production of that grammar point), sense (pick what a word with several meanings means in a sentence; "wrong" is the meaning picked instead, and each meaning is an item of its own, like "sense:もう|もう:more").
- Items follow a simple spaced-repetition schedule: due, learning, or known (a week or more between reviews).
- Flashcards are kept the way Anki keeps them; "anki_reviews" reads the log of their reviews.
- Times are UTC; "date" is a study day, which starts at 4am local time.
- After helping the learner, leave what the next session should know with "add_note".`

type Schema = { type: 'integer' | 'string'; description: string; enum?: string[]; minimum?: number; maximum?: number; default?: number | string }
/** Every drill mode answers can come from. */
const MODES = ['single', 'grid', 'type', 'meaning', 'match', 'listen', 'dictation', 'produce', 'duel', 'story', 'build', 'conjugate', 'sense']

type Args = Record<string, string | number | undefined>

interface Tool {
  name: string
  description: string
  input: Record<string, Schema>
  required?: string[]
  writes?: boolean
  run: (args: Args) => unknown
}

const days = (n = 30): Schema => ({ type: 'integer', description: 'How many days to look back', minimum: 1, maximum: 3650, default: n })
const page: Record<string, Schema> = {
  limit: { type: 'integer', description: 'Most results to return', minimum: 1, maximum: 200, default: 50 },
  offset: { type: 'integer', description: 'Results to skip, for the next page', minimum: 0, default: 0 },
}

function toolsFor(store: Store, anki: AnkiCall, reviewDeck: () => string | null): Tool[] {
  return [
    {
      name: 'overview',
      description: 'How the learner is doing: streak, accuracy and time per day, accuracy per drill mode, item counts by status ("anki" is reading, "anki (meaning)" the meaning of the same words), weakest items and recent notes.',
      input: { days: days() },
      run: (a) => overview(store, a.days as number),
    },
    {
      name: 'items',
      description: 'Drilled kana, words, sentences and grammar points with their schedule and miss counts, one entry per skill tested. For grammar, skill "grammar" is recognising a point in stories and "production" using it: building sentences, or making the form of a verb. Search by Japanese, reading, meaning or id.',
      input: {
        search: { type: 'string', description: 'Text to find' },
        status: { type: 'string', description: 'Only items with this status', enum: ['due', 'learning', 'known'] },
        kind: { type: 'string', description: 'Only this kind of item', enum: ['hiragana', 'katakana', 'vocab', 'phrase', 'sentence', 'anki', 'grammar', 'sense'] },
        skill: { type: 'string', description: 'Only schedules for this skill', enum: [...SKILLS, 'grammar'] },
        sort: { type: 'string', description: 'Order', enum: ['recent', 'misses', 'due'], default: 'recent' },
        ...page,
      },
      run: (a) => findItems(store, a as never),
    },
    {
      name: 'answers',
      description: 'Single drill answers, newest first, with what was typed wrong. Use search for the history of one item, or result "wrong" to look for patterns in mistakes.',
      input: {
        days: days(),
        result: { type: 'string', description: 'Only right or wrong answers', enum: ['correct', 'wrong'] },
        mode: { type: 'string', description: 'Only this drill mode', enum: [...MODES, 'sentences'] },
        search: { type: 'string', description: 'Japanese, reading, meaning or item id' },
        ...page,
      },
      run: (a) => answers(store, a as never),
    },
    {
      name: 'sentences',
      description: "Sentences the learner translated, with their answer, the verdict, the correction and the studied words they missed.",
      input: { days: days(), verdict: { type: 'string', description: 'Only this verdict', enum: ['correct', 'close', 'wrong'] }, ...page },
      run: (a) => sentences(store, a as never),
    },
    {
      name: 'rounds',
      description: 'Finished drill rounds with size, score and duration; speed typing also has words per minute and key accuracy. Shows progress in speed over time.',
      input: { days: days(90), mode: { type: 'string', description: 'Only this drill mode', enum: MODES }, ...page },
      run: (a) => rounds(store, a as never),
    },
    {
      name: 'anki_reviews',
      description: "Reviews of an Anki deck from Anki's own log: per day, retention for young and mature cards, what is left today, and the most failed cards.",
      input: { days: days(), deck: { type: 'string', description: 'Exact deck name; the one that is reviewed in the trainer if left out' } },
      run: (a) => ankiReviews(anki, (a.deck as string) ?? reviewDeck(), a.days as number),
    },
    {
      name: 'notes',
      description: 'Notes earlier sessions left about the learner, newest first.',
      input: page,
      run: (a) => ({
        notes: store
          .all('SELECT at, author, text FROM notes ORDER BY at DESC, id DESC LIMIT ? OFFSET ?', a.limit!, a.offset!)
          .map((n) => ({ ...n, at: new Date(n.at as number).toISOString() })),
      }),
    },
    {
      name: 'add_note',
      description: 'Leave a short note about the learner for later sessions, e.g. a confusion you noticed or what you covered. Also used when writing new practice sentences.',
      input: { author: { type: 'string', description: 'Who is writing, e.g. the agent\'s name' }, text: { type: 'string', description: 'The note' } },
      required: ['author', 'text'],
      writes: true,
      run: (a) => {
        store.addNote(String(a.author).slice(0, 100), String(a.text).trim().slice(0, 2000))
        return { saved: true }
      },
    },
  ]
}

/** Checked arguments with defaults filled in, or a message saying what's wrong. */
function readArgs(tool: Tool, given: Record<string, unknown>): Args | string {
  const out: Args = {}
  for (const name of Object.keys(given)) if (!(name in tool.input)) return `Unknown argument "${name}". Known: ${Object.keys(tool.input).join(', ')}`
  for (const [name, s] of Object.entries(tool.input)) {
    const v = given[name] ?? s.default
    if (v === undefined) {
      if (tool.required?.includes(name)) return `"${name}" is required`
      continue
    }
    if (s.type === 'integer' ? !Number.isInteger(v) : typeof v !== 'string') return `"${name}" must be ${s.type === 'integer' ? 'a whole number' : 'text'}`
    if (s.enum && !s.enum.includes(v as string)) return `"${name}" must be one of: ${s.enum.join(', ')}`
    if ((v as number) < (s.minimum ?? -Infinity) || (v as number) > (s.maximum ?? Infinity)) return `"${name}" must be between ${s.minimum} and ${s.maximum ?? 'any'}`
    if (tool.required?.includes(name) && !String(v).trim()) return `"${name}" must not be empty`
    out[name] = v as string | number
  }
  return out
}

interface Rpc {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

export type McpHandler = (message: unknown) => Promise<object | null>

/** Answers one JSON-RPC message; null when it needs no answer. */
export function createMcp(store: Store, anki: AnkiCall, reviewDeck: () => string | null): McpHandler {
  const tools = toolsFor(store, anki, reviewDeck)
  return async (message) => {
    const m = message as Rpc
    const error = (code: number, text: string) => ({ jsonrpc: '2.0', id: m?.id ?? null, error: { code, message: text } })
    if (typeof m !== 'object' || m === null || Array.isArray(m) || m.jsonrpc !== '2.0') return error(-32600, 'Expected one JSON-RPC 2.0 message')
    if (m.id === undefined || typeof m.method !== 'string') return null
    const result = (r: object) => ({ jsonrpc: '2.0', id: m.id, result: r })
    switch (m.method) {
      case 'initialize': {
        const asked = m.params?.protocolVersion as string
        return result({
          protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'japanese-trainer', title: 'Japanese trainer', version: '1.0.0' },
          instructions: INSTRUCTIONS,
        })
      }
      case 'ping':
        return result({})
      case 'tools/list':
        return result({
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: { type: 'object', properties: t.input, required: t.required ?? [], additionalProperties: false },
            annotations: { readOnlyHint: !t.writes, destructiveHint: false, openWorldHint: false },
          })),
        })
      case 'tools/call': {
        const tool = tools.find((t) => t.name === m.params?.name)
        if (!tool) return error(-32602, `Unknown tool: ${m.params?.name}`)
        const say = (text: string, isError = false) => result({ content: [{ type: 'text', text }], isError })
        const args = readArgs(tool, (m.params?.arguments ?? {}) as Record<string, unknown>)
        if (typeof args === 'string') return say(args, true)
        try {
          return say(JSON.stringify(await tool.run(args), null, 1))
        } catch (e) {
          if (e instanceof AnkiCallError) return say(e.message, true)
          console.error(e)
          return say('Something went wrong on the server', true)
        }
      }
    }
    return error(-32601, `Unknown method: ${m.method}`)
  }
}
