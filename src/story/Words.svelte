<script lang="ts">
  import { tick } from 'svelte'
  import type { StoryLine } from '../../server/types'
  import { settings } from '../lib/settings.svelte'
  import { chunks, textOf, type Chunk } from './explain'
  import Furigana from './Furigana.svelte'

  /** The words of a line, to tap. `open` is the one being explained. `quote` puts it in 「」. */
  let { line, open, onpick, quote = false }: { line: StoryLine; open: Chunk | null; quote?: boolean; onpick: (c: Chunk | null, el?: HTMLElement) => void } = $props()

  const parts = $derived(chunks(line))
  const tappable = $derived(parts.filter((c) => !c.mark))
  /** Each word with the punctuation that has to stay on its line. */
  const kept = $derived.by(() => {
    const out: { before: string; chunk: Chunk | null; after: string }[] = []
    let before = ''
    for (const c of parts) {
      const text = textOf(c.pieces[0])
      if (!c.mark) out.push({ before, chunk: c, after: '' })
      else if (!/^\p{Ps}/u.test(text) && out.length) out.at(-1)!.after += text
      if (c.mark && (/^\p{Ps}/u.test(text) || !out.length)) before += text
      else before = ''
    }
    if (before) out.push({ before, chunk: null, after: '' })
    if (quote && out.length) {
      out[0].before = `「${out[0].before}`
      out.at(-1)!.after += '」'
    }
    return out
  })
  const same = (a: Chunk | null, b: Chunk) => a?.from === b.from
  /** The one button per line that Tab stops at; the arrow keys move it. */
  let current = $state(0)
  /**
   * While a finger or the mouse is down no word can take the focus. Chrome would drop a selection that starts at the very
   * beginning of one: it counts from the end of the word before, outside what gets the focus.
   */
  let pressed = $state(false)
  const stop = (c: Chunk) => (pressed ? undefined : tappable[current] === c ? 0 : -1)
  let row: HTMLElement

  function onkeydown(e: KeyboardEvent) {
    const [on, back] = settings.vertical && settings.story.view === 'page' ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft']
    const step = e.key === on ? 1 : e.key === back ? -1 : 0
    if (e.key === 'Escape') onpick(null)
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      return pick(tappable[current], row.querySelectorAll<HTMLElement>('[role=button]')[current])
    }
    if (!step) return
    e.preventDefault()
    current = Math.min(tappable.length - 1, Math.max(0, current + step))
    row.querySelectorAll<HTMLElement>('[role=button]')[current].focus()
  }

  function pick(c: Chunk, el: HTMLElement) {
    // The end of a selection isn't a tap.
    if (getSelection()?.isCollapsed === false) return
    current = tappable.indexOf(c)
    // Pressing it took the focus away. No ring, as after any click.
    if (document.activeElement !== el) void tick().then(() => el.focus({ preventScroll: true, focusVisible: false }))
    onpick(same(open, c) ? null : c, el)
  }
</script>

<svelte:window onpointerup={() => (pressed = false)} onpointercancel={() => (pressed = false)} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<span bind:this={row} {onkeydown} onpointerdown={() => (pressed = true)} role="group" aria-label={line.speaker || 'Narrator'}
  >{#each kept as { before, chunk: c, after }, i (i)}{#if i}<wbr />{/if}<span class="keep"
      >{before}{#if c}<!-- svelte-ignore a11y_click_events_have_key_events --><span role="button" tabindex={stop(c)} aria-expanded={same(open, c)} onclick={(e) => pick(c, e.currentTarget)}
          >{#each c.pieces as p (p.from)}<span data-piece={p.from} class:new={p.kind === 'new'}><Furigana segments={p.segments} show={settings.story.furigana} /></span>{/each}</span
        >{/if}{after}</span
    >{/each}</span
>

<style>
  /* Not a <button>: not every browser lets you select the text in those. */
  [role='button'] { border-radius: 6px; padding: 2px 1px; cursor: pointer; }
  [role='button']:hover, [role='button'][aria-expanded='true'] { background: var(--chip); }
  /* On the left of a column, as furigana is on its right. */
  .new { text-decoration: underline dotted var(--accent) 2px; text-underline-offset: 5px; text-underline-position: left; }
  /* Firefox doesn't break a line between two of these by itself, hence the <wbr>. */
  .keep { white-space: nowrap; }
</style>
