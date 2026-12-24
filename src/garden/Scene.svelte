<script lang="ts">
  import type { Snippet } from 'svelte'
  import Plant from './Plant.svelte'

  /** One word at a time: the question above, its plant below, and what you do about it in the ground. */
  let { stage, name, thirsty = false, pour = false, children, ground }: {
    stage: number; name: string; thirsty?: boolean
    /** Rain on it. */
    pour?: boolean
    children: Snippet; ground: Snippet
  } = $props()
</script>

<div class="scene bleed">
  <div class="above">{@render children()}</div>
  <div class="plant" class:pour>
    {#each [-34, -12, 10, 32] as x, i (x)}<i style="left:calc(50% + {x}px); animation-delay:{i * 50}ms"></i>{/each}
    <Plant {stage} {name} thirsty={thirsty && !pour} />
  </div>
  <div class="ground bleed">{@render ground()}</div>
</div>

<style>
  .scene { flex: 1; display: flex; flex-direction: column; text-align: center; }
  .plant { position: relative; flex: 1 0 auto; display: flex; justify-content: center; align-items: flex-end; min-height: 150px; padding-top: 12px; }
  .plant > :global(svg) { height: clamp(130px, 24vh, 210px); }
  .ground { position: sticky; bottom: 0; z-index: 1; background: var(--soil); padding-block: 16px max(18px, env(safe-area-inset-bottom)); }
  i { position: absolute; top: 0; width: 10px; height: 14px; margin-left: -5px; border-radius: 50% 50% 50% 50% / 65% 65% 38% 38%; background: var(--hiragana); opacity: 0; }
  .pour i { animation: rain 0.4s ease-in forwards; }
  @keyframes rain { 0% { opacity: 1; } 85% { opacity: 1; } 100% { opacity: 0; transform: translateY(170px); } }
  @media (prefers-reduced-motion: reduce) { .pour i { animation: none; } }
</style>
