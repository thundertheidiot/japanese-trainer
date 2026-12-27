import { skillId } from '../../server/schedule'
import type { ItemStat, StoryLookup } from '../../server/types'
import { outbox, updateOutbox } from './outbox.svelte'
import { sharedState } from './persisted.svelte'
import { hasMeaning } from './quiz/meaning'

/** Words whose meaning was looked up in the story. They are no answers: nothing here touches the history or its numbers. */
const store = sharedState<{ list: StoryLookup[] }>('japanese:lookups:v1', { list: [] })
export const lookups = store.state

/** Whether words that are on none of your cards are drilled too, with the meaning in the built-in dictionary. */
const DRILL_DICTIONARY = true

export const keyOf = (l: Pick<StoryLookup, 'day' | 'id'>): string => `${l.day} ${l.id}`

export const canDrill = (l: StoryLookup): boolean =>
  hasMeaning(l.meaning) && (l.id.startsWith('anki:') || (DRILL_DICTIONARY && /^(vocab|phrase):/.test(l.id)))

export const lookupsOf = (day: string): StoryLookup[] => lookups.list.filter((l) => l.day === day)

function queue(some: StoryLookup[]): void {
  updateOutbox(() => {
    for (const l of some) outbox.lookups[keyOf(l)] = { ...l }
  })
}

/** Each word counts once per episode. */
export function addLookups(words: StoryLookup[]): void {
  const fresh: StoryLookup[] = []
  store.update(() => {
    const have = new Set(lookups.list.map(keyOf))
    for (const w of words) {
      if (have.has(keyOf(w))) continue
      have.add(keyOf(w))
      fresh.push(w)
    }
    lookups.list = [...lookups.list, ...fresh]
  })
  if (fresh.length) queue(fresh)
}

/** The episode is finished: what was looked up in it joins the trouble words. */
export function joinLookups(day: string, now = Date.now()): void {
  const joined: StoryLookup[] = []
  store.update(() => {
    lookups.list = lookups.list.map((l) => {
      if (l.day !== day || l.joined) return l
      const done = { ...l, joined: now }
      joined.push(done)
      return done
    })
  })
  if (joined.length) queue(joined)
}

/** Whether it's to be drilled. Any answer about its meaning since then settles that: after a wrong one, it's a trouble word like all others. */
export const isWaiting = (l: StoryLookup, history: Record<string, ItemStat>): boolean =>
  !!l.joined && canDrill(l) && (history[skillId(l.id, 'meaning')]?.last ?? 0) <= l.at

/** Ids of words to drill because they were looked up, longest waiting first. */
export const waitingIds = (history: Record<string, ItemStat>): string[] =>
  [...new Set(lookups.list.filter((l) => isWaiting(l, history)).sort((a, b) => a.at - b.at).map((l) => l.id))]

/** Takes over the server's, except where something here is still to be sent. */
export function mergeLookups(theirs: StoryLookup[], pending: Record<string, StoryLookup>): void {
  store.update(() => {
    lookups.list = [...theirs.filter((l) => !(keyOf(l) in pending)), ...Object.values(pending).map((l) => ({ ...l }))]
  })
}

/** For words whose progress is reset. */
export function forgetLookups(ids: Set<string>): void {
  if (!lookups.list.some((l) => ids.has(l.id))) return
  store.update(() => {
    lookups.list = lookups.list.filter((l) => !ids.has(l.id))
  })
}
