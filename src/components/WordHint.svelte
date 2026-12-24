<script lang="ts">
  import type { QuizItem } from '../lib/quiz/types'

  /**
   * For a word that's written like another one: which of them this is. Its example sentence, or
   * without one whichever of reading and meaning isn't being asked for.
   */
  let { item, asks }: { item: QuizItem; asks: 'reading' | 'meaning' } = $props()

  /** Furigana already tells the readings apart. */
  const needed = $derived(item.shared && !(asks === 'reading' && item.segments))
  const other = $derived(asks === 'reading' ? item.meaning : item.reading)
</script>

{#if needed && item.context}
  <span class="jp hint">{item.context.before}<b>{item.context.word}</b>{item.context.after}</span>
{:else if needed && other}
  <span class="hint" class:jp={asks === 'meaning'}>{other}</span>
{/if}

<style>
  .hint { color: var(--muted); font-weight: 400; line-height: 1.6; }
  b { color: var(--fg); }
</style>
