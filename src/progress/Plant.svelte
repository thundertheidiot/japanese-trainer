<script lang="ts">
  /** A plant from seed (0) to flower (4). Thirsty ones hang their heads. */
  let { stage, thirsty = false }: { stage: number; thirsty?: boolean } = $props()
  const top = $derived([33, 26, 19, 13, 12][stage])
</script>

<svg viewBox="0 0 40 40" class:thirsty aria-hidden="true">
  <path class="soil" d="M8 36 Q20 31 32 36 Z" />
  {#if stage === 0}
    <ellipse class="seed" cx="20" cy="32.5" rx="2.6" ry="1.9" />
  {:else}
    <g class="top">
      <path class="stem" d="M20 34 V{top}" />
      <path class="leaf" d="M20 30 q-7 -1 -8 -6 q7 0 8 6 M20 28 q7 -1 8 -6 q-7 0 -8 6" />
      {#if stage >= 2}<path class="leaf" d="M20 24 q-6 -1 -7 -5 q6 0 7 5 M20 22 q6 -1 7 -5 q-6 0 -7 5" />{/if}
      {#if stage === 3}<path class="bud" d="M20 14 q-4.5 -4 0 -9 q4.5 5 0 9" />{/if}
      {#if stage === 4}
        {#each [0, 72, 144, 216, 288] as a (a)}<ellipse class="petal" cx="20" cy="5.6" rx="3.4" ry="4.4" transform="rotate({a} 20 11)" />{/each}
        <circle class="heart" cx="20" cy="11" r="2.8" />
      {/if}
    </g>
  {/if}
</svg>

<style>
  svg { display: block; width: 100%; height: auto; overflow: visible; }
  .soil { fill: color-mix(in srgb, var(--muted) 45%, transparent); }
  .seed { fill: var(--muted); }
  .stem { stroke: var(--kanji); stroke-width: 1.8; stroke-linecap: round; fill: none; }
  .leaf { fill: var(--kanji); }
  .bud, .petal { fill: var(--katakana); }
  .heart { fill: var(--warn); }
  .top { transform-origin: 20px 34px; }
  .thirsty .top { transform: rotate(16deg); opacity: 0.55; }
</style>
