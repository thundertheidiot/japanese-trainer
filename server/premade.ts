import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findGrammar, metGrammar } from './grammar.ts'
import type { Store } from './store.ts'
import { checker, cleanWords } from './story.ts'
import type { PremadeRequest, PremadeState, PremadeStory, StoryEpisode } from './types.ts'

/** Stories written beforehand, one file each. They need no AI, so members have them too. */
const FOLDER = join(import.meta.dirname, 'stories')
const READ = 'stories-read'

let stories: Map<string, PremadeStory> | null = null

/** By title, as their order doesn't mean anything. */
export function premadeStories(): Map<string, PremadeStory> {
  return (stories ??= new Map(
    readdirSync(FOLDER)
      .filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(readFileSync(join(FOLDER, f), 'utf8')) as PremadeStory)
      .sort((a, b) => a.title.localeCompare(b.title, 'en'))
      .map((s) => [s.id, s]),
  ))
}

/** What stands in for the day of an episode, under which looked-up words are kept. */
export const premadeDay = (id: string): string => `story:${id}`

const readIds = (store: Store): string[] => store.setting<string[]>(READ) ?? []

export function premadeState(store: Store): PremadeState {
  const read = new Set(readIds(store))
  return { stories: [...premadeStories().values()].map(({ id, title }) => ({ id, title, read: read.has(id) })) }
}

/** False when there is no such story. */
export function markRead(store: Store, id: unknown): boolean {
  if (typeof id !== 'string' || !premadeStories().has(id)) return false
  store.setSetting(READ, [...new Set([...readIds(store), id])])
  return true
}

/** The story as an episode, with the words that are on this learner's cards. Null when there is no such story. */
export async function openPremade(store: Store, { id, words, upcoming }: Partial<PremadeRequest>): Promise<StoryEpisode | null> {
  const story = typeof id === 'string' && premadeStories().get(id)
  if (!story) return null
  const req = { words: cleanWords(words), upcoming: cleanWords(upcoming) }
  const lines = await checker(req, story.cast.filter((p) => /^[ァ-ヺー]+$/.test(p.name)))(story.lines)
  const used = new Set(lines.flatMap((l) => l.pieces.flatMap((p) => p.cards)))
  // Points that haven't come up yet are for the daily story to bring in.
  const here = new Set(lines.flatMap((l) => findGrammar(l.tokens).map((g) => g.id)))
  const practised = metGrammar(store.grammarStats()).map((g) => g.id).filter((p) => here.has(p))
  return {
    day: premadeDay(story.id),
    number: 0,
    title: story.title,
    scene: story.scene,
    lines,
    summary: '',
    cast: story.cast,
    words: [...req.words, ...req.upcoming].filter((w) => used.delete(w.id)),
    grammar: { introduced: null, missing: null, practised },
    questions: story.questions.map(({ question, options, line }) => ({
      question,
      options: options.map((o) => ({ o, n: Math.random() })).sort((a, b) => a.n - b.n).map((x) => x.o),
      answer: options[0],
      line: line - 1,
    })),
  }
}
