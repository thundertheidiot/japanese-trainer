<script lang="ts">
  import { chooseGrammar, GRAMMAR, grammarItemId, type GrammarPoint } from '../../server/grammar'
  import { history, recordAnswer, statusOf } from '../lib/history.svelte'
  import { syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import PointCard from './PointCard.svelte'

  const met = $derived(GRAMMAR.filter((g) => history[grammarItemId(g.id)]))
  const next = $derived(chooseGrammar(history).introduce)
  const STATUS = { new: '', due: 'due', learning: 'learning', known: 'known' }

  function known(point: GrammarPoint) {
    recordAnswer({ id: grammarItemId(point.id), prompt: point.name, meaning: point.short }, true, { mode: 'known' })
    void syncHistory()
  }
</script>

{#snippet item(point: GrammarPoint, status: string)}
  <li>
    <details>
      <summary><span class="jp name">{point.name}</span> <span class="muted">{point.short}</span> <span class="status" data-status={status}>{status}</span></summary>
      <div class="body">
        <PointCard {point} />
        {#if status === 'next' && settings.trackProgress}<button class="btn small ghost" onclick={() => known(point)}>I know this already</button>{/if}
      </div>
    </details>
  </li>
{/snippet}

<h2>Grammar so far</h2>
{#if !met.length}<p class="muted">Nothing yet. Each episode brings one new point, and asks about it afterwards.</p>{/if}
<ul>
  {#each met as point (point.id)}{@render item(point, STATUS[statusOf(grammarItemId(point.id))])}{/each}
  {#if next}{#key next.id}{@render item(next, 'next')}{/key}{/if}
</ul>
{#if met.length && !next}<p class="muted">{met.length === GRAMMAR.length ? "That's all of them." : 'No new point until these are steadier.'}</p>{/if}

<style>
  h2 { font-size: 1.05rem; margin: 28px 0 8px; }
  .muted { color: var(--muted); }
  ul { list-style: none; margin: 0; padding: 0; background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
  li + li { border-top: 1px solid var(--line); }
  summary { cursor: pointer; padding: 11px 14px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
  .name { font-weight: 600; }
  .status { margin-left: auto; font-size: 0.8rem; color: var(--muted); }
  .status[data-status='due'] { color: var(--accent); }
  .status[data-status='known'] { color: var(--ok); }
  .body { padding: 0 14px 12px; }
</style>
