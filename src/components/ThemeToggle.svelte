<script lang="ts">
  import { settings, type ThemeChoice } from '../lib/settings.svelte'

  /** Cycles auto → light → dark. "Auto" follows the OS setting via CSS, so no attribute is set. */
  const NEXT: Record<ThemeChoice, ThemeChoice> = { system: 'light', light: 'dark', dark: 'system' }
  const LABEL: Record<ThemeChoice, string> = { system: 'Auto', light: 'Light', dark: 'Dark' }
  const ICON: Record<ThemeChoice, string> = { system: '◐', light: '☀', dark: '☾' }

  $effect(() => {
    const root = document.documentElement
    if (settings.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = settings.theme
  })
</script>

<button
  class="theme"
  onclick={() => (settings.theme = NEXT[settings.theme])}
  title="Theme: {LABEL[settings.theme]} (click for {LABEL[NEXT[settings.theme]]})"
  aria-label="Theme: {LABEL[settings.theme]}. Click to switch to {LABEL[NEXT[settings.theme]]}."
>
  <span class="icon" aria-hidden="true">{ICON[settings.theme]}</span>{LABEL[settings.theme]}
</button>

<style>
  .theme {
    display: inline-flex; align-items: center; gap: 6px;
    font: inherit; font-size: 0.9rem; font-weight: 600; color: var(--muted);
    background: var(--chip); border: 0; border-radius: 10px; padding: 10px 12px; cursor: pointer;
  }
  .theme:hover { color: var(--fg); }
  .icon { font-size: 1rem; line-height: 1; width: 1em; text-align: center; }
</style>
