import GridMode from './grid/GridMode.svelte'
import SingleMode from './single/SingleMode.svelte'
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
]

export function getMode(id: string): QuizMode {
  return MODES.find((m) => m.id === id) ?? MODES[0]
}

export function resolveOptions(mode: QuizMode, stored: Record<string, boolean> | undefined) {
  return Object.fromEntries(mode.options.map((o) => [o.key, stored?.[o.key] ?? o.default]))
}
