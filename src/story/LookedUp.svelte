<script lang="ts">
  import { history } from '../lib/history.svelte'
  import { canDrill, isWaiting, lookupsOf } from '../lib/lookups.svelte'

  /** At the end of an episode: the words whose meaning was looked up in it. */
  let { day }: { day: string } = $props()

  const all = $derived(lookupsOf(day).filter((l) => l.joined))
  const drilled = $derived(all.filter(canDrill))
  const others = $derived(all.filter((l) => !canDrill(l)))
</script>

{#if all.length}
  <section class="card" aria-labelledby="looked-up">
    <h3 id="looked-up">Words you looked up</h3>
    {#if drilled.length}
      {#if drilled.some((l) => isWaiting(l, history))}<p class="muted">Added to your trouble words in the Garden.</p>{/if}
      <ul>
        {#each drilled as l (l.id)}
          <li><span class="jp word">{l.text}</span> {#if l.reading !== l.text}<span class="jp">{l.reading}</span>{/if} · {l.meaning}</li>
        {/each}
      </ul>
    {/if}
    {#if others.length}<p class="muted">Not added, as they can't be drilled: <span class="jp">{others.map((l) => l.text).join('、')}</span></p>{/if}
  </section>
{/if}

<style>
  .card { background: var(--card); border-radius: 20px; padding: 20px; margin: 14px 0; }
  h3 { font-size: 1.2rem; margin: 0 0 8px; }
  p { margin: 0 0 8px; }
  p:last-child { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 4px 0; overflow-wrap: anywhere; }
  ul + p { margin-top: 8px; }
  .word { font-weight: 600; font-size: 1.1rem; }
</style>
