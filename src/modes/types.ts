import type { Component } from 'svelte'
import type { Skill } from '../../server/schedule'
import type { QuizItem, QuizResult } from '../lib/quiz/types'

/** Props every mode component receives. */
export interface QuizModeProps {
  /** Items in chart order; the mode decides whether/how to shuffle. */
  items: QuizItem[]
  /** Resolved values for this mode's declared `options`. */
  options: Record<string, boolean>
  showScriptLabel: boolean
  /** Call once when the run is over. */
  onfinish: (result: QuizResult) => void
  onquit: () => void
}

export interface ModeOption {
  key: string
  label: string
  default: boolean
}

export interface QuizMode {
  id: string
  name: string
  /** What it's called for a source where the usual name doesn't say enough. */
  names?: Record<string, string>
  component: Component<QuizModeProps>
  options: ModeOption[]
  /**
   * Keep the mode on screen beneath the results instead of replacing it,
   * e.g. so the grid can still be reviewed after finishing.
   */
  keepMountedOnFinish?: boolean
  /** Source ids (tabs) this mode is offered on; omit for all. */
  sources?: string[]
  /** What it tests, and so which schedule it moves. Answers are English for 'meaning', else Japanese. */
  skill: Skill
  /** Leave example sentences out, for modes that can't grade a whole translation. */
  noSentences?: boolean
}
