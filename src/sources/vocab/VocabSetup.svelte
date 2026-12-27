<script lang="ts">
  import { skillId, SKILLS } from '../../../server/schedule'
  import ScriptColumn from '../../components/ScriptColumn.svelte'
  import { SCRIPTS } from '../../data/kana'
  import { VOCAB_KINDS, type VocabEntry } from '../../data/vocab/types'
  import { history, resetHistory } from '../../lib/history.svelte'
  import { toggleKeys } from '../../lib/quiz/selection'
  import type { QuizItem } from '../../lib/quiz/types'
  import { ankiUrl, syncHistory } from '../../lib/server.svelte'
  import { currentModeId, DEFAULTS, settings } from '../../lib/settings.svelte'
  import { getMode } from '../../modes/registry'
  import Choice from '../../practice/Choice.svelte'
  import ExerciseOptions from '../../practice/ExerciseOptions.svelte'
  import Fold from '../../practice/Fold.svelte'
  import type { SourceSetupProps } from '../types'
  import { findWords } from '../anki/words'
  import Round from '../Round.svelte'
  import { filterVocab } from './filter'
  import { sharedSpellings, toQuizItem } from './items'
  import { filterKnown, knownFrom, type Known } from './known'
  import { loadSentences, loadVocab } from './load'

  let { onstart }: SourceSetupProps = $props()

  const knownOnly = $derived(settings.vocabFrom === 'known')
  const v = $derived(knownOnly ? settings.knownKanji : settings.vocab)
  const mode = $derived(getMode(currentModeId(), 'vocab'))
  let words = $state<VocabEntry[] | null>(null)
  let sentences = $state<VocabEntry[] | null>(null)
  let loadError = $state('')
  loadVocab().then((e) => (words = e), (err) => (loadError = String(err)))
  // Sentences are a big download of their own; only fetch them once they're switched on.
  $effect(() => {
    if (v.kinds.sentence && !sentences) loadSentences().then((s) => (sentences = s), (err) => (loadError = String(err)))
  })

  /** Kanji and words on the studied cards; only looked up when they're needed. */
  let known = $state.raw<Known | null>(null)
  let ankiError = $state('')
  async function loadKnown() {
    ankiError = ''
    try {
      known = knownFrom(await findWords(await ankiUrl(), '-is:new'))
    } catch (e) {
      ankiError = String(e instanceof Error ? e.message : e)
    }
  }
  $effect(() => {
    if (knownOnly && !known) void loadKnown()
  })

  const all = $derived(words && (!v.kinds.sentence || sentences) ? [...words, ...(sentences ?? [])] : null)

  const entries = $derived(!knownOnly ? all : all && known ? filterKnown(all, known, settings.knownKanji.skipCards) : null)

  const selection = $derived(new Set(v.selection))
  const matching = $derived(entries ? filterVocab(entries, v).filter((e) => e.kind !== 'sentence' || !mode.noSentences) : [])
  /** Smart order needs the history; untracked rounds just draw at random from the filters. */
  const smart = $derived(settings.trackProgress && v.order === 'smart')

  const TOP_N = [500, 1000, 2500, 5000, 10000, 20000, 0]
  const LENGTHS = [0, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20]
  const COUNTS = [10, 20, 50, 100, 0].map((n) => ({ id: n, label: n ? String(n) : 'All' }))
  const JLPT = [
    { value: 0, label: 'Any' },
    { value: 5, label: 'N5' },
    { value: 4, label: 'N5–N4' },
    { value: 3, label: 'N5–N3' },
    { value: 2, label: 'N5–N2' },
    { value: 1, label: 'N5–N1' },
  ]

  /** Everything that keeps words out, so none are missing without a word about it. */
  const summary = $derived(
    [
      v.jlpt && JLPT.find((j) => j.value === v.jlpt)!.label,
      v.topN && `${v.topN.toLocaleString()} most common`,
      v.minLength && `${v.minLength} kana or more`,
      v.maxLength && `up to ${v.maxLength} kana`,
      !knownOnly && !v.includeKanji && 'no kanji words',
      knownOnly && settings.knownKanji.skipCards && 'not on my cards',
      v.kanaFilter && 'only kana I can read',
      settings.trackProgress && v.order === 'random' && 'random order',
    ].filter(Boolean).join(', '),
  )
  /** The filters behind the fold. What else is on the page isn't theirs to reset. */
  const usual = $derived.by(() => {
    const { kinds: _, count: __, ...rest } = knownOnly ? DEFAULTS.knownKanji : DEFAULTS.vocab
    return rest
  })
  const changed = $derived(Object.entries(usual).some(([k, value]) => String((v as unknown as Record<string, unknown>)[k]) !== String(value)))
  const sentencesOut = $derived(mode.noSentences ? `Not for “${mode.name}”` : undefined)

  /** History ids of these words, for every skill. */
  const historyIds = (list: VocabEntry[]) => list.flatMap((e) => SKILLS.map((s) => skillId(e.id, s)))
  const hasProgress = $derived(historyIds(matching).some((id) => id in history))

  let resetting = $state(false)

  async function resetProgress() {
    if (!entries || resetting) return
    // What was confirmed, whatever the filters say by the time the server has answered.
    const ids = matching.map((e) => e.id)
    const scope = knownOnly || matching.length < entries.length ? `the ${matching.length.toLocaleString()} matching words` : 'all words'
    if (!confirm(`Forget your progress on ${scope}, in every skill? This can't be undone.`)) return
    // Other devices may have added progress on more words.
    resetting = true
    await syncHistory()
    resetting = false
    resetHistory(ids)
    void syncHistory()
  }

  function start(picked: VocabEntry[]) {
    const shared = sharedSpellings(words ?? [])
    const items = picked.map((e) => toQuizItem(e, { showFurigana: !knownOnly && v.showFurigana, shared })).filter((i): i is QuizItem => !!i)
    onstart(items)
  }
</script>

<div class="lines">
  <div class="line" role="group" aria-label="Content">
    <span class="name">Content</span>
    <div class="chips">
      {#each VOCAB_KINDS as k (k.id)}
        {@const out = k.id === 'sentence' ? sentencesOut : undefined}
        <label class="chip" class:on={v.kinds[k.id] && !out} class:disabled={!!out} title={out ?? k.hint}>
          <input type="checkbox" bind:checked={v.kinds[k.id]} disabled={!!out} />{k.label}
        </label>
      {/each}
    </div>
  </div>
  <Choice label="How many" bind:value={v.count} options={COUNTS} />
  <ExerciseOptions />
  <Fold label="Filters" summary={summary ? summary[0].toUpperCase() + summary.slice(1) : 'None'}>
    <div class="options">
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
    </div>
    <div class="chips">
      {#if knownOnly}
        <label class="chip" class:on={settings.knownKanji.skipCards} title="Only words you have no studied card for">
          <input type="checkbox" bind:checked={settings.knownKanji.skipCards} />Skip words on my cards
        </label>
      {:else}
        <label class="chip" class:on={v.includeKanji}><input type="checkbox" bind:checked={v.includeKanji} />Include kanji words</label>
        <label class="chip" class:on={v.showFurigana && v.includeKanji} class:disabled={!v.includeKanji}>
          <input type="checkbox" bind:checked={v.showFurigana} disabled={!v.includeKanji} />Show furigana
        </label>
      {/if}
      <label class="chip" class:on={v.kanaFilter} title="Only words written with the kana rows selected below">
        <input type="checkbox" bind:checked={v.kanaFilter} />Only kana I can read
      </label>
      <label class="chip" class:on={v.allowSpecial && v.kanaFilter} class:disabled={!v.kanaFilter} title="Small tsu (っ) and the long-vowel mark (ー)">
        <input type="checkbox" bind:checked={v.allowSpecial} disabled={!v.kanaFilter} />Allow っ and ー
      </label>
    </div>
    {#if v.kanaFilter}
      <h2>Kana I can read</h2>
      <div class="cols">
        {#each SCRIPTS as script (script.id)}
          <ScriptColumn {script} {selection} ontoggle={(keys) => (v.selection = toggleKeys(v.selection, keys))} />
        {/each}
      </div>
      <button class="link copy" onclick={() => (v.selection = [...settings.selection])}>Copy the rows picked under Kana</button>
    {/if}
    <p class="resets">
      <button class="link" disabled={!changed} onclick={() => Object.assign(v, structuredClone(usual))}>Reset filters</button>
      {#if hasProgress}<button class="link" disabled={resetting} onclick={resetProgress}>Reset progress</button>{/if}
    </p>
  </Fold>
</div>

{#if loadError}<p class="error-box" role="alert">Couldn't load the dictionary: {loadError}</p>
{:else if knownOnly && ankiError}
  <div class="error-box" role="alert">
    <p>Couldn't look up your cards: {ankiError}</p>
    <button class="btn small" onclick={loadKnown}>Retry</button>
  </div>
{:else if !all}<p class="muted" role="status">Loading the dictionary…</p>
{:else if !entries}<p class="muted" role="status">Looking up your cards…</p>
{:else if !matching.length}<p class="muted">Nothing matches. Change the content or the filters.</p>{/if}
{#if !settings.trackProgress}<p class="muted">Progress tracking is off, so words are drawn at random.</p>{/if}

<Round {matching} {smart} count={v.count} skill={mode.skill} what={mode.name} onstart={start} />

<p class="credit">
  <a href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project" target="_blank" rel="noreferrer">JMdict</a>
  © EDRDG, <a href="https://www.edrdg.org/edrdg/licence.html" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
  JLPT levels: Jonathan Waller's <a href="http://www.tanos.co.uk/jlpt/" target="_blank" rel="noreferrer">JLPT lists</a> (CC BY),
  via <a href="https://github.com/jamsinclair/open-anki-jlpt-decks" target="_blank" rel="noreferrer">open-anki-jlpt-decks</a>.
</p>

<style>
  h2 { margin: 18px 0 10px; font-size: 1.05rem; }
  .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 0 28px; }
  .copy { margin-top: -12px; }
  .resets { display: flex; gap: 20px; margin: 10px 0 4px; }
  .credit { color: var(--muted); font-size: 0.8rem; margin: 14px 0 0; }
  .credit a { color: inherit; }
</style>
