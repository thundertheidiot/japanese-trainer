<script lang="ts">
  import { fade } from 'svelte/transition'
  import { answerLabel } from '../lib/quiz/answer'
  import { canSpeak, speakItem } from '../lib/speech.svelte'
  import type { QuizItem } from '../lib/quiz/types'

  /** The word just answered, with reading and meaning. */
  let { item, note = '' }: { item: QuizItem | null; note?: string } = $props()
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
        {#if canSpeak()}
          <button class="link" onclick={() => speakItem(item, true)}>Listen</button>
        {/if}
      </div>
    {/key}
  {/if}
</div>

<style>
  .last {
    min-height: 3.2rem; margin-top: 10px; display: flex; justify-content: center; align-items: center;
    text-align: center;
  }
  .reveal { display: flex; flex-wrap: wrap; gap: 4px 14px; justify-content: center; align-items: baseline; }
  .big { font-size: 1.4rem; font-weight: 700; color: var(--script-color); }
  .romaji { font-weight: 600; }
  .note { color: var(--warn); }
</style>
