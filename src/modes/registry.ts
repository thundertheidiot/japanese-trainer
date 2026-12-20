import GridMode from './grid/GridMode.svelte'
import MatchMode from './match/MatchMode.svelte'
import SingleMode from './single/SingleMode.svelte'
import TypeMode from './type/TypeMode.svelte'
import type { QuizMode } from './types'

/** Register new modes here; the setup screen and App pick them up automatically. */
export const MODES: QuizMode[] = [
  {
    id: 'single',
    name: 'One at a time',
    description: 'One question on screen at a time. Fast drilling.',
    component: SingleMode,
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
  },
  {
    id: 'grid',
    name: 'All at once',
    description: 'Everything on one page, so you can compare look-alikes.',
    component: GridMode,
    options: [
      { key: 'shuffle', label: 'Shuffle order', default: true },
      { key: 'repeatMissed', label: 'Repeat missed until correct', default: true },
    ],
    keepMountedOnFinish: true,
  },
  {
    id: 'match',
    name: 'Match meanings',
    description: 'Pair each word with its English meaning. Learn what words mean.',
    component: MatchMode,
    options: [
      { key: 'decoys', label: 'Extra decoy meanings', default: true },
      { key: 'repeatMissed', label: 'Bring missed words back', default: true },
      { key: 'flip', label: 'English on the left', default: false },
    ],
    sources: ['vocab', 'anki'],
    choiceAnswers: true,
  },
  {
    id: 'type',
    name: 'Speed typing',
    description: 'A stream of words to type as romaji against the clock. WPM and accuracy.',
    component: TypeMode,
    options: [
      { key: 'timed', label: '60-second test (words repeat)', default: false },
      { key: 'showMeaning', label: 'Show meaning of the current word', default: false },
    ],
    keepMountedOnFinish: true,
  },
]

export function modesFor(sourceId: string): QuizMode[] {
  return MODES.filter((m) => !m.sources || m.sources.includes(sourceId))
}

/** The mode with this id if the source offers it, else the source's first mode. */
export function getMode(id: string, sourceId: string): QuizMode {
  const available = modesFor(sourceId)
  return available.find((m) => m.id === id) ?? available[0]
}

export function resolveOptions(mode: QuizMode, stored: Record<string, boolean> | undefined) {
  return Object.fromEntries(mode.options.map((o) => [o.key, stored?.[o.key] ?? o.default]))
}
