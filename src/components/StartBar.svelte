<script lang="ts">
  import type { Snippet } from 'svelte'
  import { server } from '../lib/server.svelte'
  import { currentModeId, settings } from '../lib/settings.svelte'
  import { canSpeak, speech } from '../lib/speech.svelte'
  import { getMode, resolveOptions } from '../modes/registry'

  /** Sticky footer with shared + mode options and the Start button. `children` adds source options. */
  let {
    count,
    unit = 'items',
    onstart,
    children,
  }: { count: number; unit?: string; onstart: () => void; children?: Snippet } = $props()

  const mode = $derived(getMode(currentModeId(), settings.sourceId))
  const modeOpts = $derived(resolveOptions(mode, settings.modeOptions[mode.id]))

  function setModeOption(key: string, value: boolean) {
    settings.modeOptions[mode.id] = { ...settings.modeOptions[mode.id], [key]: value }
  }
</script>

<div class="bar">
  <div class="opts">
    {@render children?.()}
    <label><input type="checkbox" bind:checked={settings.showScriptLabel} /> Show script label</label>
    <label title="Save results to your word history, which schedules reviews. Off: rounds don't change anything.">
      <input type="checkbox" bind:checked={settings.trackProgress} /> Track progress
    </label>
    {#if canSpeak()}
      <label title={server.voice || speech.hasJapaneseVoice ? 'Read words aloud after answering' : 'No Japanese voice found; install one in your OS/browser'}>
        <input type="checkbox" bind:checked={settings.speak} /> Speak words{#if !server.voice && !speech.hasJapaneseVoice}<span class="warn">(no Japanese voice)</span>{/if}
      </label>
    {/if}
    {#each mode.options as opt (opt.key)}
      <label>
        <input type="checkbox" checked={modeOpts[opt.key]}
          onchange={(e) => setModeOption(opt.key, e.currentTarget.checked)} />
        {opt.label}
      </label>
    {/each}
  </div>
  <div class="go">
    <span class="count">{count} {unit}</span>
    <button class="btn" disabled={count === 0} onclick={onstart}>Start</button>
  </div>
</div>

<style>
  .bar {
    position: sticky; bottom: 12px;
    display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: center; justify-content: space-between;
    margin-top: 16px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.08);
  }
  .opts { display: flex; flex-wrap: wrap; gap: 8px 18px; }
  .opts :global(label) { display: flex; gap: 6px; align-items: center; cursor: pointer; }
  .go { display: flex; gap: 14px; align-items: center; }
  .count { color: var(--muted); }
  .warn { color: var(--warn); font-size: 0.85em; margin-left: 4px; }
</style>
