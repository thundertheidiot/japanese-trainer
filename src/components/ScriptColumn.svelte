<script lang="ts">
  import type { KanaRow, ScriptDef } from '../data/kana'
  import Plant from '../garden/Plant.svelte'
  import { stageById } from '../garden/plants'
  import { history, statusOf } from '../lib/history.svelte'
  import { rowKey } from '../lib/quiz/selection'

  /** The rows of a script, to switch on and off. With `plants` every kana shows how well you know it. */
  let {
    script,
    selection,
    ontoggle,
    onpick,
    plants = false,
  }: {
    script: ScriptDef; selection: Set<string>; ontoggle: (keys: string[]) => void
    /** Replace what is chosen of this script. Offers rows by how they're going. */
    onpick?: (keys: string[]) => void
    plants?: boolean
  } = $props()

  const groupKeys = (groupId: string) =>
    script.groups.find((g) => g.id === groupId)!.rows.map((r) => rowKey(script.id, groupId, r.id))
  const allKeys = $derived(script.groups.flatMap((g) => groupKeys(g.id)))

  const idOf = (kana: string) => `${script.id}:${kana}`
  const is = {
    due: (kana: string) => statusOf(idOf(kana)) === 'due',
    // Missed at some point, and not known yet.
    shaky: (kana: string) => !!history[idOf(kana)]?.misses && statusOf(idOf(kana)) !== 'known',
    'not started': (kana: string) => statusOf(idOf(kana)) === 'new',
  }
  const quick = $derived(
    onpick
      ? Object.entries(is)
          .map(([label, test]) => ({
            label,
            keys: script.groups.flatMap((g) => g.rows.filter((r: KanaRow) => r.entries.some((e) => test(e.kana))).map((r) => rowKey(script.id, g.id, r.id))),
          }))
          .filter((q) => q.keys.length)
      : [],
  )
</script>

<section data-script={script.id} id={plants ? `script-${script.id}` : undefined}>
  <h2>
    <span class="title">{script.name} <span class="jp" lang="ja">{script.nativeName}</span></span>
    <button class="link" onclick={() => ontoggle(allKeys)}>All / none</button>
  </h2>
  {#if quick.length}
    <p class="quick">
      <span class="muted">Pick rows with kana that are</span>
      {#each quick as q (q.label)}<button class="link" onclick={() => onpick!(q.keys)}>{q.label} ({q.keys.length})</button>{/each}
    </p>
  {/if}
  {#each script.groups as group (group.id)}
    <div class="group-head">
      <h3>{group.name}</h3>
      <button class="link" aria-label="All or none of {group.name}" onclick={() => ontoggle(groupKeys(group.id))}>All / none</button>
    </div>
    <div class="rows" class:plants>
      {#each group.rows as row (row.id)}
        {@const key = rowKey(script.id, group.id, row.id)}
        <button class="row jp" lang="ja" aria-pressed={selection.has(key)} aria-label="{row.id} row: {row.entries.map((e) => e.kana).join(' ')}" onclick={() => ontoggle([key])}>
          {#each row.entries as e (e.kana)}
            <span class="kana" title={e.romaji[0]}>
              {#if plants}<Plant stage={stageById(idOf(e.kana))} name={e.kana} thirsty={is.due(e.kana)} />{/if}
              <span class="name">{e.kana}</span>
            </span>
          {/each}
        </button>
      {/each}
    </div>
  {/each}
</section>

<style>
  section { margin-bottom: 28px; }
  h2 { margin: 0; font-size: 1.35rem; display: flex; justify-content: space-between; align-items: center; }
  h3 { margin: 0; font-size: 1rem; font-weight: 500; color: var(--muted); }
  .title { color: var(--script-color); }
  .quick { margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 10px; }
  .group-head { display: flex; justify-content: space-between; align-items: center; margin: 18px 0 4px; }
  .rows { display: grid; grid-template-columns: repeat(auto-fill, minmax(156px, 1fr)); gap: 8px; }
  .row { display: flex; min-height: 42px; padding: 0; border: 0; border-radius: 12px; font: inherit; font-family: var(--font-jp); color: var(--fg); background: var(--chip); cursor: pointer; overflow: hidden; }
  .kana { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; }
  /* Narrow ones are drawn smaller, so less than their whole height is left out. */
  .kana > :global(svg) { width: 100%; max-width: 56px; height: 52px; margin-top: calc(var(--bare) * -52px); }
  .name { width: 100%; height: 38px; line-height: 38px; text-align: center; font-size: 1.15rem; white-space: nowrap; }
  .row:hover { background: var(--line); }
  .plants .row { background: none; border-radius: 0; padding-top: 6px; }
  .plants .name { background: var(--soil); }
  .plants .row:hover .name { background: var(--soil-dark); }
  .row[aria-pressed='true'], .plants .row[aria-pressed='true'] .name { background: var(--script-color); color: var(--accent-fg); }
  .plants .row[aria-pressed='true'] { background: none; }
</style>
