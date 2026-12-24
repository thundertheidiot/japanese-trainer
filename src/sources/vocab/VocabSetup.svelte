<script lang="ts">
  import { skillId, SKILLS } from '../../../server/schedule'
  import ModePicker from '../../components/ModePicker.svelte'
  import ScriptColumn from '../../components/ScriptColumn.svelte'
  import StartBar from '../../components/StartBar.svelte'
  import { SCRIPTS } from '../../data/kana'
  import { VOCAB_KINDS, type VocabEntry } from '../../data/vocab/types'
  import { history, resetHistory, statusOf, type ItemStatus } from '../../lib/history.svelte'
  import { toggleKeys } from '../../lib/quiz/selection'
  import { shuffle } from '../../lib/quiz/shuffle'
  import type { QuizItem } from '../../lib/quiz/types'
  import { syncHistory } from '../../lib/server.svelte'
  import { currentModeId, settings } from '../../lib/settings.svelte'
  import { getMode } from '../../modes/registry'
  import type { SourceSetupProps } from '../types'
  import { filterVocab, pickSmart } from './filter'
  import { sharedSpellings, toQuizItem } from './items'
  import { loadSentences, loadVocab } from './load'

  let { onstart }: SourceSetupProps = $props()

  const v = settings.vocab
  const mode = $derived(getMode(currentModeId(), 'vocab'))
  let words = $state<VocabEntry[] | null>(null)
  let sentences = $state<VocabEntry[] | null>(null)
  let loadError = $state('')
  loadVocab().then((e) => (words = e), (err) => (loadError = String(err)))
  // Sentences are a big download of their own; only fetch them once they're switched on.
  $effect(() => {
    if (v.kinds.sentence && !sentences) loadSentences().then((s) => (sentences = s), (err) => (loadError = String(err)))
  })
  const entries = $derived(words && (!v.kinds.sentence || sentences) ? [...words, ...(sentences ?? [])] : null)

  const selection = $derived(new Set(v.selection))
  const matching = $derived(entries ? filterVocab(entries, v).filter((e) => e.kind !== 'sentence' || !mode.noSentences) : [])
  const roundSize = $derived(v.count ? Math.min(v.count, matching.length) : matching.length)
  /** In smart order, preview what the next round will actually contain. */
  /** Smart order needs the history; untracked rounds just draw at random from the filters. */
  const smart = $derived(settings.trackProgress && v.order === 'smart')
  const preview = $derived(smart ? pickSmart(matching, Math.min(18, roundSize), Date.now(), mode.skill) : shuffle(matching).slice(0, 18))
  const counts = $derived.by(() => {
    const now = Date.now()
    const c: Record<ItemStatus, number> = { due: 0, new: 0, learning: 0, known: 0 }
    for (const e of matching) c[statusOf(skillId(e.id, mode.skill), now)]++
    return c
  })

  const TOP_N = [500, 1000, 2500, 5000, 10000, 20000, 0]
  const LENGTHS = [0, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]
  const COUNTS = [10, 20, 50, 100, 0]
  const JLPT = [
    { value: 0, label: 'Any' },
    { value: 5, label: 'N5' },
    { value: 4, label: 'N5–N4' },
    { value: 3, label: 'N5–N3' },
    { value: 2, label: 'N5–N2' },
    { value: 1, label: 'N5–N1' },
  ]

  /** History ids of these words, for every skill. */
  const historyIds = (list: VocabEntry[]) => list.flatMap((e) => SKILLS.map((s) => skillId(e.id, s)))
  const hasProgress = $derived(historyIds(matching).some((id) => id in history))

  let resetting = $state(false)

  async function resetProgress() {
    if (!entries || resetting) return
    // What was confirmed, whatever the filters say by the time the server has answered.
    const ids = matching.map((e) => e.id)
    const scope = matching.length < entries.length ? `the ${matching.length.toLocaleString()} matching words` : 'all words'
    if (!confirm(`Forget your progress on ${scope}, in every skill? This can't be undone.`)) return
    // Other devices may have added progress on more words.
    resetting = true
    await syncHistory()
    resetting = false
    resetHistory(ids)
    void syncHistory()
  }

  function start() {
    const picked = smart ? pickSmart(matching, roundSize, Date.now(), mode.skill) : shuffle(matching).slice(0, roundSize)
    const shared = sharedSpellings(words ?? [])
    const items = picked.map((e) => toQuizItem(e, { showFurigana: v.showFurigana, shared })).filter((i): i is QuizItem => !!i)
    onstart(items)
  }
</script>

<p class="sub">
  {#if v.kanaFilter}Words and phrases that use only the kana you've selected.{:else}Common words and phrases.{/if}
  {#if settings.trackProgress}Words you get wrong come back sooner; words you know come back less often.
  {:else}Progress tracking is off: rounds draw at random and don't change your history.{/if}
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
      <label class="chip" class:on={v.kanaFilter} title="Only words written with the kana rows selected below">
        <input type="checkbox" bind:checked={v.kanaFilter} />Only kana I can read
      </label>
      <label class="chip" class:on={v.allowSpecial} class:disabled={!v.kanaFilter} title="Small tsu (っ) and the long-vowel mark (ー)">
        <input type="checkbox" bind:checked={v.allowSpecial} disabled={!v.kanaFilter} />Allow っ and ー
      </label>
    </div>
  </div>
  <div class="field row">
    <label title="Words on the JLPT vocabulary lists, up to this level">
      <span class="label">JLPT</span>
      <select bind:value={v.jlpt}>
        {#each JLPT as j (j.value)}<option value={j.value}>{j.label}</option>{/each}
      </select>
    </label>
    <label title="Dictionary words ranked by frequency (newspapers, then example sentences). Phrases and sentences are not limited.">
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
    <label title={settings.trackProgress ? 'Smart: words due for review first, then new words, easiest first' : 'Progress tracking is off, so words are drawn at random'}>
      <span class="label">Order</span>
      <select bind:value={v.order} disabled={!settings.trackProgress}>
        <option value="smart">Smart</option>
        <option value="random">Random</option>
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

{#if v.kanaFilter}
  <h3>Kana you can read</h3>
  <div class="cols">
    {#each SCRIPTS as script (script.id)}
      <ScriptColumn {script} {selection} ontoggle={(keys) => (v.selection = toggleKeys(v.selection, keys))} />
    {/each}
  </div>
  <button class="link copy" onclick={() => (v.selection = [...settings.selection])}>Copy selection from the Kana tab</button>
{/if}

<h3>
  {#if loadError}Couldn't load the dictionary: {loadError}
  {:else if !entries}Loading dictionary…
  {:else}{matching.length.toLocaleString()} matching{/if}
</h3>
{#if mode.noSentences && v.kinds.sentence}<p class="muted">{mode.name} leaves sentences out.</p>{/if}
{#if entries && matching.length}
  <div class="stats">
    {#each Object.entries(counts) as [status, n] (status)}
      <span class="stat" data-status={status}><i></i>{n.toLocaleString()} {status}</span>
    {/each}
    {#if hasProgress}<button class="link" disabled={resetting} onclick={resetProgress}>Reset progress</button>{/if}
    {#if !settings.trackProgress}<span class="paused">tracking off</span>{/if}
  </div>
{/if}
{#if preview.length}
  <div class="preview">
    {#each preview as e (e.id)}
      <span class="jp word" data-status={statusOf(skillId(e.id, mode.skill))} title={`${e.reading} — ${e.meaning}`}>{e.text}</span>
    {/each}
  </div>
{:else if entries}
  <p class="muted">Nothing matches yet. {v.kanaFilter ? 'Select more kana rows or loosen' : 'Loosen'} the filters.</p>
{/if}

<StartBar count={roundSize} unit={roundSize === 1 ? 'word' : 'words'} onstart={start} />

<p class="credit">
  Dictionary data: <a href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project" target="_blank" rel="noreferrer">JMdict</a>
  © EDRDG, used under <a href="https://www.edrdg.org/edrdg/licence.html" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
  JLPT levels: Jonathan Waller's <a href="http://www.tanos.co.uk/jlpt/" target="_blank" rel="noreferrer">JLPT lists</a> (CC BY),
  via <a href="https://github.com/jamsinclair/open-anki-jlpt-decks" target="_blank" rel="noreferrer">open-anki-jlpt-decks</a>.
</p>

<style>
  .sub { color: var(--muted); margin: 0 0 16px; }
  .panel {
    display: flex; flex-wrap: wrap; gap: 14px 28px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 14px 16px;
  }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field.row { flex-flow: row wrap; gap: 16px; }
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
  select:disabled { opacity: 0.5; }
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
  [data-status='due'] { --status: var(--accent); }
  [data-status='new'] { --status: var(--hiragana); }
  [data-status='learning'] { --status: var(--warn); }
  [data-status='known'] { --status: var(--ok); }
  .stats { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; margin: -4px 0 10px; color: var(--muted); font-size: 0.9rem; }
  .stat { display: inline-flex; align-items: center; gap: 6px; }
  .paused { color: var(--warn); }
  .stat i { width: 8px; height: 8px; border-radius: 50%; background: var(--status); }
  .word { border-bottom: 3px solid var(--status, var(--line)); }
  .credit { color: var(--muted); font-size: 0.8rem; margin-top: 24px; text-align: center; }
  .credit a { color: inherit; }
</style>
