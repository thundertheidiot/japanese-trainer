<script lang="ts">
  import { getMode, modesFor, nameOf } from '../modes/registry'
  import Choice from '../practice/Choice.svelte'
  import { currentModeId, setCurrentModeId, settings } from '../lib/settings.svelte'
  import AnkiSetup from './anki/AnkiSetup.svelte'
  import type { SourceSetupProps } from './types'
  import VocabSetup from './vocab/VocabSetup.svelte'

  /** Vocabulary: the exercise, and where its words come from. Each place has filters of its own. */
  let { onstart }: SourceSetupProps = $props()

  const FROM = [
    { id: 'anki', label: 'My Anki cards' },
    { id: 'all', label: 'Dictionary' },
    { id: 'known', label: 'Dictionary, only kanji I know' },
  ]
  const anki = $derived(settings.sourceId === 'anki')
  const from = $derived(anki ? 'anki' : settings.vocabFrom)
  const modes = $derived(modesFor(settings.sourceId).map((m) => ({ id: m.id, label: nameOf(m, settings.sourceId) })))
  const mode = $derived(getMode(currentModeId(), settings.sourceId))

  /** The exercise stays when the words change. */
  function draw(id: string) {
    const exercise = mode.id
    settings.sourceId = settings.practice = settings.wordsFrom = id === 'anki' ? 'anki' : 'vocab'
    if (id !== 'anki') settings.vocabFrom = id as 'all' | 'known'
    setCurrentModeId(exercise)
  }
</script>

<div class="lines first">
  <Choice label="Exercise" bind:value={() => mode.id, setCurrentModeId} options={modes} />
  <Choice label="Words from" bind:value={() => from, draw} options={FROM} />
</div>
{#if anki}<AnkiSetup {onstart} />{:else}<VocabSetup {onstart} />{/if}

<style>
  .first { margin-bottom: 0; }
</style>
