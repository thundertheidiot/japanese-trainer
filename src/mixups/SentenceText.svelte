<script lang="ts">
  import type { Sentence } from './words'

  /** A sentence with its studied word marked. `hideReading` keeps only that word's furigana out of sight. */
  let { sentence, furigana = true, hideReading = false }: { sentence: Sentence; furigana?: boolean; hideReading?: boolean } = $props()
</script>

{#snippet pieces(p: Sentence['parts'][number])}
  {#each p.segments as s, i (i)}{#if s.ruby && furigana && !(p.hit && hideReading)}<ruby>{s.text}<rt>{s.ruby}</rt></ruby>{:else}{s.text}{/if}{/each}
{/snippet}

<span class="jp" lang="ja">{#each sentence.parts as p, i (i)}{#if p.hit}<mark>{@render pieces(p)}</mark>{:else}{@render pieces(p)}{/if}{/each}</span>

<style>
  mark { background: none; color: var(--accent); font-weight: 700; border-bottom: 2px solid var(--accent); }
  rt { font-size: max(0.4em, 11px); font-weight: 400; color: var(--muted); }
</style>
