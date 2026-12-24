<script lang="ts">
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
  let row: HTMLElement

  function onkeydown(e: KeyboardEvent) {
    const [on, back] = settings.vertical && settings.story.view === 'page' ? ['ArrowDown', 'ArrowUp'] : ['ArrowRight', 'ArrowLeft']
    const step = e.key === on ? 1 : e.key === back ? -1 : 0
    if (e.key === 'Escape') onpick(null)
    if (!step) return
    e.preventDefault()
    current = Math.min(tappable.length - 1, Math.max(0, current + step))
    row.querySelectorAll('button')[current].focus()
  }

  function pick(c: Chunk, el: HTMLElement) {
    current = tappable.indexOf(c)
    onpick(same(open, c) ? null : c, el)
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<span bind:this={row} {onkeydown} role="group" aria-label={line.speaker || 'Narrator'}
  >{#each kept as { before, chunk: c, after }, i (i)}<span class="keep"
      >{before}{#if c}<button tabindex={tappable[current] === c ? 0 : -1} aria-expanded={same(open, c)} onclick={(e) => pick(c, e.currentTarget)}
          >{#each c.pieces as p (p.from)}<span class:new={p.kind === 'new'}><Furigana segments={p.segments} show={settings.story.furigana} /></span>{/each}</button
        >{/if}{after}</span
    >{/each}</span
>

<style>
  button { display: inline; font: inherit; color: inherit; background: none; border: 0; border-radius: 6px; padding: 2px 1px; margin: 0; cursor: pointer; }
  button:hover, button[aria-expanded='true'] { background: var(--chip); }
  /* On the left of a column, as furigana is on its right. */
  .new { text-decoration: underline dotted var(--accent) 2px; text-underline-offset: 5px; text-underline-position: left; }
  .keep { white-space: nowrap; }
</style>
