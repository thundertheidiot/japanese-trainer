<script lang="ts">
  import type { GrammarPoint } from '../../server/grammar'
  import { parseFurigana } from '../lib/japanese/furigana'
  import Furigana from './Furigana.svelte'
  /** A grammar point's explanation and example. */
  let { point }: { point: GrammarPoint } = $props()
</script>

<p>{point.explain}</p>
<p class="jp example"><Furigana segments={parseFurigana(point.example.ja).segments} /></p>
<p class="en">{point.example.en}</p>

<style>
  p { margin: 0 0 8px; }
  .example { font-size: 1.25rem; line-height: 1.9; margin-bottom: 0; }
  .en { color: var(--muted); }
</style>
