<script lang="ts">
  import ModePicker from '../../components/ModePicker.svelte'
  import ScriptColumn from '../../components/ScriptColumn.svelte'
  import StartBar from '../../components/StartBar.svelte'
  import { SCRIPTS } from '../../data/kana'
  import { VOCAB_KINDS, type VocabEntry } from '../../data/vocab/types'
  import { toggleKeys } from '../../lib/quiz/selection'
  import { shuffle } from '../../lib/quiz/shuffle'
  import type { QuizItem } from '../../lib/quiz/types'
  import { settings } from '../../lib/settings.svelte'
  import type { SourceSetupProps } from '../types'
  import { filterVocab } from './filter'
  import { toQuizItem } from './items'
  import { loadVocab } from './load'

  let { onstart }: SourceSetupProps = $props()

  const v = settings.vocab
  let entries = $state<VocabEntry[] | null>(null)
  let loadError = $state('')
  loadVocab().then((e) => (entries = e), (err) => (loadError = String(err)))

  const selection = $derived(new Set(v.selection))
  const matching = $derived(entries ? filterVocab(entries, v) : [])
  const roundSize = $derived(v.count ? Math.min(v.count, matching.length) : matching.length)
  const preview = $derived(shuffle(matching).slice(0, 18))

  const TOP_N = [500, 1000, 2500, 5000, 10000, 0]
  const LENGTHS = [0, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]
  const COUNTS = [10, 20, 50, 100, 0]

  function start() {
    const picked = shuffle(matching).slice(0, roundSize)
    const items = picked.map((e) => toQuizItem(e, { showFurigana: v.showFurigana })).filter((i): i is QuizItem => !!i)
    onstart(items)
  }
</script>

<p class="sub">
  Read words and phrases using only the kana you've selected, then type the reading in rōmaji.
</p>
<ModePicker />

<div class="panel">
  <div class="field">
    <span class="label">Content</span>
    <div class="chips">
      {#each VOCAB_KINDS as k (k.id)}
        <label class="chip" class:on={v.kinds[k.id]} title={k.hint}>
          <input type="checkbox" bind:checked={v.kinds[k.id]} />{k.label}
        </label>
      {/each}
    </div>
  </div>
  <div class="field">
    <span class="label">Kanji</span>
    <div class="chips">
      <label class="chip" class:on={v.includeKanji}><input type="checkbox" bind:checked={v.includeKanji} />Include kanji words</label>
      <label class="chip" class:on={v.showFurigana} class:disabled={!v.includeKanji}>
        <input type="checkbox" bind:checked={v.showFurigana} disabled={!v.includeKanji} />Show furigana
      </label>
    </div>
  </div>
  <div class="field">
    <span class="label">Extras</span>
    <div class="chips">
      <label class="chip" class:on={v.allowSpecial} title="Small tsu (っ) and the long-vowel mark (ー)">
        <input type="checkbox" bind:checked={v.allowSpecial} />Allow っ and ー
      </label>
    </div>
  </div>
  <div class="field row">
    <label title="Dictionary words ranked by newspaper frequency">
      <span class="label">Most common</span>
      <select bind:value={v.topN}>
        {#each TOP_N as n (n)}<option value={n}>{n ? `${n.toLocaleString()} words` : 'All'}</option>{/each}
      </select>
    </label>
    <label title="Length in kana; combos like きゃ count as one">
      <span class="label">Min length</span>
      <select bind:value={v.minLength}>
        {#each LENGTHS as n (n)}<option value={n}>{n ? `${n} kana` : 'Any'}</option>{/each}
      </select>
    </label>
    <label title="Length in kana; combos like きゃ count as one">
      <span class="label">Max length</span>
      <select bind:value={v.maxLength}>
        {#each LENGTHS as n (n)}<option value={n}>{n ? `${n} kana` : 'Any'}</option>{/each}
      </select>
    </label>
    <label>
      <span class="label">Per round</span>
      <select bind:value={v.count}>
        {#each COUNTS as n (n)}<option value={n}>{n || 'All'}</option>{/each}
      </select>
    </label>
  </div>
</div>

<h3>Kana you can read</h3>
<div class="cols">
  {#each SCRIPTS as script (script.id)}
    <ScriptColumn {script} {selection} ontoggle={(keys) => (v.selection = toggleKeys(v.selection, keys))} />
  {/each}
</div>
<button class="link copy" onclick={() => (v.selection = [...settings.selection])}>Copy selection from the Kana tab</button>

<h3>
  {#if loadError}Couldn't load the dictionary: {loadError}
  {:else if !entries}Loading dictionary…
  {:else}{matching.length.toLocaleString()} matching{/if}
</h3>
{#if preview.length}
  <div class="preview">
    {#each preview as e (e.id)}
      <span class="jp word" title={`${e.reading} — ${e.meaning}`}>{e.text}</span>
    {/each}
  </div>
{:else if entries}
  <p class="muted">Nothing matches yet. Select more kana rows or loosen the filters.</p>
{/if}

<StartBar count={roundSize} unit={roundSize === 1 ? 'word' : 'words'} onstart={start} />

<p class="credit">
  Dictionary data: <a href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project" target="_blank" rel="noreferrer">JMdict</a>
  © EDRDG, used under <a href="https://www.edrdg.org/edrdg/licence.html" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
</p>

<style>
  .sub { color: var(--muted); margin: 0 0 16px; }
  .panel {
    display: flex; flex-wrap: wrap; gap: 14px 28px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 14px 16px;
  }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field.row { flex-direction: row; gap: 16px; }
  .field.row label { display: flex; flex-direction: column; gap: 6px; }
  .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none;
    padding: 5px 10px; border-radius: 99px; border: 1px solid var(--line); background: var(--chip);
  }
  .chip input { display: none; }
  .chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  .chip.disabled { opacity: 0.4; cursor: not-allowed; }
  select {
    font: inherit; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--chip); color: var(--fg);
  }
  h3 { margin: 22px 0 10px; font-size: 1rem; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 720px) { .cols { grid-template-columns: 1fr; } }
  .copy { margin-top: 6px; }
  .preview { display: flex; flex-wrap: wrap; gap: 6px; }
  .word { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 4px 10px; font-size: 1.1rem; }
  .muted { color: var(--muted); }
  .credit { color: var(--muted); font-size: 0.8rem; margin-top: 24px; text-align: center; }
  .credit a { color: inherit; }
</style>
