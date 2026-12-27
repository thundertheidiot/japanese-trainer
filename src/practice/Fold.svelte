<script lang="ts">
  import type { Snippet } from 'svelte'

  /** Settings that are rarely needed, behind a line that says what they come to. */
  let { label, summary, jp = false, open = $bindable(false), children }: { label: string; summary: string; jp?: boolean; open?: boolean; children: Snippet } = $props()
</script>

<details bind:open>
  <summary class="line"><span class="name">{label}</span><b class:jp>{summary}</b><span class="mark" aria-hidden="true"></span></summary>
  <div class="in">{@render children()}</div>
</details>

<style>
  summary { grid-template-columns: 9em minmax(0, 1fr) auto; padding: 6px 4px 6px 0; list-style: none; cursor: pointer; }
  summary::-webkit-details-marker { display: none; }
  b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  summary:hover b { color: var(--accent); }
  .mark { width: 8px; height: 8px; margin: -4px 3px 0 0; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(45deg); transition: transform 0.15s; }
  [open] .mark { margin-top: 4px; transform: rotate(-135deg); }
  .in { padding: 14px 0 4px; }
  @media (max-width: 819.98px) { summary { grid-template-columns: auto minmax(0, 1fr) auto; } summary b { text-align: right; } }
</style>
