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
  const chosen = (id: string) => buildKanaPool(settings.selection.filter((k) => k.startsWith(`${id}:`))).length
  const pool = $derived(buildKanaPool(settings.selection))
</script>

<ModePicker />
<p class="sub">Tap the rows to practice. You can mix hiragana and katakana.</p>
<nav class="jump" aria-label="Go to">
  {#each SCRIPTS as s (s.id)}
    <button class="btn small ghost" data-script={s.id} onclick={() => document.getElementById(`script-${s.id}`)?.scrollIntoView()}>{s.name} <span class="muted">{chosen(s.id)} picked</span></button>
  {/each}
</nav>
<div class="cols">
  {#each SCRIPTS as script (script.id)}
    <ScriptColumn
      {script} {selection} plants
      ontoggle={(keys) => (settings.selection = toggleKeys(settings.selection, keys))}
      onpick={(keys) => (settings.selection = [...settings.selection.filter((k) => !k.startsWith(`${script.id}:`)), ...keys])}
    />
  {/each}
</div>
<StartBar count={pool.length} unit="kana" onstart={() => onstart(pool)} />

<style>
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 0 36px; }
  .jump { display: none; gap: 8px; margin-bottom: 16px; }
  .jump .btn { flex: 1; min-height: 44px; color: var(--script-color); }
  .jump .muted { font-weight: 500; }
  /* Next to each other there is nowhere to jump to. */
  @media (max-width: 760px) { .jump { display: flex; } }
  @media (max-width: 760px) { .cols { grid-template-columns: minmax(0, 1fr); } }
</style>
