<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { ReviewState } from '../../server/types'
  import type { Segment } from '../lib/japanese/furigana'
  import { review, ServerError } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { refreshProgress } from '../progress/progress.svelte'
  import { cleanField } from '../sources/anki/notes'
  import { kaishiCard, type Marked } from './card'

  let { onclose }: { onclose: () => void } = $props()

  const GRADES = ['Again', 'Hard', 'Good', 'Easy']
  let view = $state.raw<ReviewState | null>(null)
  let revealed = $state(false)
  let busy = $state(true)
  let error = $state('')
  /** The session is gone; only a new one helps. */
  let ended = $state(false)
  let synced = $state<'no' | 'syncing' | 'yes'>('no')
  let answered = $state(0)

  const card = $derived(view?.card ? kaishiCard(view.card) : null)

  /** Files of the card on screen, fetched as it appears so sound can start with the tap that shows the answer. */
  let files = $state.raw<Record<string, string>>({})
  let audio: HTMLAudioElement | null = null
  let loading = 0

  function drop() {
    audio?.pause()
    audio = null
    for (const url of Object.values(files)) URL.revokeObjectURL(url)
    files = {}
  }
  onDestroy(() => {
    loading++
    drop()
  })

  async function load(names: string[]) {
    const mine = ++loading
    drop()
    await Promise.all(
      names.filter(Boolean).map(async (name) => {
        const res = await fetch(`/api/review/media?name=${encodeURIComponent(name)}`).catch(() => null)
        // A missing sound or picture shouldn't get in the way of the card.
        if (!res?.ok) return
        const blob = await res.blob()
        if (mine === loading) files = { ...files, [name]: URL.createObjectURL(blob) }
      }),
    )
  }

  function play(names: string[]) {
    audio?.pause()
    const [first, ...rest] = names.filter((n) => files[n])
    if (!first) return
    audio = new Audio(files[first])
    audio.onended = () => play(rest)
    // Browsers may block sound that no tap asked for.
    audio.play().catch(() => {})
  }

  function show(s: ReviewState) {
    view = s
    revealed = false
    const c = s.card && kaishiCard(s.card)
    void load(c ? [c.wordAudio, c.sentenceAudio, c.picture] : [])
    if (!s.card) void finish()
  }

  async function run(fn: () => Promise<ReviewState>): Promise<boolean> {
    if (busy && view) return false
    busy = true
    error = ''
    try {
      show(await fn())
      return true
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      ended = !view || (e instanceof ServerError && e.status === 409)
      return false
    } finally {
      busy = false
    }
  }

  function start() {
    view = null
    ended = false
    synced = 'no'
    void run(review.start)
  }
  start()

  async function grade(n: number) {
    const s = view
    if (!s?.card || !revealed || ended) return
    // Sending it again after a failure is safe: the server counts each turn once.
    if (await run(() => review.answer(s, n))) answered++
  }

  async function undo() {
    const s = view
    if (!s?.canUndo) return
    if (await run(() => review.undo(s))) answered = Math.max(0, answered - 1)
  }

  async function finish() {
    if (!view || synced === 'syncing') return
    synced = 'syncing'
    error = ''
    try {
      const r = await review.finish(view)
      synced = r.syncError ? 'no' : 'yes'
      if (answered) void refreshProgress(true)
      error = r.syncError ?? ''
    } catch (e) {
      synced = 'no'
      error = e instanceof Error ? e.message : String(e)
    }
  }

  async function leave() {
    if (view?.card && !ended) await finish()
    if (!error) onclose()
    else ended = true
  }

  function reveal() {
    if (!view?.card || busy) return
    revealed = true
    if (card && settings.reviewAudio) play([card.wordAudio, card.sentenceAudio])
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return
    if (e.key === ' ' || e.key === 'Enter') {
      if (e.target instanceof HTMLButtonElement) return
      e.preventDefault()
      if (revealed) void grade(3)
      else reveal()
    } else if (/^[1-4]$/.test(e.key)) void grade(Number(e.key))
    else if (e.key === 'u') void undo()
    else if (e.key === 'r' && revealed && card) play([card.wordAudio, card.sentenceAudio])
  }
</script>

<svelte:window {onkeydown} />

{#snippet ruby(segments: Segment[])}{#each segments as s, i (i)}{#if s.ruby}<ruby>{s.text}<rt>{s.ruby}</rt></ruby>{:else}{s.text}{/if}{/each}{/snippet}
{#snippet sentence(parts: Marked)}{#each parts as p, i (i)}{#if p.bold}<b>{@render ruby(p.segments)}</b>{:else}{@render ruby(p.segments)}{/if}{/each}{/snippet}

<div class="top">
  <button class="link" onclick={leave} disabled={busy || synced === 'syncing'}>← Finish</button>
  {#if view}
    <span class="counts" aria-label="Cards left">
      <span class="new" title="New">{view.counts.new}</span>
      <span class="learning" title="Learning">{view.counts.learning}</span>
      <span class="due" title="To review">{view.counts.review}</span>
    </span>
  {/if}
  <button class="link" onclick={undo} disabled={!view?.canUndo || busy || ended || synced !== 'no'}>Undo</button>
</div>

{#if error}
  <div class="error" role="alert">
    <p>{error}</p>
    {#if ended}
      <div class="row"><button class="btn small" onclick={start}>Start again</button><button class="btn small ghost" onclick={onclose}>Back to Today</button></div>
    {/if}
  </div>
{/if}

{#if view?.card && !ended}
  <article class="card" class:busy>
    {#if card}
      <p class="jp word">{#if revealed}{@render ruby(card.wordFurigana)}{:else}{card.word}{/if}</p>
      <p class="jp sentence">{@render sentence(revealed ? card.sentenceFurigana : card.sentence)}</p>
      {#if revealed}
        <hr />
        <p class="meaning">{card.meaning}</p>
        <p class="muted">{card.sentenceMeaning}</p>
        <div class="row sound">
          {#if files[card.wordAudio]}<button class="btn small ghost" onclick={() => play([card!.wordAudio])}>▶ Word</button>{/if}
          {#if files[card.sentenceAudio]}<button class="btn small ghost" onclick={() => play([card!.sentenceAudio])}>▶ Sentence</button>{/if}
          <label class="muted"><input type="checkbox" bind:checked={settings.reviewAudio} /> Play by itself</label>
        </div>
        {#if files[card.picture]}<img src={files[card.picture]} alt="" />{/if}
        {#if card.notes}<p class="muted notes">{card.notes}</p>{/if}
      {/if}
    {:else}
      {#each view.card.fields.slice(0, revealed ? undefined : 1) as f (f.name)}
        {#if cleanField(f.value)}<p class="jp plain">{cleanField(f.value)}</p>{/if}
      {/each}
    {/if}
  </article>
  <div class="answers">
    {#if revealed}
      {#each view.card.intervals as t, i (i)}
        <button class="grade" data-grade={i + 1} disabled={busy} onclick={() => grade(i + 1)}><strong>{GRADES[i]}</strong><span>{t}</span></button>
      {/each}
    {:else}
      <button class="btn show" disabled={busy} onclick={reveal}>Show answer</button>
    {/if}
  </div>
{:else if view && !view.card && !ended}
  <div class="done">
    <h2>{answered ? 'Done for now' : 'Nothing to review right now'}</h2>
    <p class="muted" role="status">
      {synced === 'yes' ? 'Saved and synced. Sync your other devices before reviewing there.' : synced === 'syncing' ? 'Syncing…' : 'Your answers are saved in Anki but not synced yet.'}
    </p>
    <button class="btn" disabled={synced === 'syncing'} onclick={onclose}>Back to Today</button>
  </div>
{:else if !error}
  <p class="muted" role="status">Syncing Anki…</p>
{/if}

<style>
  .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .link:disabled { opacity: 0.4; cursor: default; }
  .counts { display: flex; gap: 12px; font-weight: 700; }
  .new { color: var(--hiragana); }
  .learning { color: var(--bad); }
  .due { color: var(--ok); }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 28px 18px; text-align: center; min-height: 46vh; }
  .card.busy { opacity: 0.6; }
  .card p { margin: 0 0 10px; }
  .word { font-size: clamp(2.6rem, 13vw, 4.5rem); line-height: 1.5; }
  .sentence { font-size: 1.4rem; line-height: 2; }
  .sentence b { color: var(--accent); }
  .meaning { font-size: 1.3rem; font-weight: 600; }
  .plain { font-size: 1.1rem; overflow-wrap: anywhere; }
  rt { font-size: max(0.4em, 11px); font-weight: 400; color: var(--muted); }
  hr { border: 0; border-top: 1px solid var(--line); margin: 14px 0; }
  img { max-width: min(300px, 70vw); max-height: 220px; border-radius: 8px; }
  .notes { margin-top: 12px; }
  .muted { color: var(--muted); }
  .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .sound { justify-content: center; margin: 14px 0; font-size: 0.9rem; }
  .answers {
    position: sticky; bottom: 0; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px;
    padding: 12px 0 max(12px, env(safe-area-inset-bottom)); background: var(--bg);
  }
  .show { min-height: 58px; }
  .grade {
    font: inherit; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 58px; cursor: pointer;
    background: var(--card); color: var(--fg); border: 1px solid var(--line); border-top: 4px solid var(--grade); border-radius: 10px;
    /* Two quick taps are two taps, not a zoom. */
    touch-action: manipulation;
  }
  .grade span { color: var(--muted); font-size: 0.85rem; }
  .grade:disabled { opacity: 0.5; }
  [data-grade='1'] { --grade: var(--bad); }
  [data-grade='2'] { --grade: var(--warn); }
  [data-grade='3'] { --grade: var(--ok); }
  [data-grade='4'] { --grade: var(--hiragana); }
  .done { text-align: center; padding: 15vh 0; }
  .error { background: color-mix(in srgb, var(--bad) 10%, var(--card)); border: 1px solid var(--bad); border-radius: 12px; padding: 12px 16px; margin-bottom: 12px; }
  .error p { margin: 0 0 8px; }
</style>
