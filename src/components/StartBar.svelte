<script lang="ts">
  import type { Snippet } from 'svelte'
  import { server } from '../lib/server.svelte'
  import { currentModeId, settings } from '../lib/settings.svelte'
  import { canSpeak, speech } from '../lib/speech.svelte'
  import { getMode, resolveOptions } from '../modes/registry'

  /** Sticks to the bottom with shared + mode options and the Start button. `children` adds source options. */
  let {
    count,
    unit = 'items',
    onstart,
    children,
  }: { count: number; unit?: string; onstart: () => void; children?: Snippet } = $props()

  const mode = $derived(getMode(currentModeId(), settings.sourceId))
  const modeOpts = $derived(resolveOptions(mode, settings.modeOptions[mode.id]))

  /** Scrolling to something, such as what Tab moves to, stops clear of the bar. */
  let height = $state(0)
  $effect(() => {
    document.documentElement.style.scrollPaddingBottom = `${height + 12}px`
    return () => document.documentElement.style.removeProperty('scroll-padding-bottom')
  })

  function setModeOption(key: string, value: boolean) {
    settings.modeOptions[mode.id] = { ...settings.modeOptions[mode.id], [key]: value }
  }
</script>

<div class="bar bleed" bind:offsetHeight={height}>
  <span class="count"><strong>{count.toLocaleString()} {unit}</strong></span>
  <details>
    <summary>Options</summary>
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
  </details>
  <button class="btn" disabled={count === 0} onclick={onstart}>Start</button>
</div>

<style>
  .bar {
    position: sticky; bottom: 0; z-index: 2; margin-top: auto; background: var(--card); box-shadow: 0 -6px 24px rgb(0 0 0 / 0.13);
    display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; padding-block: 12px max(12px, env(safe-area-inset-bottom));
  }
  .count { margin-right: auto; }
  summary { min-height: 44px; padding: 0 6px; display: flex; align-items: center; color: var(--accent); font-weight: 700; cursor: pointer; }
  /* Opened, the options get a line of their own above the buttons. */
  details[open] { order: -1; flex-basis: 100%; }
  .opts { display: flex; flex-wrap: wrap; gap: 4px 22px; max-height: 40dvh; overflow-y: auto; }
  .opts :global(label) { display: flex; gap: 8px; align-items: center; min-height: 40px; cursor: pointer; }
  .opts :global(input) { width: 18px; height: 18px; }
  .warn { color: var(--muted); font-size: 0.88em; margin-left: 4px; }
</style>
