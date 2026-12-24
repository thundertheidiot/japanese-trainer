<script lang="ts">
  import { tick } from 'svelte'
  import type { StoryLine, StudyWord } from '../../server/types'
  import { settings } from '../lib/settings.svelte'
  import About from './About.svelte'
  import type { Chunk } from './explain'
  import { follow } from './follow'
  import Tools from './Tools.svelte'
  import Words from './Words.svelte'

  /** The episode as one solid block of Japanese. Help stays out of the text: it opens below, and only when a word is tapped. */
  let { lines, words, playing }: { lines: StoryLine[]; words: StudyWord[]; playing: number } = $props()

  let at = $state(-1)
  let open = $state.raw<Chunk | null>(null)
  let english = $state(false)
  let pieces = $state(false)
  let panel = $state<HTMLElement>()
  const line = $derived(open ? lines[at] : undefined)

  async function pick(i: number, c: Chunk | null, el?: HTMLElement) {
    // The English of one sentence says nothing about wanting that of the next.
    if (i !== at) english = pieces = false
    at = i
    open = c
    await tick()
    // Only moves the text when the panel would cover the word.
    const over = el && panel ? el.getBoundingClientRect().bottom + 12 - panel.getBoundingClientRect().top : 0
    if (over > 0) window.scrollBy({ top: over })
  }

  /** Some lines bring their own quotation marks. */
  const quoted = (l: StoryLine) => !!l.speaker && !/^[「『]/.test(l.pieces[0]?.segments[0]?.text ?? '')
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && open && (open = null)} />

<div class="page jp" lang="ja" class:furigana={settings.story.furigana} class:room={!!open}>
  {#each lines as l, i (i)}<span class="sentence" class:reading={playing === i} class:picked={!!open && at === i} {@attach follow(() => playing === i)}
      >{#if l.speaker}<span class="who">{l.speaker}</span>&NoBreak;{/if}<Words line={l} quote={quoted(l)} open={at === i ? open : null} onpick={(c, el) => pick(i, c, el)} /></span
    >{/each}
</div>

{#if line}
  <aside bind:this={panel} aria-label="About this word">
    <div class="inner">
      <div class="scroll" role="status">
        <About {line} chunk={open} {words} />
        {#if english}<p class="en">{line.en}</p>{/if}
        {#if pieces}<div class="pieces"><About {line} {words} /></div>{/if}
      </div>
      <div class="foot">
        <Tools {line} bind:english bind:pieces />
        <button class="link" onclick={() => (open = null)}>Close</button>
      </div>
    </div>
  </aside>
{/if}

<style>
  .page {
    background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 22px clamp(16px, 5vw, 40px); margin-bottom: 14px;
    font-size: 1.4rem; line-height: 1.75; line-break: strict;
  }
  .page.furigana { line-height: 2.05; }
  /* So the last lines can be scrolled out from under the panel. */
  .page.room { margin-bottom: 46vh; }
  .sentence { border-radius: 6px; }
  .picked { background: color-mix(in srgb, var(--chip) 45%, transparent); }
  .reading { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .who { font-size: 0.7em; color: var(--muted); margin-left: 0.3em; white-space: nowrap; }
  aside { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2; background: var(--card); border-top: 1px solid var(--line); box-shadow: 0 -6px 24px rgb(0 0 0 / 0.14); }
  .inner { max-width: 1000px; margin: 0 auto; padding: 12px 16px max(8px, env(safe-area-inset-bottom)); }
  .scroll { max-height: 34vh; overflow-y: auto; }
  .en { margin: 8px 0 0; padding-top: 8px; border-top: 1px solid var(--line); }
  .pieces { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 14px; margin-top: 4px; }
</style>
