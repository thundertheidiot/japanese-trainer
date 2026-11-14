import type { Component } from 'svelte'
import type { QuizItem } from '../lib/quiz/types'

export interface SourceSetupProps {
  /** Start a run with these items (in any order; modes shuffle as they see fit). */
  onstart: (items: QuizItem[]) => void
}

/** A kind of content to quiz on. Each source owns its setup screen and produces QuizItems. */
export interface QuizSource {
  id: string
  name: string
  setup: Component<SourceSetupProps>
}
