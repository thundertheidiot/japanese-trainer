import type { StoryLine, TutorQuote } from '../../server/types'
import { textOf } from './explain'

/** A piece on the page: its line, and the token it starts at. Set by Words.svelte. */
export interface Spot {
  line: number
  from: number
}

/** The text from one piece to another. Whole pieces, and without the furigana a browser would copy along. */
export function quoteOf(lines: StoryLine[], first: Spot, last: Spot): TutorQuote {
  const text = lines
    .slice(first.line, last.line + 1)
    .map((l, i) => {
      const line = first.line + i
      return l.pieces.filter((p) => (line > first.line || p.from >= first.from) && (line < last.line || p.from <= last.from)).map(textOf).join('')
    })
    .join('')
  return { from: first.line, to: last.line, text }
}

/** What is selected in the text of an episode, or null. */
export function selected(lines: StoryLine[], root: HTMLElement | undefined): TutorQuote | null {
  const selection = getSelection()
  if (!root || !selection?.rangeCount || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!range.intersectsNode(root)) return null
  const inside = [...root.querySelectorAll<HTMLElement>('[data-piece]')].filter((el) => {
    if (!range.intersectsNode(el)) return false
    // Touching its edge doesn't count.
    const part = document.createRange()
    part.selectNodeContents(el)
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset)
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset)
    return !!part.toString()
  })
  if (!inside.length) return null
  const spot = (el: HTMLElement): Spot => ({ line: Number(el.closest<HTMLElement>('[data-line]')!.dataset.line), from: Number(el.dataset.piece) })
  return quoteOf(lines, spot(inside[0]), spot(inside.at(-1)!))
}
