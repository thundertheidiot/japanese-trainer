<script lang="ts">
  import type { StoryLine, StudyWord } from '../../server/types'
  import { settings } from '../lib/settings.svelte'
  import About from './About.svelte'
  import { canLookUp, lookUp } from '../jisho/jisho.svelte'
  import { dictionaryForm, type Chunk } from './explain'
  import { follow } from './follow'
  import Recall from './Recall.svelte'
  import Tools from './Tools.svelte'
  import Words from './Words.svelte'

  /** `reading`: it's being read aloud as part of the whole story. `onreveal`: the meaning of a word was shown. */
  let { line, index, words, reading = false, onreveal }: { line: StoryLine; index: number; words: StudyWord[]; reading?: boolean; onreveal?: (c: Chunk) => void } = $props()

  // Raw: a proxy would never equal the chunk it stands for, so a second tap wouldn't close it.
  let open = $state.raw<Chunk | null>(null)
  let english = $state(false)
  let pieces = $state(false)
</script>

<li class:reading data-line={index} {@attach follow(() => reading)}>
  {#if line.speaker}<span class="speaker jp">{line.speaker}</span>{/if}
  <p class="ja jp" class:furigana={settings.story.furigana}><Words {line} {open} onpick={(c) => (open = c)} /></p>
  {#if open}
    {#key open}
      <div class="about"><Recall answer="meaning" onreveal={() => open && onreveal?.(open)}><About {line} chunk={open} {words} /></Recall>{#if canLookUp()}<button class="link" onclick={() => open && lookUp(dictionaryForm(line, open))}>Jisho</button>{/if}</div>
    {/key}
  {/if}
  {#if english}<div class="about"><Recall answer="translation"><p>{line.en}</p></Recall></div>{/if}
  {#if pieces}<div class="about"><Recall answer="breakdown"><About {line} {words} /></Recall></div>{/if}
  <Tools {line} bind:english bind:pieces />
</li>

<style>
  li { padding: 12px 0 8px; border-bottom: 1px solid var(--line); }
  li:last-child { border-bottom: 0; }
  li.reading { box-shadow: -10px 0 0 -7px var(--accent); }
  p { margin: 0; }
  .speaker { font-size: 0.85rem; font-weight: 600; color: var(--muted); }
  .ja { font-size: 1.4rem; line-height: 1.7; }
  .ja.furigana { line-height: 2.1; }
  .about { background: var(--chip); border-radius: 10px; padding: 10px 12px; margin: 6px 0; font-size: 0.95rem; }
</style>
