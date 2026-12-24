<script lang="ts">
  import { MAX_PAIRS } from '../../server/pairs'
  import { loadVocab } from '../sources/vocab/load'
  import { whyNot } from './duel'
  import { pairKey } from './pairs'
  import { searchIndex, searchWords, type SearchIndex } from './search'
  import { isKana, type Word } from './words'

  /** Two words to look up and put on the map. */
  let { studied, added, onadd, onclose }: {
    studied: Word[]
    /** Keys of the pairs added before. */
    added: Set<string>
    onadd: (a: Word, b: Word, play: boolean) => void
    onclose: () => void
  } = $props()

  let index = $state.raw<SearchIndex | null>(null)
  let error = $state('')
  let queries = $state(['', ''])
  /** Ids tapped in the results; until then the best fit counts. */
  let picked = $state(['', ''])

  async function load() {
    error = ''
    try {
      index = searchIndex(studied, await loadVocab())
    } catch (e) {
      error = `The dictionary didn't load. ${e instanceof Error ? e.message : e}`
    }
  }
  void load()

  const first = $derived(searchWords(index ?? [], queries[0]))
  const second = $derived(searchWords(index ?? [], queries[1]))
  const found = $derived([first, second])
  const chosen = $derived(found.map((words, i) => words.find((w) => w.id === picked[i]) ?? words[0]))
  const problem = $derived.by(() => {
    const [a, b] = chosen
    if (!a || !b) return ''
    if (added.has(pairKey(a, b))) return 'You already added this pair.'
    if (added.size >= MAX_PAIRS) return `${MAX_PAIRS} pairs is the most there can be. Remove one first.`
    return whyNot(a, b)
  })
  const ready = $derived(!!chosen[0] && !!chosen[1] && !problem)

  function add(play: boolean) {
    if (ready) onadd(chosen[0], chosen[1], play)
  }

  const focus = (el: HTMLElement) => el.focus()
</script>

<form class="panel" aria-label="Add a pair" onsubmit={(e) => { e.preventDefault(); add(true) }}>
  <p class="muted">Look up two words or two kana: in Japanese, in romaji or by meaning.</p>
  {#if error}<p class="bad" role="alert">{error} <button type="button" class="link" onclick={load}>Retry</button></p>{/if}
  <div class="sides">
    {#each ['First', 'Second'] as name, i (name)}
      <div class="side">
        <label class="label" for="pair-{i}">{name}</label>
        {#if i === 0}
          <input id="pair-{i}" class="text-input jp" bind:value={queries[i]} placeholder="持つ" autocomplete="off" autocapitalize="off" spellcheck="false" use:focus />
        {:else}
          <input id="pair-{i}" class="text-input jp" bind:value={queries[i]} placeholder="待つ" autocomplete="off" autocapitalize="off" spellcheck="false" />
        {/if}
        {#if queries[i].trim()}
          {#if !index}
            {#if !error}<p class="muted" role="status">Loading the dictionary…</p>{/if}
          {:else if !found[i].length}
            <p class="muted" role="status">Not on your cards or in the dictionary. Verbs and adjectives are listed in their plain form.</p>
          {:else}
            <div role="radiogroup" aria-label="{name}: which one">
              {#each found[i] as w (w.id)}
                <label class="word" class:on={w === chosen[i]}>
                  <input type="radio" name="pair-word-{i}" checked={w === chosen[i]} onchange={() => (picked[i] = w.id)} />
                  <span><span class="jp" lang="ja">{w.prompt}</span>{#if w.reading}{' '}<span class="jp muted" lang="ja">{w.reading}</span>{/if} {isKana(w) ? w.answers[0] : w.meaning}</span>
                </label>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
    {/each}
  </div>
  <p class="bad" role="status">{problem}</p>
  <div class="actions">
    <button type="button" class="link" onclick={onclose}>Cancel</button>
    <button type="button" class="btn small ghost" disabled={!ready} onclick={() => add(false)}>Just add</button>
    <button class="btn small" disabled={!ready}>Add and play</button>
  </div>
</form>

<style>
  .panel { background: var(--card); border-radius: 20px; padding: 16px; margin-bottom: 14px; }
  p { margin: 0 0 8px; }
  .bad { color: var(--bad); font-weight: 600; }
  .bad:empty { display: none; }
  .sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 14px; margin-bottom: 12px; }
  .side { min-width: 0; }
  .text-input { display: block; width: 100%; margin: 4px 0 8px; font-size: 1.1rem; }
  .side p { font-size: 0.9rem; }
  .word { display: flex; align-items: baseline; gap: 8px; padding: 8px 10px; border-radius: 12px; cursor: pointer; overflow-wrap: anywhere; }
  .word:hover { background: var(--chip); }
  .word.on { background: var(--chip); }
  .word > span { min-width: 0; }
  .word .jp:not(.muted) { font-size: 1.15rem; font-weight: 700; }
  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 10px; }
</style>
