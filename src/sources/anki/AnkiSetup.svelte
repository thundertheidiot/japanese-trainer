<script lang="ts">
  import { skillId } from '../../../server/schedule'
  import ModePicker from '../../components/ModePicker.svelte'
  import StartBar from '../../components/StartBar.svelte'
  import type { VocabEntry } from '../../data/vocab/types'
  import { deckNames, findNotes, requestPermission, type AnkiNote } from '../../lib/anki'
  import { statusOf, type ItemStatus } from '../../lib/history.svelte'
  import { hasMeaning } from '../../lib/quiz/meaning'
  import { shuffle } from '../../lib/quiz/shuffle'
  import type { QuizItem } from '../../lib/quiz/types'
  import { ankiUrl, server } from '../../lib/server.svelte'
  import { currentModeId, settings } from '../../lib/settings.svelte'
  import { getMode } from '../../modes/registry'
  import type { SourceSetupProps } from '../types'
  import { pickSmart } from '../vocab/filter'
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
  const matching = $derived(mode.skill === 'meaning' ? chosen.filter((e) => hasMeaning(e.meaning)) : chosen)
  const roundSize = $derived(a.count ? Math.min(a.count, matching.length) : matching.length)
  const smart = $derived(settings.trackProgress && a.order === 'smart')
  const preview = $derived(smart ? pickSmart(matching, Math.min(18, roundSize), Date.now(), mode.skill) : matching.slice(0, 18))
  const counts = $derived.by(() => {
    const now = Date.now()
    const c: Record<ItemStatus, number> = { due: 0, new: 0, learning: 0, known: 0 }
    for (const e of matching) c[statusOf(skillId(e.id, mode.skill), now)]++
    return c
  })

  const COUNTS = [10, 20, 50, 100, 0]

  function start() {
    const picked = smart ? pickSmart(matching, roundSize, Date.now(), mode.skill) : shuffle(matching).slice(0, roundSize)
    const shared = sharedSpellings(built.all)
    onstart(picked.map((e) => toQuizItem(e, { showFurigana: a.showFurigana, shared })).filter((i): i is QuizItem => !!i))
  }
</script>

<p class="sub">
  Practise the words (and example sentences) from your own Anki cards, read live through AnkiConnect.
  Nothing in Anki is changed.
</p>
<ModePicker />

{#if error}
  <div class="error">
    <p>{error}</p>
    {#if server.online}
      <button class="btn small" onclick={connect}>Retry</button>
    {:else}
      <p class="muted">
        Anki must be open with the AnkiConnect add-on. If it is, add this page's address
        (<code>{location.origin}</code>) to <code>webCorsOriginList</code> in AnkiConnect's config, then retry.
      </p>
      <div class="row">
        <label class="url">AnkiConnect address <input bind:value={urlDraft} onchange={() => (a.url = urlDraft.trim())} /></label>
        <button class="btn small" onclick={connect}>Retry</button>
      </div>
    {/if}
  </div>
{/if}

{#if decks}
  <div class="panel">
    <div class="field row">
      <label>
        <span class="label">Deck</span>
        <select bind:value={a.deck}>
          <option value="">All decks</option>
          {#each decks as d (d)}<option value={d}>{d.replaceAll('::', ' › ')}</option>{/each}
        </select>
      </label>
      <label>
        <span class="label">Cards</span>
        <select bind:value={a.scope}>
          {#each SCOPES as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
        </select>
      </label>
      <label title="Any Anki search, added to the deck and cards filters">
        <span class="label">Extra search</span>
        <input class="search" placeholder="e.g. tag:verb" bind:value={extra}
          onchange={() => (a.query = extra)} onkeydown={(e) => e.key === 'Enter' && (a.query = extra)} />
      </label>
    </div>
    <div class="field">
      <span class="label">Content</span>
      <div class="chips">
        <label class="chip" class:on={a.kinds.word}><input type="checkbox" bind:checked={a.kinds.word} />Words</label>
        <label class="chip" class:on={a.kinds.sentence}><input type="checkbox" bind:checked={a.kinds.sentence} />Example sentences</label>
        <label class="chip" class:on={a.showFurigana}><input type="checkbox" bind:checked={a.showFurigana} />Show furigana</label>
      </div>
    </div>
    <div class="field row">
      <label title={settings.trackProgress ? 'Smart: words due for review here first, then new ones' : 'Progress tracking is off, so cards are drawn at random'}>
        <span class="label">Order</span>
        <select bind:value={a.order} disabled={!settings.trackProgress}>
          <option value="smart">Smart</option>
          <option value="random">Random</option>
        </select>
      </label>
      <label>
        <span class="label">Per round</span>
        <select bind:value={a.count}>
          {#each COUNTS as n (n)}<option value={n}>{n || 'All'}</option>{/each}
        </select>
      </label>
    </div>
  </div>

  {#if models.length}
    <details class="models">
      <summary>Fields ({models.map((m) => m.name).join(', ')})</summary>
      <p class="muted">Which note field holds what. Guessed from the field names; change it if a guess is wrong.</p>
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

  <h3>
    {#if loading && !notes}Searching Anki…
    {:else}{matching.length.toLocaleString()} to practise from {notes?.length ?? 0} notes{/if}
    <span class="query">{query}</span>
  </h3>
  {#if built.skipped}
    <p class="muted small">
      {built.skipped} skipped: no reading found (add a Reading or furigana field) or characters that can't be typed as romaji.
    </p>
  {/if}
  {#if matching.length < chosen.length}
    <p class="muted small">{chosen.length - matching.length} left out: no English meaning. If there is one, pick its field under Fields.</p>
  {/if}
  {#if mode.noSentences && a.kinds.sentence}<p class="muted small">{mode.name} leaves example sentences out.</p>{/if}
  {#if matching.length}
    <div class="stats">
      {#each Object.entries(counts) as [status, n] (status)}
        <span class="stat" data-status={status}><i></i>{n.toLocaleString()} {status}</span>
      {/each}
    </div>
    <div class="preview">
      {#each preview as e (e.id)}
        <span class="jp word" data-status={statusOf(skillId(e.id, mode.skill))} title={`${e.reading} — ${e.meaning}`}>{e.text}</span>
      {/each}
    </div>
  {:else if notes}
    <p class="muted">Nothing to practise here yet. Try another deck, "All cards", or switch on example sentences.</p>
  {/if}
{:else if !error}
  <p class="muted">Connecting to Anki…</p>
{/if}

<StartBar count={roundSize} unit={roundSize === 1 ? 'card' : 'cards'} onstart={start} />

<style>
  .sub { color: var(--muted); margin: 0 0 16px; }
  .error { background: color-mix(in srgb, var(--bad) 10%, var(--card)); border: 1px solid var(--bad); border-radius: 12px; padding: 4px 16px 14px; margin-bottom: 16px; }
  .error p:first-child { font-weight: 600; color: var(--bad); }
  .row { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; }
  .url { display: flex; flex-direction: column; gap: 4px; font-size: 0.85rem; color: var(--muted); }
  code { font-size: 0.85em; background: var(--chip); padding: 1px 5px; border-radius: 4px; }
  .panel {
    display: flex; flex-wrap: wrap; gap: 14px 28px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 14px 16px;
  }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .field, .field.row label { min-width: 0; max-width: 100%; }
  .field.row { flex-direction: row; gap: 16px; flex-wrap: wrap; }
  .panel select { max-width: 100%; }
  .field.row label, .roles label { display: flex; flex-direction: column; gap: 6px; }
  .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; cursor: pointer; user-select: none;
    padding: 5px 10px; border-radius: 99px; border: 1px solid var(--line); background: var(--chip);
  }
  .chip input { display: none; }
  .chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  select, input {
    font: inherit; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--line);
    background: var(--chip); color: var(--fg);
  }
  select:disabled { opacity: 0.5; }
  .search { width: 14em; }
  .models { margin-top: 14px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 16px; }
  summary { cursor: pointer; font-weight: 600; }
  .model { margin-top: 12px; }
  .roles { display: flex; flex-wrap: wrap; gap: 10px 14px; margin-top: 6px; }
  .roles select { max-width: 13em; }
  h3 { margin: 22px 0 10px; font-size: 1rem; }
  .query { margin-left: 8px; font-weight: 400; font-size: 0.8rem; color: var(--muted); font-family: ui-monospace, monospace; }
  .small { font-size: 0.85rem; margin-top: -4px; }
  .muted { color: var(--muted); }
  .preview { display: flex; flex-wrap: wrap; gap: 6px; }
  .word { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 4px 10px; font-size: 1.1rem; }
  [data-status='due'] { --status: var(--accent); }
  [data-status='new'] { --status: var(--hiragana); }
  [data-status='learning'] { --status: var(--warn); }
  [data-status='known'] { --status: var(--ok); }
  .stats { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; margin: -4px 0 10px; color: var(--muted); font-size: 0.9rem; }
  .stat { display: inline-flex; align-items: center; gap: 6px; }
  .stat i { width: 8px; height: 8px; border-radius: 50%; background: var(--status); }
  .word { border-bottom: 3px solid var(--status, var(--line)); }
</style>
