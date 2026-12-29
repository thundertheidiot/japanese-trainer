<script lang="ts">
  import { onMount } from 'svelte'
  import type { CardDownload, CardImport, CardsState } from '../../server/types'
  import { cardsApi, ServerError } from '../lib/server.svelte'
  import { settingsPage, track } from './page.svelte'
  import Sync from './Sync.svelte'

  /** Your decks: which one to review, how many new cards a day, and adding more from Anki. */
  let { onback }: { onback: () => void } = $props()

  /** Changing cards could end the session of a review that is waiting behind the settings. */
  const reviewing = settingsPage.from === 'Review'
  let cards = $state.raw<CardsState | null>(null)
  let error = $state('')
  let files = $state<FileList | null>(null)
  let input = $state<HTMLInputElement>()
  let schedule = $state(true)
  /** How much of the file has been sent, from 0 to 1. */
  let sent = $state<number | null>(null)
  let done = $state<CardImport | null>(null)
  let link = $state('')
  /** What the server gets from a link. It goes on when this page is left. */
  let download = $state.raw<CardDownload | null>(null)
  const loading = $derived(!!download && !download.ended)
  /** Something is being added. */
  const adding = $derived(sent !== null || loading)
  const added = $derived(done ?? download?.done)

  const file = $derived(files?.[0])
  const whole = $derived(!!file && /\.colpkg$/i.test(file.name))
  const total = $derived(cards?.decks.filter((d) => !cards!.decks.some((o) => d.name.startsWith(`${o.name}::`))).reduce((n, d) => n + d.cards, 0) ?? 0)
  const current = $derived(cards?.decks.find((d) => d.name === cards!.reviewDeck))

  /** Changes on their way. They go one after the other. */
  let waiting = $state(0)
  let queue: Promise<unknown> = Promise.resolve()
  /** Goes up when a change failed, to show what is stored again. */
  let reset = $state(0)
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

  async function load() {
    error = ''
    try {
      cards = await cardsApi.state()
    } catch (e) {
      error = message(e)
    }
  }
  let left = false
  /** Only the newest look counts. */
  let looks = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  onMount(() => {
    if (!reviewing) void load().then(look)
    return () => {
      left = true
      clearTimeout(timer)
    }
  })

  /** Follows a download, also one that was started before this page was opened. */
  async function look() {
    clearTimeout(timer)
    const mine = ++looks
    const followed = loading
    try {
      const now = await cardsApi.downloading()
      // First, so that it's tried again if this gets lost.
      const after = now?.done ? await cardsApi.state() : cards
      if (left || mine !== looks) return
      download = now
      cards = after
      if (followed && !now) error = 'The server stopped before the deck was added. Try again.'
      // One from before the app was loaded is in it already.
      if (now?.done && (followed || now.ended > performance.timeOrigin)) settingsPage.changed = true
    } catch (e) {
      // The connection may come back, and the download doesn't need it.
      if (e instanceof ServerError && e.status === 401) return
    }
    if (loading && !left && mine === looks) timer = setTimeout(look, 1000)
  }

  async function addLink(e: SubmitEvent) {
    e.preventDefault()
    if (waiting || adding) return
    error = ''
    done = null
    looks++
    try {
      download = await cardsApi.download(link, schedule)
      link = ''
      timer = setTimeout(look, 1000)
    } catch (e) {
      error = message(e)
      // It may have started, and only the reply got lost.
      await look()
      if (loading) error = ''
    }
  }

  const progress = ({ got, total, adding }: CardDownload) =>
    adding ? 'Adding the cards…' : total ? `Downloading, ${Math.floor((got / total) * 100)}%` : `Downloading, ${(got / 1e6).toFixed(1)} MB`

  /** Throws when it doesn't work. Leaving waits for it. */
  function write(change: () => Promise<CardsState>): Promise<void> {
    waiting++
    const work = queue.then(change).then((now) => {
      cards = now
      settingsPage.changed = true
    }).finally(() => waiting--)
    queue = work.catch(() => {})
    track('cards', work.then(() => true, () => false))
    return work
  }

  async function set(change: () => Promise<CardsState>) {
    error = ''
    try {
      await write(change)
    } catch (e) {
      error = message(e)
      reset++
    }
  }

  function setNew(deck: string, field: HTMLInputElement) {
    const count = Math.round(field.valueAsNumber)
    if (count >= 0 && count <= 999) void set(() => cardsApi.newPerDay(deck, count))
    else reset++
  }

  async function add() {
    if (!file || waiting || adding) return
    error = ''
    done = null
    download = null
    sent = 0
    settingsPage.importing = true
    try {
      done = await cardsApi.import(file, { schedule, whole }, (part) => (sent = part))
      settingsPage.changed = true
      // Also lets the same file be picked again.
      if (input) input.value = ''
      files = null
      cards = await cardsApi.state()
    } catch (e) {
      error = message(e)
    } finally {
      sent = null
      settingsPage.importing = false
    }
  }
</script>

<h2 tabindex="-1">Cards</h2>
{#if reviewing}
  <p>Finish your review before changing cards.</p>
  <button class="link" onclick={onback}>← Review</button>
{:else}
  {#if cards?.decks.length}
    {#key reset}
      <label class="line"><span class="name">Deck to review</span>
        <select value={cards.reviewDeck} disabled={adding} onchange={(e) => { const deck = e.currentTarget.value; void set(() => cardsApi.reviewFrom(deck)) }}>
          {#each cards.decks as d (d.name)}<option value={d.name}>{d.name.replaceAll('::', ' › ')} ({d.cards})</option>{/each}
        </select>
      </label>
      {#if current && current.newPerDay !== null}
        <label class="line new"><span class="name">New cards a day</span>
          <input type="number" min="0" max="999" inputmode="numeric" value={current.newPerDay} disabled={adding || waiting > 0} onchange={(e) => setNew(current.name, e.currentTarget)} />
        </label>
      {/if}
    {/key}
  {:else if cards}
    <p>No cards yet. <a href="https://github.com/donkuri/Kaishi/releases" target="_blank" rel="noreferrer">Kaishi 1.5k</a> is a good first deck. Copy the link of its .apkg file and paste it below.</p>
  {:else if !error}
    <p class="muted" role="status">Looking up your decks…</p>
  {/if}
  {#if error}<p class="bad" role="alert">{error} {#if !cards}<button class="link" onclick={load}>Try again</button>{/if}</p>{/if}

  {#if cards}
    <h3>Add cards from Anki</h3>
    <p class="muted">A deck (.apkg) or your whole collection (.colpkg), exported with scheduling and media.</p>
    <input type="file" accept=".apkg,.colpkg" aria-label="File from Anki" bind:files bind:this={input} disabled={adding} />
    {#if file && whole}
      {#if total}<p><strong>This replaces the {total} cards you have here, and their history.</strong></p>{/if}
    {:else if file}
      {@render keep()}
    {/if}
    {#if file}
      <div class="buttons"><button class="btn" disabled={adding || waiting > 0} onclick={add}>{sent === null ? (whole && total ? 'Replace my cards' : 'Add') : sent < 1 ? `Sending, ${Math.round(sent * 100)}%` : 'Adding the cards…'}</button></div>
    {/if}
    <form onsubmit={addLink}>
      <label class="field"><span>Or a link to a deck (.apkg)</span><input class="text-input" type="url" bind:value={link} placeholder="https://example.com/deck.apkg" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" required disabled={adding} /></label>
      {#if link && (!file || whole)}{@render keep()}{/if}
      {#if link}<div class="buttons"><button class="btn" disabled={adding || waiting > 0}>Add from link</button></div>{/if}
    </form>
    {#if download && loading}<p role="status">{download.name}: {progress(download)}<small>The server does this by itself, so you can leave this page.</small></p>
    {:else if download?.error}<p class="bad" role="alert">{download.name}: {download.error}</p>{/if}
    {#if added}<p role="status">{added.added} {added.added === 1 ? 'note' : 'notes'} added{added.updated ? `, ${added.updated} updated` : ''}.{#if cards.reviewDeck}{' '}Reviews are from {cards.reviewDeck.replaceAll('::', ' › ')}.{/if}</p>{/if}

    <Sync sync={cards.sync} {total} {write} blocked={adding || waiting > 0} onlook={(now) => (cards = now)} />
  {/if}
{/if}

{#snippet keep()}
  <label class="check"><span>Keep the review history from Anki<small>Otherwise all cards start as new</small></span><input type="checkbox" bind:checked={schedule} disabled={adding} /></label>
{/snippet}

<style>
  /* Looks like the text it is on the other lines, but this one is typed in. */
  .new > input { grid-area: 1 / 2; justify-self: start; width: 6em; min-height: 44px; padding: 6px 12px; border-radius: 12px; background: var(--chip); text-align: left; }
  @media (max-width: 819.98px) { .new > input { justify-self: end; } }
  input[type='file'] { max-width: 100%; min-height: 44px; font: inherit; }
  input[type='file']::file-selector-button { min-height: 44px; margin-right: 14px; padding: 8px 18px; border: 0; border-radius: 13px; background: var(--chip); color: var(--fg); font: inherit; font-weight: 700; cursor: pointer; }
</style>
