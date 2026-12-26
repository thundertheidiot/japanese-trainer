<script lang="ts">
  import { chooseGrammar, GRAMMAR, grammarItemId, grammarSections } from '../../server/grammar'
  import { history, statusOf } from '../lib/history.svelte'
  import { settings } from '../lib/settings.svelte'
  import { isKnown, setKnown } from './known'
  import PointCard from './PointCard.svelte'

  const SECTIONS = grammarSections()
  const STATUS = { new: '', due: 'due', learning: 'learning', known: 'known' }

  const next = $derived(chooseGrammar(history).introduce)
  const allMet = $derived(GRAMMAR.every((g) => history[grammarItemId(g.id)]))
  /** Ticks that aren't saved yet. */
  let draft = $state<Record<string, boolean>>({})
  const ticked = (id: string) => draft[id] ?? isKnown(id)
  const changes = $derived(Object.keys(draft).length)

  function tick(id: string, on: boolean) {
    if (on === isKnown(id)) delete draft[id]
    else draft[id] = on
  }

  function save() {
    setKnown($state.snapshot(draft))
    draft = {}
  }

  const status = (id: string) => (id === next?.id ? 'next' : STATUS[statusOf(grammarItemId(id))])
</script>

<h2>Grammar</h2>
<p class="muted">
  Everything the story teaches, in order, one new point per episode.
  {#if settings.trackProgress}Tick what you already know and the story skips it. You'll be asked about it again after a week or more.{/if}
</p>
<p class="muted">
  {#if next}Next: <span class="jp" lang="ja">{next.name}</span>, {next.short}
  {:else if allMet}You've met all of it.
  {:else}No new point until the ones you're learning are steadier.{/if}
</p>

{#each SECTIONS as { title, points } (title)}
  {@const known = points.filter((g) => ticked(g.id)).length}
  <details class="section">
    <summary>{title} <span class="status">{known} of {points.length} known</span></summary>
    {#if settings.trackProgress}
      <label class="all"><input
        type="checkbox"
        checked={known === points.length}
        indeterminate={known > 0 && known < points.length}
        onchange={(e) => points.forEach((g) => tick(g.id, e.currentTarget.checked))}
      /> I know all of these</label>
    {/if}
    <ul>
      {#each points as point (point.id)}
        {@const now = status(point.id)}
        <li>
          {#if settings.trackProgress}
            <label class="tick"><input type="checkbox" aria-label="I know {point.name}, {point.short}" checked={ticked(point.id)} onchange={(e) => tick(point.id, e.currentTarget.checked)} /></label>
          {/if}
          <details>
            <summary><span class="jp name" lang="ja">{point.name}</span> <span class="muted">{point.short}</span> <span class="status" data-status={now}>{now}</span></summary>
            <div class="body"><PointCard {point} /></div>
          </details>
        </li>
      {/each}
    </ul>
  </details>
{/each}

{#if changes}
  <div class="save">
    <span role="status">{changes} {changes === 1 ? 'change' : 'changes'}</span>
    <button class="btn small ghost" onclick={() => (draft = {})}>Cancel</button>
    <button class="btn small" onclick={save}>Save</button>
  </div>
{/if}

<style>
  h2 { font-size: 1.05rem; margin: 28px 0 8px; }
  p { margin: 0 0 8px; }
  .section { background: var(--card); border-radius: 20px; margin-top: 8px; }
  .section > summary { font-weight: 600; }
  .section > summary::before { content: '▸'; color: var(--muted); }
  .section[open] > summary::before { content: '▾'; }
  .section > summary .status { font-weight: 400; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: flex-start; border-top: 1px solid var(--line); }
  li details { flex: 1; min-width: 0; }
  summary { cursor: pointer; padding: 11px 14px; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
  li summary { padding-left: 4px; }
  label { cursor: pointer; }
  /* Large enough for a thumb. */
  .tick { padding: 12px 10px 12px 14px; }
  .all { display: block; padding: 10px 14px; }
  input { width: 18px; height: 18px; margin: 0; vertical-align: middle; }
  .all input { margin-right: 8px; }
  .name { font-weight: 600; }
  .status { margin-left: auto; font-size: 0.8rem; color: var(--muted); }
  .status[data-status='due'], .status[data-status='next'] { color: var(--accent); }
  .status[data-status='known'] { color: var(--ok); }
  .body { padding: 0 14px 12px 4px; }
  .save {
    position: sticky; bottom: max(12px, env(safe-area-inset-bottom)); z-index: 2; display: flex; align-items: center; gap: 10px;
    margin-top: 12px; padding: 10px 14px; border-radius: 20px; background: var(--card); box-shadow: 0 4px 20px rgb(0 0 0 / 0.24);
  }
  .save span { margin-right: auto; }
</style>
