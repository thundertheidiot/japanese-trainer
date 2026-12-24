<script lang="ts">
  import { kanaToRomaji } from '../lib/japanese/romaji'
  import { nameSlip, slipsIn } from '../lib/quiz/slip'
  import type { QuizItem } from '../lib/quiz/types'
  import { canSpeak, speakItem } from '../lib/speech.svelte'
  import { wordsMeant } from '../mixups/pairs'
  import { known, knowWords } from '../mixups/studied.svelte'

  /** What kind of mistake it was: nearly right, or another word you study. Nothing when it's neither. */
  let { item, typed, english = false }: {
    item: QuizItem; typed: string
    /** The answer was to be in English. */
    english?: boolean
  } = $props()

  void knowWords()

  const slip = $derived(english ? '' : nameSlip(slipsIn(item, kanaToRomaji(typed))))
  /** The dictionary and a card may both have this word. */
  const others = $derived(known.words.filter((w) => w.prompt !== item.prompt || (w.reading ?? w.prompt) !== (item.reading ?? item.prompt)))
  const meant = $derived(slip || !typed.trim() ? [] : wordsMeant(item, others, typed.trim(), { english }))

  /** On a low screen it would lie below the edge, or behind the ground. */
  const inSight = (el: HTMLElement) => el.scrollIntoView({ block: 'nearest' })
</script>

{#if slip}
  <p class="note" {@attach inSight}>
    {slip}: <span class="jp" lang="ja">{item.reading ?? item.prompt}</span>
    {#if canSpeak()}<button type="button" class="link" onmousedown={(e) => e.preventDefault()} onclick={() => speakItem(item, true)}>Listen</button>{/if}
  </p>
{:else if meant.length}
  <p class="note" {@attach inSight}>
    “{typed.trim()}” is {#each meant as w, i (w.id)}{i ? ' or ' : ''}<span class="jp" lang="ja">{w.prompt}{w.reading ? ` (${w.reading})` : ''}</span>{#if !english && w.meaning}, {w.meaning}{/if}{/each}
  </p>
{/if}

<style>
  .note { scroll-margin-bottom: 130px; margin: 8px 0 0; color: var(--fg); overflow-wrap: anywhere; }
  .jp { font-weight: 700; }
  .link { min-height: 44px; padding-inline: 6px; }
</style>
