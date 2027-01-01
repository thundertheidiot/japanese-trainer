import type { JishoWord } from '../../server/types'
import { searchJisho, server } from '../lib/server.svelte'

/** The dictionary pane. What was found stays while it's closed. */
export const jisho = $state({
  open: false,
  /** In the search field. */
  text: '',
  /** What was selected on the page when it was looked up. It often still is. */
  selected: '',
  /** What the words below were found for. */
  found: '',
  page: 1,
  words: [] as JishoWord[],
  more: false,
  busy: false,
  error: '',
})

export const canLookUp = (): boolean => server.online && !server.loginNeeded && !server.noRoom

/** Opens the pane, and searches when there is something to search for. */
export function lookUp(text = '', selected = ''): void {
  jisho.open = true
  jisho.selected = selected
  if (!text.trim()) return
  jisho.text = text
  void search()
}

export async function search(): Promise<void> {
  const keyword = jisho.text.trim()
  if (keyword) await load(keyword, 1)
}

export const searchMore = (): Promise<void> => load(jisho.found, jisho.page + 1)

/** Goes up with every search, so a slow one can't replace a later one. */
let searches = 0

async function load(keyword: string, page: number): Promise<void> {
  const mine = ++searches
  jisho.busy = true
  jisho.error = ''
  try {
    const { words, more } = await searchJisho(keyword, page)
    if (mine !== searches) return
    // Pages overlap now and then.
    const have = new Set(page > 1 ? jisho.words.map((w) => w.slug) : [])
    Object.assign(jisho, { found: keyword, page, more, words: [...(page > 1 ? jisho.words : []), ...words.filter((w) => !have.has(w.slug))] })
  } catch (e) {
    if (mine !== searches) return
    if (page === 1) Object.assign(jisho, { found: '', words: [], more: false })
    jisho.error = e instanceof Error ? e.message : String(e)
  }
  jisho.busy = false
}

/** What is selected on the page, without its furigana. */
export function selectedText(): string {
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return ''
  const part = selection.getRangeAt(0).cloneContents()
  for (const el of part.querySelectorAll('rt, rp')) el.remove()
  const text = (part.textContent ?? '').replace(/\s+/g, ' ').trim()
  // Rather nothing than half a page.
  return text.length <= 40 ? text : ''
}
