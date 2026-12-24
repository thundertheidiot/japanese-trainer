<script lang="ts">
  import type { StoryPiece } from '../../server/types'
  let { segments, show = true }: { segments: StoryPiece['segments']; show?: boolean } = $props()
</script>

{#each segments as s, i (i)}{#if s.ruby && show}<ruby>{s.text}<rt>{s.ruby}</rt></ruby>{:else}{s.text}{/if}{/each}

<style>
  rt { font-size: max(0.4em, 11px); font-weight: 400; color: var(--muted); }
</style>
