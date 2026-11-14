<script lang="ts">
  import type { ScriptDef } from '../data/kana'
  import { rowKey } from '../lib/quiz/selection'

  let {
    script,
    selection,
    ontoggle,
  }: { script: ScriptDef; selection: Set<string>; ontoggle: (keys: string[]) => void } = $props()

  const groupKeys = (groupId: string) =>
    script.groups.find((g) => g.id === groupId)!.rows.map((r) => rowKey(script.id, groupId, r.id))
  const allKeys = $derived(script.groups.flatMap((g) => groupKeys(g.id)))
</script>

<div class="col" data-script={script.id}>
  <h2>
    <span class="title">{script.name} <span class="jp">{script.nativeName}</span></span>
    <button class="link" onclick={() => ontoggle(allKeys)}>all / none</button>
  </h2>
  {#each script.groups as group (group.id)}
    <div class="group">
      <div class="group-head">
        <span>{group.name}</span>
        <button class="link" onclick={() => ontoggle(groupKeys(group.id))}>all / none</button>
      </div>
      <div class="rows">
        {#each group.rows as row (row.id)}
          {@const key = rowKey(script.id, group.id, row.id)}
          <button
            class="row jp"
            class:on={selection.has(key)}
            title={row.entries.map((e) => e.kana).join(' ')}
            onclick={() => ontoggle([key])}
          >
            {row.entries[0].kana}<small>{row.id}</small>
          </button>
        {/each}
      </div>
    </div>
  {/each}
</div>

<style>
  .col { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
  h2 { margin: 0; font-size: 1.15rem; display: flex; justify-content: space-between; align-items: center; }
  .title { color: var(--script-color); }
  .group { margin-top: 14px; }
  .group-head {
    display: flex; justify-content: space-between; align-items: center; font-size: 0.8rem;
    text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-bottom: 6px;
  }
  .rows { display: flex; flex-wrap: wrap; gap: 6px; }
  .row {
    border: 1px solid var(--line); background: var(--chip); color: var(--fg);
    border-radius: 8px; padding: 6px 8px; cursor: pointer; font-size: 1rem; min-width: 44px;
  }
  .row small { display: block; font-size: 0.65rem; color: var(--muted); font-family: var(--font-ui); }
  .row.on { background: var(--script-color); border-color: var(--script-color); color: var(--accent-fg); }
  .row.on small { color: var(--accent-fg); opacity: 0.8; }
</style>
