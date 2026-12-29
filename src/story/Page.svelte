<script lang="ts">
  import { tick } from 'svelte'
  import type { StoryLine, StudyWord } from '../../server/types'
  import { backLayer } from '../lib/back.svelte'
  import { settings } from '../lib/settings.svelte'
  import About from './About.svelte'
  import { canLookUp, lookUp } from '../jisho/jisho.svelte'
  import { dictionaryForm, type Chunk } from './explain'
  import { follow } from './follow'
  import Recall from './Recall.svelte'
  import Tools from './Tools.svelte'
  import Words from './Words.svelte'

  /**
   * The episode as one solid block of Japanese. Help stays out of the text: a word tap opens a recall prompt below.
   * `covered`: something else is in that place. `onlook`: a word was tapped, so that should go. `onreveal`: its meaning was shown.
   */
  let { lines, words, playing, covered = false, onlook, onreveal }: { lines: StoryLine[]; words: StudyWord[]; playing: number; covered?: boolean; onlook?: () => void; onreveal?: (c: Chunk) => void } = $props()

  let at = $state(-1)
  let open = $state.raw<Chunk | null>(null)
  let english = $state(false)
  let pieces = $state(false)
  let panel = $state<HTMLElement>()
  let page: HTMLElement
  let target: HTMLElement | undefined
  const line = $derived(open && !covered ? lines[at] : undefined)

  async function pick(i: number, c: Chunk | null, el?: HTMLElement) {
    // A new word is a fresh attempt, even in the same sentence.
    english = pieces = false
    at = i
    open = c
    target = c ? el : undefined
    if (c) onlook?.()
    await tick()
    if (panel) keepVisible(panel)
  }

  backLayer(() => !!open, () => (open = null))

  function keepVisible(help: HTMLElement) {
    if (!target) return
    // A column is read to its foot, so upright the whole page has to clear the panel.
    const text = settings.vertical ? page : target
    const over = text.getBoundingClientRect().bottom + 24 - help.getBoundingClientRect().top
    if (over > 0) window.scrollBy({ top: over })
  }

  // A reveal can make the panel taller after it's already opened.
  function followHelp(help: HTMLElement) {
    const size = new ResizeObserver(() => keepVisible(help))
    size.observe(help)
    return () => size.disconnect()
  }

  /** A mouse wheel only goes up and down; columns go on to the left. */
  function onwheel(e: WheelEvent) {
    if (!settings.vertical || e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
    const before = page.scrollLeft
    page.scrollLeft -= e.deltaY * (e.deltaMode === 1 ? 24 : 1)
    // At either end the wheel moves the window as usual.
    if (page.scrollLeft !== before) e.preventDefault()
  }

  /** Some lines bring their own quotation marks. */
  const quoted = (l: StoryLine) => !!l.speaker && !/^[「『]/.test(l.pieces[0]?.segments[0]?.text ?? '')
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && open && (open = null)} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div bind:this={page} class="page jp" lang="ja" class:vertical={settings.vertical} class:furigana={settings.story.furigana} class:room={!!open} tabindex={settings.vertical ? 0 : undefined} role="region" aria-label="Story" {onwheel}>
  {#each lines as l, i (i)}{#if i}<wbr />{/if}<span class="sentence" data-line={i} class:reading={playing === i} class:picked={!!line && at === i} {@attach follow(() => playing === i)}
      >{#if l.speaker}<span class="who">{l.speaker}</span>&NoBreak;{/if}<Words line={l} quote={quoted(l)} open={line && at === i ? open : null} onpick={(c, el) => pick(i, c, el)} /></span
    >{/each}
</div>

{#if line}
  <aside bind:this={panel} {@attach followHelp} aria-label="About this word">
    <div class="inner">
      <div class="scroll">
        {#key open}<Recall answer="meaning" onreveal={() => open && onreveal?.(open)}><About {line} chunk={open} {words} /></Recall>{/key}
        {#if english}<div class="extra"><Recall answer="translation"><p>{line.en}</p></Recall></div>{/if}
        {#if pieces}<div class="extra"><Recall answer="breakdown"><About {line} {words} /></Recall></div>{/if}
      </div>
      <div class="foot">
        <Tools {line} bind:english bind:pieces />
        {#if canLookUp()}<button class="link look" onclick={() => open && lookUp(dictionaryForm(line, open))}>Jisho</button>{/if}
        <button class="link" onclick={() => (open = null)}>Close</button>
      </div>
    </div>
  </aside>
{/if}

<style>
  .page {
    padding: 10px 0; margin-bottom: 14px; max-width: 40em;
    font-size: 1.4rem; line-height: 1.75; line-break: strict;
  }
  .page.furigana { line-height: 2.05; }
  /* Centred without auto margins, which Firefox ignores on columns. */
  .page.vertical { height: clamp(300px, 62dvh, 640px); max-width: 100%; width: fit-content; position: relative; left: 50%; translate: -50%; padding: 0 6px 12px; overflow-x: auto; }
  /* So the last lines can be scrolled out from under the panel. */
  .page.room { margin-bottom: 46vh; }
  .sentence { border-radius: 6px; }
  .picked { background: color-mix(in srgb, var(--chip) 45%, transparent); }
  .reading { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  .who { font-size: 0.7em; color: var(--muted); margin-left: 0.3em; white-space: nowrap; }
  aside { position: fixed; left: 0; right: 0; bottom: 0; z-index: 2; background: var(--card); border-top: 1px solid var(--line); box-shadow: 0 -6px 24px rgb(0 0 0 / 0.14); }
  .inner { max-width: 1000px; margin: 0 auto; padding: 12px 16px max(8px, env(safe-area-inset-bottom)); }
  /* A card right below the text. It stays in sight at the bottom of the window while a long text is read. */
  @media (min-width: 1000px) {
    .page.room { margin-bottom: 14px; }
    aside { position: sticky; bottom: 16px; margin-bottom: 14px; max-width: 56rem; border: 1px solid var(--line); border-radius: 20px; box-shadow: 0 6px 28px rgb(0 0 0 / 0.2); }
    .inner { max-width: none; padding: 14px 20px 10px; }
  }
  .scroll { max-height: 34vh; overflow-y: auto; }
  .look { margin-left: auto; }
  .extra { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
  .extra p { margin: 0; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 14px; margin-top: 4px; }
</style>
