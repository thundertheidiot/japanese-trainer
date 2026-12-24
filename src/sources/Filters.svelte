<script lang="ts">
  import type { Snippet } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'

  /** What to draw words from. Folded on phones, so the words themselves are in sight. */
  let { children }: { children: Snippet } = $props()
  const wide = new MediaQuery('min-width: 700px', true)
</script>

{#if wide.current}
  {@render children()}
{:else}
  <details>
    <summary>Filters</summary>
    {@render children()}
  </details>
{/if}

<style>
  details { margin-bottom: 14px; }
  summary { min-height: 44px; display: flex; align-items: center; color: var(--accent); font-weight: 700; cursor: pointer; }
  summary::before { content: '＋'; margin-right: 8px; }
  details[open] summary::before { content: '－'; }
</style>
