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
    name: 'One at a time',
    description: 'Type how each one is read. Fast drilling.',
    component: SingleMode,
    skill: 'reading',
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
  },
  {
    id: 'meaning',
    name: 'Recall meanings',
    description: 'See a word, type what it means in English.',
    component: MeaningMode,
    skill: 'meaning',
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
    sources: ['vocab', 'anki'],
    noSentences: true,
  },
  {
    id: 'produce',
    name: 'Recall the Japanese',
    description: 'See the English, type the word in rōmaji, kana or kanji.',
    component: ProduceMode,
    skill: 'production',
    options: [{ key: 'repeatMissed', label: 'Repeat missed until correct', default: true }],
    sources: ['vocab', 'anki'],
    noSentences: true,
  },
  {
    id: 'grid',
    name: 'All at once',
    description: 'Everything on one page, so you can compare look-alikes.',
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
    description: 'Pair each word with its English meaning. Learn what words mean.',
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
    description: 'A stream of words to type as romaji against the clock. WPM and accuracy.',
    component: TypeMode,
    skill: 'reading',
    options: [
      { key: 'timed', label: '60-second test (words repeat)', default: false },
      { key: 'showMeaning', label: 'Show what each word meant', default: false },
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
