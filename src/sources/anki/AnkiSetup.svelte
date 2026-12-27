<script lang="ts">
  import type { VocabEntry } from '../../data/vocab/types'
  import { deckNames, findNotes, requestPermission, type AnkiNote } from '../../lib/anki'
  import { hasMeaning } from '../../lib/quiz/meaning'
  import type { QuizItem } from '../../lib/quiz/types'
  import { ankiUrl, server } from '../../lib/server.svelte'
  import { currentModeId, DEFAULTS, settings } from '../../lib/settings.svelte'
  import { getMode } from '../../modes/registry'
  import Choice from '../../practice/Choice.svelte'
  import ExerciseOptions from '../../practice/ExerciseOptions.svelte'
  import Fold from '../../practice/Fold.svelte'
  import type { SourceSetupProps } from '../types'
  import Round from '../Round.svelte'
  import { sharedSpellings, toQuizItem } from '../vocab/items'
  import { buildQuery, guessFields, noteToEntries, ROLES, SCOPES, type FieldMap } from './notes'
  import { readingLookup } from './words'

  let { onstart }: SourceSetupProps = $props()

  const a = settings.anki
  const mode = $derived(getMode(currentModeId(), 'anki'))
  let decks = $state<string[] | null>(null)
  let notes = $state<AnkiNote[] | null>(null)
  let error = $state('')
  let loading = $state(false)
  /** Kanji word → reading from the built-in dictionary, for notes without a reading field. */
  let lookup = $state<Map<string, string> | null>(null)
  let extra = $state(a.query)
  let urlDraft = $state(a.url)
  let url = a.url

  const query = $derived(buildQuery(a.deck, a.scope, a.query))

  readingLookup().then((m) => (lookup = m))

  async function connect() {
    error = ''
    try {
      url = await ankiUrl()
      await requestPermission(url)
      decks = (await deckNames(url)).sort()
    } catch (e) {
      decks = null
      error = String(e instanceof Error ? e.message : e)
    }
  }
  connect()

  // Refetch notes whenever the search changes; drop answers to searches that have since changed.
  let request = 0
  $effect(() => {
    if (!decks) return
    const id = ++request
    const q = query
    loading = true
    findNotes(url, q).then(
      (n) => {
        if (id !== request) return
        notes = n
        error = ''
        loading = false
      },
      (e) => {
        if (id !== request) return
        notes = null
        error = String(e instanceof Error ? e.message : e)
        loading = false
      },
    )
  })

  /** Note types in the current search, with how many notes each. */
  const models = $derived.by(() => {
    const m = new Map<string, { count: number; fields: string[] }>()
    for (const n of notes ?? []) {
      const entry = m.get(n.modelName) ?? {
        count: 0,
        fields: Object.entries(n.fields).sort((x, y) => x[1].order - y[1].order).map(([k]) => k),
      }
      entry.count++
      m.set(n.modelName, entry)
    }
    return [...m].map(([name, v]) => ({ name, ...v }))
  })

  const fieldMap = (model: string, fields: string[]): FieldMap => a.fields[model] ?? guessFields(fields)

  function setRole(model: string, fields: string[], role: keyof FieldMap, value: string) {
    a.fields[model] = { ...fieldMap(model, fields), [role]: value || undefined }
  }

  const built = $derived.by(() => {
    const all: VocabEntry[] = []
    let skipped = 0
    const maps = new Map(models.map((m) => [m.name, fieldMap(m.name, m.fields)]))
    // Decks often reuse an example sentence (or a word) across notes; keep the first.
    // Words also differ by meaning: 聞く "to ask" and 聞く "to hear" are two.
    const seen = new Set<string>()
    ;(notes ?? []).forEach((n, i) => {
      const r = noteToEntries(n, maps.get(n.modelName)!, i, (t) => lookup?.get(t))
      for (const e of r.entries) {
        const key = `${e.kind}|${e.text}|${e.reading}|${e.kind === 'word' ? e.meaning : ''}`
        if (seen.has(key)) continue
        seen.add(key)
        all.push(e)
      }
      skipped += r.skipped
    })
    return { all, skipped }
  })
  const chosen = $derived(built.all.filter((e) => (e.kind === 'sentence' ? a.kinds.sentence && !mode.noSentences : a.kinds.word)))
  /** Without English there is nothing to ask for. */
  const matching = $derived(mode.skill === 'meaning' || mode.skill === 'production' ? chosen.filter((e) => hasMeaning(e.meaning)) : chosen)
  const smart = $derived(settings.trackProgress && a.order === 'smart')
  const COUNTS = [10, 20, 50, 100, 0].map((n) => ({ id: n, label: n ? String(n) : 'All' }))
  const sentencesOut = $derived(mode.noSentences ? `Not for “${mode.name}”` : undefined)
  const { deck, scope, query: search, order, showFurigana } = DEFAULTS.anki
  const usual = { deck, scope, query: search, order, showFurigana }
  const changed = $derived((Object.keys(usual) as (keyof typeof usual)[]).some((k) => a[k] !== usual[k]))
  function reset() {
    Object.assign(a, usual)
    extra = usual.query
  }
  const summary = $derived(
    [a.deck.replaceAll('::', ' › '), SCOPES.find((s) => s.id === a.scope)?.label, a.query, settings.trackProgress && a.order === 'random' && 'random order'].filter(Boolean).join(', '),
  )

  function start(picked: VocabEntry[]) {
    const shared = sharedSpellings(built.all)
    onstart(picked.map((e) => toQuizItem(e, { showFurigana: a.showFurigana, shared })).filter((i): i is QuizItem => !!i))
  }
</script>

<div class="lines">
  <div class="line" role="group" aria-label="Content">
    <span class="name">Content</span>
    <div class="chips">
      <label class="chip" class:on={a.kinds.word}><input type="checkbox" bind:checked={a.kinds.word} />Words</label>
      <label class="chip" class:on={a.kinds.sentence && !sentencesOut} class:disabled={!!sentencesOut} title={sentencesOut}>
        <input type="checkbox" bind:checked={a.kinds.sentence} disabled={!!sentencesOut} />Example sentences
      </label>
    </div>
  </div>
  <Choice label="How many" bind:value={a.count} options={COUNTS} />
  <ExerciseOptions />
  <Fold label="Filters" {summary}>
    <div class="options">
      <label>
        <span class="label">Deck</span>
        <select bind:value={a.deck}>
          <option value="">All decks</option>
          {#each [...new Set([...(decks ?? []), ...(a.deck ? [a.deck] : [])])] as d (d)}<option value={d}>{d.replaceAll('::', ' › ')}</option>{/each}
        </select>
      </label>
      <label>
        <span class="label">Cards</span>
        <select bind:value={a.scope}>
          {#each SCOPES as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
        </select>
      </label>
      <label title={settings.trackProgress ? 'Smart: words due for review here first, then new ones' : 'Progress tracking is off, so cards are drawn at random'}>
        <span class="label">Order</span>
        <select bind:value={a.order} disabled={!settings.trackProgress}>
          <option value="smart">Smart</option>
          <option value="random">Random</option>
        </select>
      </label>
      <label title="Any Anki search, added to the deck and cards filters">
        <span class="label">Extra search</span>
        <input class="text-input search" placeholder="e.g. tag:verb" bind:value={extra}
          onchange={() => (a.query = extra)} onkeydown={(e) => e.key === 'Enter' && (a.query = extra)} />
      </label>
    </div>
    <div class="chips">
      <label class="chip" class:on={a.showFurigana}><input type="checkbox" bind:checked={a.showFurigana} />Show furigana</label>
    </div>
    {#if models.length}
      <details class="models">
        <summary>Card fields</summary>
        <p class="muted">Guessed from the names of the fields.</p>
        {#each models as m (m.name)}
          {@const map = fieldMap(m.name, m.fields)}
          <div class="model">
            <strong>{m.name}</strong> <span class="muted">{m.count} notes</span>
            <div class="roles">
              {#each ROLES as r (r.id)}
                <label title={r.hint}>
                  <span class="label">{r.label}</span>
                  <select value={map[r.id] ?? ''} onchange={(e) => setRole(m.name, m.fields, r.id, e.currentTarget.value)}>
                    <option value="">—</option>
                    {#each m.fields as f (f)}<option value={f}>{f}</option>{/each}
                  </select>
                </label>
              {/each}
            </div>
          </div>
        {/each}
      </details>
    {/if}
    {#if notes}<p class="muted small">{notes.length.toLocaleString()} notes: <code>{query}</code></p>{/if}
    {#if built.skipped}<p class="muted small">{built.skipped} skipped: no reading found (add a Reading or furigana field) or characters that can't be typed as romaji.</p>{/if}
    {#if matching.length < chosen.length}<p class="muted small">{chosen.length - matching.length} left out: no English meaning. If there is one, pick its field under Card fields.</p>{/if}
    <p class="resets"><button class="link" disabled={!changed} onclick={reset}>Reset filters</button></p>
  </Fold>
</div>

{#if error}
  <div class="error-box" role="alert">
    <p>{error}</p>
    {#if server.online}
      <button class="btn small" onclick={connect}>Retry</button>
    {:else}
      <p class="muted">
        Anki must be open with the AnkiConnect add-on. If it is, add this page's address
        (<code>{location.origin}</code>) to <code>webCorsOriginList</code> in AnkiConnect's config, then retry.
      </p>
      <div class="row">
        <label class="url">AnkiConnect address <input class="text-input" bind:value={urlDraft} onchange={() => (a.url = urlDraft.trim())} /></label>
        <button class="btn small" onclick={connect}>Retry</button>
      </div>
    {/if}
  </div>
{/if}

{#if !error}
  {#if !decks}<p class="muted" role="status">Connecting to Anki…</p>
  {:else if loading && !notes}<p class="muted" role="status">Searching Anki…</p>
  {:else if notes && !matching.length}<p class="muted">Nothing matches. Change the content or the filters.</p>{/if}
{/if}
{#if !settings.trackProgress}<p class="muted">Progress tracking is off, so words are drawn at random.</p>{/if}

<Round {matching} {smart} count={a.count} skill={mode.skill} what={mode.name} onstart={start} />

<style>
  .error-box p:first-child { font-weight: 700; color: var(--bad); }
  .row { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; }
  .url { display: flex; flex-direction: column; gap: 4px; font-size: 0.88rem; color: var(--muted); }
  code { font-size: 0.9em; overflow-wrap: anywhere; }
  .search { width: 13em; }
  .resets { margin: 10px 0 4px; }
  .models { margin-top: 8px; }
  .models summary { cursor: pointer; color: var(--accent); font-weight: 700; padding: 8px 0; }
  .models p { margin: 0; }
  .model { margin-top: 12px; }
  .roles { display: flex; flex-wrap: wrap; gap: 10px 14px; margin-top: 6px; }
  .roles label { display: flex; flex-direction: column; gap: 5px; }
  .roles select { max-width: 13em; }
  .small:not(.btn) { font-size: 0.88rem; }
</style>
