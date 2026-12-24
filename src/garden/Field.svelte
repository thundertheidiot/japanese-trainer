<script lang="ts" module>
  export interface Planted {
    id: string
    prompt: string
    title?: string
    stage: number
    thirsty?: boolean
    /** Not part of the round. */
    faint?: boolean
  }
</script>

<script lang="ts">
  import Plant from './Plant.svelte'

  /** Long words and sentences take more room, but never more than a phone has. */
  const span = (p: Planted) => `span ${Math.min(4, Math.ceil([...p.prompt].length / 4))}`

  /** Words growing in soil. With `onpick` they can be tapped, and `picked` says which are chosen; `row` keeps them on one line and hides what doesn't fit. */
  let { items, picked, onpick, row = false }: { items: Planted[]; picked?: Set<string>; onpick?: (id: string) => void; row?: boolean } = $props()
</script>

{#snippet plant(p: Planted)}
  <Plant stage={p.stage} name={p.prompt} thirsty={p.thirsty} />
  <span class="name jp" lang="ja">{p.prompt}</span>
{/snippet}

<div class="field" class:row class:low={!row && items.every((p) => p.stage === 0)}>
  {#each items as p (p.id)}
    {#if onpick}
      <button class="spot" class:faint={p.faint} aria-pressed={picked?.has(p.id)} style:grid-column={span(p)} title={p.title} onclick={() => onpick(p.id)}>{@render plant(p)}</button>
    {:else}
      <span class="spot" style:grid-column={span(p)}>{@render plant(p)}</span>
    {/if}
  {/each}
</div>

<style>
  .field { --ground: 42px; display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); }
  .spot {
    min-width: 0; max-width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: flex-end;
    height: 134px; margin: 0 0 10px; padding: 0; border: 0; font: inherit; color: inherit;
    background: linear-gradient(to top, var(--soil) var(--ground), transparent var(--ground));
  }
  /* On seeds-only fields the drawing reaches into the row above, whose taps it mustn't take. */
  .spot > :global(svg) { width: 80px; height: 92px; flex: none; pointer-events: none; }
  .name { flex: 0 0 var(--ground); line-height: var(--ground); max-width: 100%; padding: 0 3px; font-size: 1.05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  button.spot { cursor: pointer; }
  button.spot:hover { background: linear-gradient(to top, var(--soil-dark) var(--ground), transparent var(--ground)); }
  .spot[aria-pressed='true'], .spot[aria-pressed='true']:hover { background: linear-gradient(to top, var(--accent) var(--ground), transparent var(--ground)); }
  .spot[aria-pressed='true'] .name { color: var(--accent-fg); }
  .faint { opacity: 0.5; }
  /* Seeds only: nothing to leave room for above. */
  .low .spot { height: 66px; }
  /* What doesn't fit wraps out of sight, so no word is cut in half. */
  .row { display: flex; flex-wrap: wrap; height: 134px; overflow: hidden; background: linear-gradient(to top, var(--soil) var(--ground), transparent var(--ground)); }
  .row .spot { flex: 0 0 auto; min-width: 76px; background: none; margin: 0; }
</style>
