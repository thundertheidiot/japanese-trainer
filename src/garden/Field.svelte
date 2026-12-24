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
  import { BARE } from './plants'

  /** Long words and sentences take more room, but never more than a phone has. */
  const span = (p: Planted) => `span ${Math.min(4, Math.ceil([...p.prompt].length / 4))}`

  /** Words growing in soil. With `onpick` they can be tapped, and `picked` says which are chosen; `row` keeps them on one line and hides what doesn't fit. */
  let { items, picked, onpick, row = false }: { items: Planted[]; picked?: Set<string>; onpick?: (id: string) => void; row?: boolean } = $props()
</script>

{#snippet plant(p: Planted)}
  <Plant stage={p.stage} name={p.prompt} thirsty={p.thirsty} />
  <span class="name jp" lang="ja">{p.prompt}</span>
{/snippet}

<div class="field" class:row style:--least={row ? Math.min(...items.map((p) => BARE[p.stage])) : undefined}>
  {#each items as p (p.id)}
    {#if onpick}
      <button class="spot" class:faint={p.faint} aria-pressed={picked?.has(p.id)} style:grid-column={span(p)} title={p.title} onclick={() => onpick(p.id)}>{@render plant(p)}</button>
    {:else}
      <span class="spot" style:grid-column={span(p)}>{@render plant(p)}</span>
    {/if}
  {/each}
</div>

<style>
  .field { --ground: 42px; --plant: 92px; --air: 4px; display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); }
  .spot {
    min-width: 0; max-width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: flex-end;
    margin: 0 0 10px; padding: var(--air) 0 0; border: 0; font: inherit; color: inherit;
    background: linear-gradient(to top, var(--soil) var(--ground), transparent var(--ground));
  }
  /* The empty part of the drawing reaches into the row above, whose taps it mustn't take. */
  .spot > :global(svg) { width: 80px; height: var(--plant); margin-top: calc(var(--bare) * -1 * var(--plant)); flex: none; pointer-events: none; }
  .name { flex: 0 0 var(--ground); line-height: var(--ground); max-width: 100%; padding: 0 3px; font-size: 1.05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  button.spot { cursor: pointer; }
  button.spot:hover { background: linear-gradient(to top, var(--soil-dark) var(--ground), transparent var(--ground)); }
  .spot[aria-pressed='true'], .spot[aria-pressed='true']:hover { background: linear-gradient(to top, var(--accent) var(--ground), transparent var(--ground)); }
  .spot[aria-pressed='true'] .name { color: var(--accent-fg); }
  .faint { opacity: 0.5; }
  /* What doesn't fit wraps out of sight, so no word is cut in half. */
  .row { display: flex; flex-wrap: wrap; height: calc(var(--ground) + var(--air) + (1 - var(--least)) * var(--plant)); overflow: hidden; background: linear-gradient(to top, var(--soil) var(--ground), transparent var(--ground)); }
  .row .spot { flex: 0 0 auto; height: 100%; min-width: 76px; background: none; margin: 0; }
</style>
