<script lang="ts">
  import { SCRIPTS } from '../data/kana'
  import { buildPool, toggleKeys } from '../lib/quiz/selection'
  import { settings } from '../lib/settings.svelte'
  import { MODES, getMode, resolveOptions } from '../modes/registry'
  import ScriptColumn from './ScriptColumn.svelte'

  let { onstart }: { onstart: () => void } = $props()

  const selection = $derived(new Set(settings.selection))
  const poolSize = $derived(buildPool(settings.selection).length)
  const mode = $derived(getMode(settings.modeId))
  const modeOpts = $derived(resolveOptions(mode, settings.modeOptions[mode.id]))

  function toggle(keys: string[]) {
    settings.selection = toggleKeys(settings.selection, keys)
  }

  function setModeOption(key: string, value: boolean) {
    settings.modeOptions[mode.id] = { ...settings.modeOptions[mode.id], [key]: value }
  }
</script>

<h1>Kana Quiz</h1>
<p class="sub">Pick a mode and the rows to drill. You can mix hiragana and katakana.</p>

<div class="modes" role="radiogroup" aria-label="Quiz mode">
  {#each MODES as m (m.id)}
    <button class="mode" class:on={m.id === mode.id} role="radio" aria-checked={m.id === mode.id}
      onclick={() => (settings.modeId = m.id)}>
      <strong>{m.name}</strong>
      <span>{m.description}</span>
    </button>
  {/each}
</div>

<div class="cols">
  {#each SCRIPTS as script (script.id)}
    <ScriptColumn {script} {selection} ontoggle={toggle} />
  {/each}
</div>

<div class="bar">
  <div class="opts">
    <label><input type="checkbox" bind:checked={settings.showScriptLabel} /> Show script label</label>
    {#each mode.options as opt (opt.key)}
      <label>
        <input type="checkbox" checked={modeOpts[opt.key]}
          onchange={(e) => setModeOption(opt.key, e.currentTarget.checked)} />
        {opt.label}
      </label>
    {/each}
  </div>
  <div class="go">
    <span class="count">{poolSize} kana</span>
    <button class="btn" disabled={poolSize === 0} onclick={onstart}>Start</button>
  </div>
</div>

<style>
  h1 { font-size: 1.6rem; margin: 0 0 4px; }
  .sub { color: var(--muted); margin: 0 0 20px; }
  .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .mode {
    text-align: left; cursor: pointer; background: var(--card); color: var(--fg);
    border: 2px solid var(--line); border-radius: 12px; padding: 12px 14px; font: inherit;
    display: flex; flex-direction: column; gap: 2px;
  }
  .mode span { color: var(--muted); font-size: 0.9rem; }
  .mode.on { border-color: var(--accent); }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 720px) { .cols { grid-template-columns: 1fr; } }
  .bar {
    position: sticky; bottom: 12px;
    display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; justify-content: space-between;
    margin-top: 16px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.08);
  }
  .opts { display: flex; flex-wrap: wrap; gap: 8px 18px; }
  .opts label { display: flex; gap: 6px; align-items: center; cursor: pointer; }
  .go { display: flex; gap: 14px; align-items: center; }
  .count { color: var(--muted); }
</style>
