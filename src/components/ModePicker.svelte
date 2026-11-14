<script lang="ts">
  import { currentModeId, setCurrentModeId } from '../lib/settings.svelte'
  import { MODES } from '../modes/registry'
</script>

<div class="modes" role="radiogroup" aria-label="Quiz mode">
  {#each MODES as m (m.id)}
    <button class="mode" class:on={m.id === currentModeId()} role="radio" aria-checked={m.id === currentModeId()}
      onclick={() => setCurrentModeId(m.id)}>
      <strong>{m.name}</strong>
      <span>{m.description}</span>
    </button>
  {/each}
</div>

<style>
  .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .mode {
    text-align: left; cursor: pointer; background: var(--card); color: var(--fg);
    border: 2px solid var(--line); border-radius: 12px; padding: 12px 14px; font: inherit;
    display: flex; flex-direction: column; gap: 2px;
  }
  .mode span { color: var(--muted); font-size: 0.9rem; }
  .mode.on { border-color: var(--accent); }
</style>
