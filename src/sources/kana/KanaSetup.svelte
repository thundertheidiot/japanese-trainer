<script lang="ts">
  import ModePicker from '../../components/ModePicker.svelte'
  import ScriptColumn from '../../components/ScriptColumn.svelte'
  import StartBar from '../../components/StartBar.svelte'
  import { SCRIPTS } from '../../data/kana'
  import { toggleKeys } from '../../lib/quiz/selection'
  import { settings } from '../../lib/settings.svelte'
  import type { SourceSetupProps } from '../types'
  import { buildKanaPool } from './pool'

  let { onstart }: SourceSetupProps = $props()

  const selection = $derived(new Set(settings.selection))
  const pool = $derived(buildKanaPool(settings.selection))
</script>

<p class="sub">Pick a mode and the rows to drill. You can mix hiragana and katakana.</p>
<ModePicker />
<div class="cols">
  {#each SCRIPTS as script (script.id)}
    <ScriptColumn {script} {selection} ontoggle={(keys) => (settings.selection = toggleKeys(settings.selection, keys))} />
  {/each}
</div>
<StartBar count={pool.length} unit="kana" onstart={() => onstart(pool)} />

<style>
  .sub { color: var(--muted); margin: 0 0 16px; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 720px) { .cols { grid-template-columns: 1fr; } }
</style>
