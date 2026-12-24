<script lang="ts">
  import type { StoryLine } from '../../server/types'
  import { canSpeak, speak } from '../lib/speech.svelte'

  /** What can be done with one line. */
  let { line, english = $bindable(), pieces = $bindable() }: { line: StoryLine; english: boolean; pieces: boolean } = $props()

  const say = (slow = false) => speak(line.pieces.flatMap((p) => p.segments), { force: true, speaker: line.speaker, slow })
</script>

<div>
  {#if canSpeak()}<button class="link" onclick={() => say()}>Listen</button><button class="link" onclick={() => say(true)}>Slower</button>{/if}
  <button class="link" aria-expanded={english} onclick={() => (english = !english)}>English</button>
  <button class="link" aria-expanded={pieces} onclick={() => (pieces = !pieces)}>Break it down</button>
</div>

<style>
  div { display: flex; flex-wrap: wrap; gap: 0 14px; }
  .link { padding: 6px 0; margin: 0; }
</style>
