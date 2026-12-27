<script lang="ts">
  import ScriptColumn from '../../components/ScriptColumn.svelte'
  import StartBar from '../../components/StartBar.svelte'
  import { SCRIPTS } from '../../data/kana'
  import { toggleKeys } from '../../lib/quiz/selection'
  import { currentModeId, setCurrentModeId, settings } from '../../lib/settings.svelte'
  import { getMode, modesFor, nameOf } from '../../modes/registry'
  import Choice from '../../practice/Choice.svelte'
  import ExerciseOptions from '../../practice/ExerciseOptions.svelte'
  import type { SourceSetupProps } from '../types'
  import { buildKanaPool } from './pool'

  let { onstart }: SourceSetupProps = $props()

  const modes = modesFor('kana').map((m) => ({ id: m.id, label: nameOf(m, 'kana') }))
  const mode = $derived(getMode(currentModeId(), 'kana'))
  const selection = $derived(new Set(settings.selection))
  const chosen = (id: string) => buildKanaPool(settings.selection.filter((k) => k.startsWith(`${id}:`))).length
  const pool = $derived(buildKanaPool(settings.selection))
  const script = $derived(SCRIPTS.find((s) => s.id === settings.kanaScript) ?? SCRIPTS[0])
</script>

<div class="lines">
  <Choice label="Exercise" bind:value={() => mode.id, setCurrentModeId} options={modes} />
  <ExerciseOptions />
</div>
<!-- What is picked of one stays picked while you look at the other. -->
<div class="chips" role="radiogroup" aria-label="Kana chart">
  {#each SCRIPTS as s (s.id)}
    {@const n = chosen(s.id)}
    <label class="chip"><input type="radio" name="script" value={s.id} bind:group={settings.kanaScript} />{s.name}{n ? `, ${n} picked` : ''}</label>
  {/each}
</div>
<div class="chart">
  {#key script.id}
    <ScriptColumn
      {script} {selection} plants
      ontoggle={(keys) => (settings.selection = toggleKeys(settings.selection, keys))}
      onpick={(keys) => (settings.selection = [...settings.selection.filter((k) => !k.startsWith(`${script.id}:`)), ...keys])}
    />
  {/key}
</div>
<StartBar size={pool.length ? `${pool.length} kana` : ''} what={nameOf(mode, 'kana')} disabled={!pool.length} onstart={() => onstart(pool)} />

<style>
  .chart { margin-top: 18px; }
</style>
