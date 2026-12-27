<script lang="ts">
  import type { Snippet } from 'svelte'

  /** `onreveal`: the answer was asked for, not just the prompt opened. */
  let { prompt, answer, onreveal, children }: { prompt: string; answer: string; onreveal?: () => void; children: Snippet } = $props()

  const PAUSE_MS = 3000
  let ready = $state(false)
  let revealed = $state(false)

  function toggle() {
    if (!ready) return
    revealed = !revealed
    if (revealed) onreveal?.()
  }

  $effect(() => {
    const timer = setTimeout(() => (ready = true), PAUSE_MS)
    return () => clearTimeout(timer)
  })
</script>

{#if !revealed}<p class="muted">{prompt}</p>{/if}
<button class="link" aria-expanded={revealed} aria-disabled={!ready} onclick={toggle}>
  {revealed ? 'Hide' : 'Show'} {answer}{#if !ready}{' '}(wait a moment){/if}
</button>
<div role="status">{#if revealed}{@render children()}{/if}</div>

<style>
  p { margin: 0; }
  button { padding: 6px 0; margin: 0; }
  button[aria-disabled='true'] { color: var(--muted); cursor: default; text-decoration: none; }
</style>
