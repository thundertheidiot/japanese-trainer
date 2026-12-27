<script lang="ts">
  import type { Snippet } from 'svelte'

  /** The answer can only be opened after a pause, for a guess first. `onreveal`: it was. */
  let { answer, onreveal, children }: { answer: string; onreveal?: () => void; children: Snippet } = $props()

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

<button class="link" aria-expanded={revealed} aria-disabled={!ready} onclick={toggle}>
  {revealed ? 'Hide' : 'Show'} {answer}
</button>
<div role="status">{#if revealed}{@render children()}{/if}</div>

<style>
  button { padding: 6px 0; margin: 0; }
  button[aria-disabled='true'] { color: var(--muted); cursor: default; text-decoration: none; }
</style>
