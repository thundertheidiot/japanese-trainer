<script lang="ts">
  import { onMount } from 'svelte'
  import type { CardImport, CardsState } from '../../server/types'
  import { cardsApi } from '../lib/server.svelte'
  import Sync from './Sync.svelte'

  /** Your decks: which one to review, how many new cards a day, and adding more from Anki. */
  let { onclose }: { onclose: () => void } = $props()

  let dialog: HTMLDialogElement
  let cards = $state.raw<CardsState | null>(null)
  let error = $state('')
  let files = $state<FileList | null>(null)
  let input: HTMLInputElement
  let schedule = $state(true)
  /** How much of the file has been sent, from 0 to 1. */
  let sent = $state<number | null>(null)
  let done = $state<CardImport | null>(null)
  let changed = false

  const file = $derived(files?.[0])
  const whole = $derived(!!file && /\.colpkg$/i.test(file.name))
  const total = $derived(cards?.decks.filter((d) => !cards!.decks.some((o) => d.name.startsWith(`${o.name}::`))).reduce((n, d) => n + d.cards, 0) ?? 0)
  const current = $derived(cards?.decks.find((d) => d.name === cards!.reviewDeck))

  onMount(() => {
    dialog.showModal()
    void run(cardsApi.state(), false)
  })

  async function run(change: Promise<CardsState>, changes = true) {
    error = ''
    try {
      cards = await change
      changed ||= changes
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
  }

  async function add() {
    if (!file || sent !== null) return
    error = ''
    done = null
    sent = 0
    try {
      done = await cardsApi.import(file, { schedule, whole }, (part) => (sent = part))
      // Also lets the same file be picked again.
      input.value = ''
      files = null
      await run(cardsApi.state())
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      sent = null
    }
  }

  function closed() {
    // Words are looked up once and used all over the page.
    if (changed) location.reload()
    else onclose()
  }
</script>

<!-- Keys pressed in here aren't meant for the page behind it. -->
<dialog bind:this={dialog} onclose={closed} oncancel={(e) => sent !== null && e.preventDefault()} onkeydown={(e) => e.stopPropagation()} aria-labelledby="cards-title">
  <div class="inner">
    <header>
      <h2 id="cards-title">Cards</h2>
      <button class="link" disabled={sent !== null} onclick={() => dialog.close()}>Close</button>
    </header>
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    {#if done}<p role="status">{done.added} {done.added === 1 ? 'note' : 'notes'} added{done.updated ? `, ${done.updated} updated` : ''}.{#if cards?.reviewDeck}{' '}Reviews are from {cards.reviewDeck.replaceAll('::', ' › ')}; you can choose another deck below.{/if}</p>{/if}

    {#if cards?.decks.length}
      <label>Deck to review
        <select value={cards.reviewDeck} onchange={(e) => run(cardsApi.reviewFrom(e.currentTarget.value))}>
          {#each cards.decks as d (d.name)}<option value={d.name}>{d.name.replaceAll('::', ' › ')} ({d.cards})</option>{/each}
        </select>
      </label>
      {#if current && current.newPerDay !== null}
        <label>New cards a day
          <input class="text-input" type="number" min="0" max="999" inputmode="numeric" value={current.newPerDay}
            onchange={(e) => e.currentTarget.value && run(cardsApi.newPerDay(current.name, Math.max(0, Math.round(e.currentTarget.valueAsNumber))))} />
        </label>
      {/if}
    {:else if cards}
      <p>You have no cards yet. <a href="https://github.com/donkuri/Kaishi/releases" target="_blank" rel="noreferrer">Kaishi 1.5k</a> is a good first deck: download its .apkg file and add it here.</p>
    {:else if !error}
      <p class="muted" role="status">Looking up your decks…</p>
    {/if}

    <h3>Add cards from Anki</h3>
    <p class="muted">A deck exported from Anki (.apkg), or everything you have there (.colpkg). Tick the scheduling and media boxes when exporting.</p>
    <input type="file" accept=".apkg,.colpkg" aria-label="File from Anki" bind:files bind:this={input} disabled={sent !== null} />
    {#if file && whole}
      <p>This takes over your whole collection from Anki, with its history and settings.{#if total}{' '}<strong>It replaces the {total} cards you have here, and their history.</strong>{/if}</p>
    {:else if file}
      <label class="check"><input type="checkbox" bind:checked={schedule} disabled={sent !== null} /><span>Keep the review history from Anki<small>Without it all cards start as new</small></span></label>
    {/if}
    {#if file}
      <button class="btn" disabled={sent !== null} onclick={add}>{sent === null ? (whole && total ? 'Replace my cards' : 'Add') : sent < 1 ? `Sending, ${Math.round(sent * 100)}%` : 'Adding the cards…'}</button>
    {/if}

    {#if cards}<Sync sync={cards.sync} {total} onchange={(now) => { cards = now; changed = true }} />{/if}
  </div>
</dialog>

<style>
  dialog { width: min(480px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; background: var(--card); color: var(--fg); border: 1px solid var(--line); border-radius: 14px; }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  .inner { display: grid; gap: 14px; padding: 18px; font-family: var(--font-ui), var(--font-jp); }
  header { display: flex; justify-content: space-between; align-items: center; }
  h2 { font-size: 1.2rem; margin: 0; }
  h3 { font-size: 1rem; margin: 8px 0 -6px; }
  p { margin: 0; }
  a { color: var(--accent); }
  label { display: grid; gap: 4px; font-size: 0.9rem; color: var(--muted); }
  select { font: inherit; min-width: 0; width: 100%; padding: 8px 10px; border-radius: 12px; border: 0; background: var(--chip); color: var(--fg); }
  input[type='number'] { width: 6em; }
  input[type='file'] { font: inherit; max-width: 100%; min-height: 44px; }
  .check { display: flex; align-items: flex-start; gap: 12px; color: var(--fg); cursor: pointer; }
  .check input { width: 18px; height: 18px; margin: 3px 0 0; }
  small { display: block; color: var(--muted); }
  .btn { justify-self: start; }
  .bad { color: var(--bad); }
</style>
