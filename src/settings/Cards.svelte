<script lang="ts">
  import { onMount } from 'svelte'
  import type { CardImport, CardsState } from '../../server/types'
  import { cardsApi } from '../lib/server.svelte'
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
  onMount(() => void (reviewing || load()))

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
    if (!file || waiting || sent !== null) return
    error = ''
    done = null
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
        <select value={cards.reviewDeck} disabled={sent !== null} onchange={(e) => { const deck = e.currentTarget.value; void set(() => cardsApi.reviewFrom(deck)) }}>
          {#each cards.decks as d (d.name)}<option value={d.name}>{d.name.replaceAll('::', ' › ')} ({d.cards})</option>{/each}
        </select>
      </label>
      {#if current && current.newPerDay !== null}
        <label class="line new"><span class="name">New cards a day</span>
          <input type="number" min="0" max="999" inputmode="numeric" value={current.newPerDay} disabled={sent !== null || waiting > 0} onchange={(e) => setNew(current.name, e.currentTarget)} />
        </label>
      {/if}
    {/key}
  {:else if cards}
    <p>No cards yet. <a href="https://github.com/donkuri/Kaishi/releases" target="_blank" rel="noreferrer">Kaishi 1.5k</a> is a good first deck. Download the .apkg file and add it here.</p>
  {:else if !error}
    <p class="muted" role="status">Looking up your decks…</p>
  {/if}
  {#if error}<p class="bad" role="alert">{error} {#if !cards}<button class="link" onclick={load}>Try again</button>{/if}</p>{/if}

  {#if cards}
    <h3>Add cards from Anki</h3>
    <p class="muted">A deck (.apkg) or your whole collection (.colpkg), exported with scheduling and media.</p>
    <input type="file" accept=".apkg,.colpkg" aria-label="File from Anki" bind:files bind:this={input} disabled={sent !== null} />
    {#if file && whole}
      {#if total}<p><strong>This replaces the {total} cards you have here, and their history.</strong></p>{/if}
    {:else if file}
      <label class="check"><span>Keep the review history from Anki<small>Otherwise all cards start as new</small></span><input type="checkbox" bind:checked={schedule} disabled={sent !== null} /></label>
    {/if}
    {#if file}
      <div class="buttons"><button class="btn" disabled={sent !== null || waiting > 0} onclick={add}>{sent === null ? (whole && total ? 'Replace my cards' : 'Add') : sent < 1 ? `Sending, ${Math.round(sent * 100)}%` : 'Adding the cards…'}</button></div>
    {/if}
    {#if done}<p role="status">{done.added} {done.added === 1 ? 'note' : 'notes'} added{done.updated ? `, ${done.updated} updated` : ''}.{#if cards.reviewDeck}{' '}Reviews are from {cards.reviewDeck.replaceAll('::', ' › ')}.{/if}</p>{/if}

    <Sync sync={cards.sync} {total} {write} blocked={sent !== null || waiting > 0} onlook={(now) => (cards = now)} />
  {/if}
{/if}

<style>
  /* Looks like the text it is on the other lines, but this one is typed in. */
  .new > input { grid-area: 1 / 2; justify-self: start; width: 6em; min-height: 44px; padding: 6px 12px; border-radius: 12px; background: var(--chip); text-align: left; }
  @media (max-width: 819.98px) { .new > input { justify-self: end; } }
  input[type='file'] { max-width: 100%; min-height: 44px; font: inherit; }
  input[type='file']::file-selector-button { min-height: 44px; margin-right: 14px; padding: 8px 18px; border: 0; border-radius: 13px; background: var(--chip); color: var(--fg); font: inherit; font-weight: 700; cursor: pointer; }
</style>
