<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte'
  import { settings } from '../lib/settings.svelte'
  import { ready } from '../practice/ready.svelte'

  /** Start, in reach however long the page is. `size` is how much of what, as in "20 words". `what` says what kind of round it is, for the list on phones. `busy` is what is going on instead. `children` go next to it. */
  let { size, what = '', busy = '', disabled = false, onstart, children }: {
    size: string; what?: string; busy?: string; disabled?: boolean; onstart: () => void; children?: Snippet
  } = $props()

  /** Scrolling to something, such as what Tab moves to, stops clear of the bar. */
  let height = $state(0)
  $effect(() => {
    document.documentElement.style.scrollPaddingBottom = `${height + 12}px`
    return () => document.documentElement.style.removeProperty('scroll-padding-bottom')
  })

  function start() {
    settings.played = settings.sourceId
    onstart()
  }
  $effect(() => {
    Object.assign(ready, { start, disabled: disabled || !!busy, what: [what, size].filter(Boolean).join(', ') })
  })
  onDestroy(() => {
    if (ready.start === start) ready.start = null
  })
</script>

<div class="bar bleed" bind:offsetHeight={height}>
  <button class="btn" disabled={disabled || !!busy} onclick={start}>{busy || (size ? `Start ${size}` : 'Start')}</button>
  {@render children?.()}
</div>

<style>
  .bar { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; padding-block: 12px max(12px, env(safe-area-inset-bottom)); background: var(--card); }
  @media (max-width: 819.98px) {
    .bar { margin-top: auto; box-shadow: 0 -6px 24px rgb(0 0 0 / 0.13); }
    .bar > :global(.btn) { flex: 1 1 auto; }
  }
</style>
