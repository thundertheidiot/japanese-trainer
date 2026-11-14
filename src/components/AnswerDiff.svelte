<script lang="ts">
  import { explainMistake, isNearMiss } from '../lib/quiz/diff'
  import type { QuizItem } from '../lib/quiz/types'

  /** Shows what was typed against the closest accepted spelling, highlighting the differences. */
  let { item, typed, compact = false }: { item: QuizItem; typed: string; compact?: boolean } = $props()

  const ops = $derived(explainMistake(item, typed))
</script>

{#if isNearMiss(ops)}
<div class="diff" class:compact aria-label="Your answer compared with the correct spelling">
  <span class="tag">you</span>
  <span class="line">
    {#each ops as op, i (i)}
      {#if op.type === 'eq'}<span>{op.a}</span>
      {:else if op.type === 'sub'}<span class="wrong">{op.a}</span>
      {:else if op.type === 'ins'}<span class="wrong extra">{op.a}</span>
      {:else}<span class="gap" title="missing"></span>{/if}
    {/each}
  </span>
  <span class="tag">ans</span>
  <span class="line">
    {#each ops as op, i (i)}
      {#if op.type === 'eq'}<span>{op.b}</span>
      {:else if op.type === 'sub' || op.type === 'del'}<span class="right">{op.b}</span>{/if}
    {/each}
  </span>
</div>
{/if}

<style>
  .diff {
    display: inline-grid; grid-template-columns: auto auto; gap: 2px 10px; align-items: baseline;
    font-family: ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace; font-size: 1.05rem; text-align: left;
  }
  .diff.compact { font-size: 0.75rem; gap: 0 6px; }
  .tag { font-family: var(--font-ui); font-size: 0.7em; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .line { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--fg); }
  .wrong { background: color-mix(in srgb, var(--bad) 30%, transparent); color: var(--bad); border-radius: 2px; font-weight: 700; }
  .extra { text-decoration: line-through; }
  .right { background: color-mix(in srgb, var(--ok) 28%, transparent); color: var(--ok); border-radius: 2px; font-weight: 700; }
  .gap {
    display: inline-block; width: 2px; height: 1em; margin: 0 1px; vertical-align: text-bottom;
    background: var(--bad); border-radius: 1px;
  }
</style>
