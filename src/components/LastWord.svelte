<script lang="ts">
  import { fade } from 'svelte/transition'
  import { answerLabel } from '../lib/quiz/answer'
  import { speakItem, speechSupported } from '../lib/speech.svelte'
  import type { QuizItem } from '../lib/quiz/types'

  /** The word just answered, with reading and meaning. `empty` shows until there is one. */
  let { item, empty = '', note = '' }: { item: QuizItem | null; empty?: string; note?: string } = $props()
</script>

<div class="last" aria-live="polite">
  {#if item}
    {#key item.id}
      <div class="reveal" in:fade={{ duration: 150 }}>
        <span class="jp big" data-script={item.script}>{item.prompt}</span>
        {#if item.reading}<span class="jp">{item.reading}</span>{/if}
        <span class="romaji">{answerLabel(item)}</span>
        <span class="muted">{item.meaning}</span>
        {#if note}<span class="note">{note}</span>{/if}
        {#if speechSupported}
          <button class="link say" onclick={() => speakItem(item, true)} aria-label="Say it again" title="Say it again">🔊</button>
        {/if}
      </div>
    {/key}
  {:else}
    <span class="muted">{empty}</span>
  {/if}
</div>

<style>
  .last {
    min-height: 3.2rem; margin-top: 18px; display: flex; justify-content: center; align-items: center;
    background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; text-align: center;
  }
  .reveal { display: flex; flex-wrap: wrap; gap: 4px 14px; justify-content: center; align-items: baseline; }
  .big { font-size: 1.4rem; font-weight: 700; color: var(--script-color); }
  .romaji { font-weight: 600; }
  .say { font-size: 1rem; }
  .muted { color: var(--muted); }
  .note { color: var(--warn); }
</style>
