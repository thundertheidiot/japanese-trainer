<script lang="ts">
  import type { QuizItem } from '../lib/quiz/types'
  /** Renders an item's prompt, with furigana when the item has segments. */
  let { item }: { item: QuizItem } = $props()
</script>

<span class="jp prompt">
  {#if item.segments}
    {#each item.segments as s, i (i)}
      {#if s.ruby}<ruby>{s.text}<rt>{s.ruby}</rt></ruby>{:else}{s.text}{/if}
    {/each}
  {:else}
    {item.prompt}
  {/if}
</span>

<style>
  rt { font-size: max(0.35em, 11px); font-weight: 400; color: var(--muted); }
</style>
