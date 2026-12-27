import GridMode from './grid/GridMode.svelte'
import MatchMode from './match/MatchMode.svelte'
import MeaningMode from './meaning/MeaningMode.svelte'
import ProduceMode from './produce/ProduceMode.svelte'
import SingleMode from './single/SingleMode.svelte'
import TypeMode from './type/TypeMode.svelte'
import type { QuizMode } from './types'

/** Register new modes here; the setup screen and App pick them up automatically. */
export const MODES: QuizMode[] = [
  {
    id: 'single',
    name: 'Type how it is read',
    names: { kana: 'One at a time' },
    component: SingleMode,
    skill: 'reading',
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
  },
  {
    id: 'meaning',
    name: 'Type what it means',
    component: MeaningMode,
    skill: 'meaning',
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
    sources: ['vocab', 'anki'],
    noSentences: true,
  },
  {
    id: 'produce',
    name: 'Type the Japanese',
    component: ProduceMode,
    skill: 'production',
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
    sources: ['vocab', 'anki'],
    noSentences: true,
  },
  {
    id: 'grid',
    name: 'All at once',
    component: GridMode,
    skill: 'reading',
    options: [
      { key: 'shuffle', label: 'Shuffle order', default: true },
      { key: 'repeatMissed', label: 'Repeat missed until correct', default: true },
    ],
    keepMountedOnFinish: true,
    sources: ['kana'],
  },
  {
    id: 'match',
    name: 'Match meanings',
    component: MatchMode,
    skill: 'meaning',
    options: [
      { key: 'decoys', label: 'Extra decoy meanings', default: true },
      { key: 'repeatMissed', label: 'Bring missed words back', default: true },
      { key: 'flip', label: 'English on the left', default: false },
    ],
    sources: ['vocab', 'anki'],
  },
  {
    id: 'type',
    name: 'Speed typing',
    component: TypeMode,
    skill: 'reading',
    options: [
      { key: 'timed', label: '60-second test', default: false },
      { key: 'showMeaning', label: 'Show what each word meant', default: false },
    ],
    keepMountedOnFinish: true,
  },
]

export const nameOf = (mode: QuizMode, sourceId: string): string => mode.names?.[sourceId] ?? mode.name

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
