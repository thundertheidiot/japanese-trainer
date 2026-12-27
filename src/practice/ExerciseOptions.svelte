<script lang="ts">
  import { currentModeId, settings } from '../lib/settings.svelte'
  import { getMode, resolveOptions } from '../modes/registry'

  /** What the chosen exercise can do differently. */
  const mode = $derived(getMode(currentModeId(), settings.sourceId))
  const values = $derived(resolveOptions(mode, settings.modeOptions[mode.id]))
</script>

{#if mode.options.length}
  <div class="line" role="group" aria-label="Options">
    <span class="name">Options</span>
    <div class="chips">
      {#each mode.options as o (o.key)}
        <label class="chip" class:on={values[o.key]}>
          <input type="checkbox" checked={values[o.key]} onchange={(e) => (settings.modeOptions[mode.id] = { ...settings.modeOptions[mode.id], [o.key]: e.currentTarget.checked })} />{o.label}
        </label>
      {/each}
    </div>
  </div>
{/if}
