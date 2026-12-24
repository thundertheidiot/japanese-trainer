<script lang="ts">
  import { currentModeId, setCurrentModeId, settings } from '../lib/settings.svelte'
  import { getMode, modesFor } from '../modes/registry'

  const modes = $derived(modesFor(settings.sourceId))
  const active = $derived(getMode(currentModeId(), settings.sourceId))
</script>

<div class="modes">
  <div class="chips" role="radiogroup" aria-label="How to practice">
    {#each modes as m (m.id)}
      <label class="chip"><input type="radio" name="mode" checked={m.id === active.id} onchange={() => setCurrentModeId(m.id)} />{m.name}</label>
    {/each}
  </div>
  <p class="muted">{active.description}</p>
</div>

<style>
  .modes { margin-bottom: 18px; }
  p { margin: 8px 0 0; }
</style>
