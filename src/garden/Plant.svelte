<script lang="ts">
  import { BARE, seedOf } from './plants'

  /** A plant from seed (0) to flower (4). `name` decides its colour and shape. Thirsty ones hang their heads. */
  let { stage, name = '', thirsty = false }: { stage: number; name?: string; thirsty?: boolean } = $props()

  const COLORS = ['--katakana', '--hiragana', '--mixed', '--warn', '--accent']
  const seed = $derived(seedOf(name))
  const color = $derived(`var(${COLORS[seed % 5]})`)
  const petals = $derived(5 + (seed % 3))
  const lean = $derived(((seed % 3) - 1) * 4)
  const slim = $derived(seed % 2 === 1)
  const top = $derived([86, 58, 40, 26, 30][stage])
  /** Leaves in pairs, from the bottom up. */
  const leaves = $derived([[80, 1], [62, 0.85]].slice(0, stage > 1 ? 2 : stage))

  const leaf = (y: number, size: number, side: number) => {
    const [w, h] = [(slim ? 20 : 16) * size, (slim ? 9 : 17) * size]
    return `M40 ${y}q${side * 9 * size} ${-3 * size} ${side * w} ${-h}q${-side * 14 * size} ${-2 * size} ${-side * w} ${h}`
  }
</script>

<svg viewBox="0 0 80 92" preserveAspectRatio="xMidYMax" class:thirsty style:--bare={BARE[stage]} aria-hidden="true">
  <path class="mound" d="M27 92q13-8 26 0z" />
  {#if stage === 0}
    <ellipse class="seed" cx="40" cy="87" rx="4.5" ry="3.2" />
  {:else}
    <g class="top">
      <path class="stem" d="M40 92Q{40 + lean} {(92 + top) / 2} 40 {top}" />
      {#each leaves as [y, size] (y)}<path class="leaf" d="{leaf(y, size, -1)}{leaf(y - 6, size, 1)}" />{/each}
      {#if stage === 3}<path fill={color} d="M40 {top + 6}q-11-9 0-24q11 15 0 24" />{/if}
      {#if stage === 4}
        {#each { length: petals } as _, i (i)}<ellipse fill={color} cx="40" cy={top - 14} rx={slim ? 6 : 8} ry="11" transform="rotate({(i * 360) / petals} 40 {top - 3})" />{/each}
        <circle class="heart" cx="40" cy={top - 3} r="6" />
      {/if}
    </g>
  {/if}
</svg>

<style>
  svg { display: block; overflow: visible; }
  .mound { fill: var(--soil-dark); }
  .seed { fill: var(--muted); }
  .stem { stroke: var(--kanji); stroke-width: 3; stroke-linecap: round; fill: none; }
  .leaf { fill: var(--kanji); }
  .heart { fill: var(--card); }
  .top { transform-origin: 40px 90px; transition: transform 0.6s cubic-bezier(0.3, 1.5, 0.5, 1), opacity 0.4s; }
  .thirsty .top { transform: rotate(19deg) scaleY(0.88); opacity: 0.6; }
</style>
