<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { ReviewState } from '../../server/types'
  import type { Segment } from '../lib/japanese/furigana'
  import { lookUp } from '../jisho/jisho.svelte'
  import { review, ServerError } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { openSettings } from '../settings/page.svelte'
  import { refreshProgress } from '../progress/progress.svelte'
  import { cleanField } from '../sources/anki/notes'
  import Scene from '../garden/Scene.svelte'
  import { stageOfInterval } from '../garden/plants'
  import { kaishiCard, type Marked } from './card'

  let { onclose, limit = 0, onfinish, onsettling }: {
    onclose: () => void
    /** Stop after this many answers; 0 goes on until nothing is left. */
    limit?: number
    /** Enough was answered, nothing is left, or you stopped after some. */
    onfinish?: () => void
    /** Whether an answer or closing the session is under way, which should be waited for. */
    onsettling?: (yes: boolean) => void
  } = $props()

  /** How long the rain on a remembered word is seen at least, as the server often answers sooner. */
  const POUR_MS = 420
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  let pour = $state(false)
  const GRADES = ['Again', 'Hard', 'Good', 'Easy']
  let view = $state.raw<ReviewState | null>(null)
  let revealed = $state(false)
  let busy = $state(true)
  let error = $state('')
  /** The session is gone; only a new one helps. */
  let ended = $state(false)
  let saved = $state<'no' | 'saving' | 'yes'>('no')
  let answered = $state(0)
  /** Why the answers aren't on the sync server. They are safe here all the same. */
  let unsynced = $state('')
  /** New cards were asked for on top, which the limit isn't about. */
  let extra = $state(false)
  /** New cards the deck still has, once the session is saved. */
  let newLeft = $state(0)
  /** Had as many as asked for, whatever is left. */
  const enough = $derived(limit > 0 && answered >= limit && !extra)
  /** The server was told to end the session, so nothing can be answered or undone in it any more. */
  let closed = $state(false)
  const canUndo = $derived(!!view?.canUndo && !busy && !ended && !closed)
  /** This page was left, by its own buttons or not. What arrives later is nobody's business. */
  let gone = false
  $effect(() => onsettling?.(!!view && (busy || saved === 'saving')))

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
    gone = true
    loading++
    drop()
    // Skipped: the answers given, one still under way too, are kept all the same.
    if (view && !closed && !ended && (answered || busy)) review.finish(view).then(() => refreshProgress(true), () => {})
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
    changedAt = performance.now()
    const c = s.card && kaishiCard(s.card)
    void load(c ? [c.wordAudio, c.sentenceAudio, c.picture] : [])
    if (!s.card) void finish()
  }

  async function run(fn: () => Promise<ReviewState>): Promise<boolean> {
    if (busy && view) return false
    busy = true
    error = ''
    try {
      const next = await fn()
      if (gone) return false
      show(next)
      return true
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      ended = !view || (e instanceof ServerError && e.status === 409)
      return false
    } finally {
      busy = false
    }
  }

  function open(session: () => Promise<ReviewState>) {
    view = null
    ended = false
    closed = false
    saved = 'no'
    unsynced = ''
    void run(session)
  }
  const start = () => open(review.start)
  start()

  function more(e: SubmitEvent) {
    e.preventDefault()
    const count = settings.moreNew
    if (busy || saved !== 'yes' || !Number.isInteger(count) || count < 1) return
    extra = true
    open(() => review.more(count))
  }

  async function grade(n: number) {
    const s = view
    if (!s?.card || !revealed || ended || closed) return
    // Sending it again after a failure is safe: the server counts each turn once.
    if (busy) return
    pour = n > 1 && !calm
    const seen = pour ? new Promise((r) => setTimeout(r, POUR_MS)) : null
    const answer = async () => {
      const next = await review.answer(s, n)
      await seen
      return next
    }
    if (await run(answer)) answered++
    pour = false
    if (!gone && enough && !closed) void finish()
  }

  async function undo() {
    const s = view
    if (!s || !canUndo) return
    if (await run(() => review.undo(s))) answered = Math.max(0, answered - 1)
  }

  async function finish() {
    if (!view || saved === 'saving') return
    saved = 'saving'
    closed = true
    error = ''
    // At once: leaving meanwhile doesn't make it undone.
    if (answered || !view.card) onfinish?.()
    try {
      const r = await review.finish(view)
      saved = 'yes'
      unsynced = r.syncError ?? ''
      newLeft = r.newLeft
      if (answered) void refreshProgress(true)
    } catch (e) {
      saved = 'no'
      error = e instanceof Error ? e.message : String(e)
    }
  }

  async function leave() {
    if (view?.card && !ended && !closed) await finish()
    if (gone) return
    if (!error) onclose()
    else ended = true
  }

  /** Back was pressed while something was being saved. */
  let leaving = $state(false)
  $effect(() => {
    if (leaving && !busy && saved !== 'saving') back()
  })

  /** For the browser's Back button: as the button at the top, or below what went wrong. */
  export function back(): void {
    leaving = !!view && !ended && (busy || saved === 'saving')
    if (leaving) return
    if (!view || ended || saved === 'yes') onclose()
    else void leave()
  }

  /** Show answer and the grades take each other's place: the second half of a double tap isn't meant for what just appeared. */
  const DOUBLE_TAP_MS = 300
  let changedAt = 0
  function tap(e: MouseEvent, act: () => void) {
    // `detail` is 0 when a key pressed the button.
    if (!e.detail || performance.now() - changedAt >= DOUBLE_TAP_MS) act()
  }

  function reveal() {
    if (!view?.card || busy || closed) return
    revealed = true
    changedAt = performance.now()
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
  <button class="link" onclick={leave} disabled={busy || saved === 'saving'}>← Finish</button>
  {#if view}
    <span class="counts" aria-label="Cards left">
      <span class="new" title="New">{view.counts.new}</span>
      <span class="learning" title="Learning">{view.counts.learning}</span>
      <span class="due" title="To review">{view.counts.review}</span>
    </span>
  {/if}
  <div class="right">
    <button class="link" onclick={undo} disabled={!canUndo}>Undo</button>
    <button class="settings" disabled={busy || saved === 'saving'} onclick={() => { audio?.pause(); openSettings('general', 'Review') }}>Settings</button>
  </div>
</div>

{#if error}
  <div class="error-box" role="alert">
    <p>{error}</p>
    {#if ended}
      <div class="row">{#if !enough}<button class="btn small" onclick={start}>Start again</button>{/if}<button class="btn small ghost" onclick={onclose}>{onfinish ? 'Go on' : 'Back to the garden'}</button></div>
    {/if}
  </div>
{/if}

{#if view?.card && !ended && !enough}
  <Scene stage={stageOfInterval(view.card.intervals[2])} name={card?.word ?? ''} thirsty {pour}>
    <article class:columns={settings.vertical && card}>
      {#if card}
        <div class="text" class:vertical={settings.vertical} style:--n={[...card.word].length}>
          <p class="jp word" lang="ja">{#if revealed}{@render ruby(card.wordFurigana)}{:else}{card.word}{/if}</p>
          <p class="jp sentence" lang="ja">{@render sentence(revealed ? card.sentenceFurigana : card.sentence)}</p>
        </div>
        {#if revealed}
          <div class="answer">
            <p class="meaning">{card.meaning}</p>
            <p class="muted">{card.sentenceMeaning}</p>
            <div class="sound">
              {#if files[card.wordAudio]}<button class="link" onclick={() => play([card!.wordAudio])}>▶ Word</button>{/if}
              {#if files[card.sentenceAudio]}<button class="link" onclick={() => play([card!.sentenceAudio])}>▶ Sentence</button>{/if}
              <button class="link" onclick={() => lookUp(card!.word)}>Jisho</button>
              <label class="muted"><input type="checkbox" bind:checked={settings.reviewAudio} /> Autoplay audio</label>
            </div>
            {#if files[card.picture]}<img src={files[card.picture]} alt="" />{/if}
            {#if card.notes}<p class="muted notes">{card.notes}</p>{/if}
          </div>
        {/if}
      {:else}
        {#each view.card.fields.slice(0, revealed ? undefined : 1) as f (f.name)}
          {#if cleanField(f.value)}<p class="jp plain">{cleanField(f.value)}</p>{/if}
        {/each}
      {/if}
    </article>
    {#snippet ground()}
      <div class="answers">
        {#if revealed}
          {#each view!.card!.intervals as t, i (i)}
            <button class="grade" disabled={busy} onclick={(e) => tap(e, () => grade(i + 1))}><strong>{GRADES[i]}</strong><span>{t}</span></button>
          {/each}
        {:else}
          <button class="btn show" disabled={busy} onclick={(e) => tap(e, reveal)}>Show answer</button>
        {/if}
      </div>
    {/snippet}
  </Scene>
{:else if view && !ended}
  <div class="done">
    <h2>{answered ? 'Done for now' : 'Nothing to review'}</h2>
    <p class="muted" role="status">
      {saved === 'saving' ? 'Saving…' : 'Saved'}
    </p>
    {#if unsynced}<p class="muted">{unsynced}</p>{/if}
    {#if !view.card && saved === 'yes' && newLeft}
      <form class="more" onsubmit={more}>
        <input class="text-input" type="number" min="1" max="999" required inputmode="numeric" aria-label="How many" bind:value={settings.moreNew} />
        <button class="btn ghost">More new cards today</button>
      </form>
    {/if}
    {#if !onfinish}<button class="btn" disabled={saved === 'saving'} onclick={onclose}>Back to the garden</button>{/if}
  </div>
{:else if !error}
  <p class="muted" role="status">Getting your cards…</p>
{/if}

<style>
  /* The counts stay in the middle, whatever is on either side. */
  .top { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; margin-bottom: 10px; }
  .top .link { min-height: 44px; }
  .top > .link { justify-self: start; }
  .right { grid-column: 3; display: flex; justify-content: flex-end; align-items: center; gap: clamp(12px, 3vw, 24px); }
  .settings { min-height: 44px; padding: 0; border: 0; background: none; color: var(--muted); font: inherit; cursor: pointer; }
  .settings:hover:enabled { color: var(--fg); }
  .link:disabled { opacity: 0.4; cursor: default; }
  .counts { display: flex; gap: 12px; font-weight: 700; }
  .new { color: var(--hiragana); }
  .learning { color: var(--bad); }
  .due { color: var(--ok); }
  article p { margin: 0 0 6px; }
  /* Long words shrink to stay on one line, down to a size that can still be read. */
  .word { font-size: min(clamp(3.2rem, 14vw, 6.4rem), max(1.7rem, calc(88vw / var(--n)))); line-height: 1.55; }
  .sentence { font-size: clamp(1.25rem, 3.2vw, 1.6rem); line-height: 2; }
  .sentence b { color: var(--accent); }
  /* The word is the right column and its sentence the next. Long words shrink to one column. */
  /* A grid, as Firefox ignores auto margins on columns. */
  .columns { padding-top: clamp(4px, 3dvh, 32px); display: grid; grid-template-columns: minmax(0, 1fr); justify-items: center; }
  .text.vertical { width: fit-content; max-height: min(40dvh, 400px); margin: 0 0 16px; text-align: start; max-width: 100%; overflow-x: auto; }
  .vertical p { margin: 0; }
  .vertical .word { font-size: min(4.4rem, 17vw, calc(38dvh / var(--n))); line-height: 1.5; margin-left: 0.3em; white-space: nowrap; }
  /* Columns of about the same length, instead of a last one with two characters. */
  .vertical .sentence { font-size: clamp(1.3rem, 2.6vw, 1.6rem); line-height: 1.9; text-wrap: balance; line-break: strict; }
  /* With room for it, the answer is where you'd read on: to the left. The text stays where it was. */
  @media (min-width: 760px) {
    .columns { grid-template-columns: 1fr auto 1fr; align-items: center; column-gap: 48px; }
    .columns .text { grid-area: 1 / 2; margin-bottom: 0; max-height: min(52dvh, 480px); }
    .vertical .word { font-size: min(5.2rem, calc(46dvh / var(--n))); }
    .vertical .sentence { font-size: min(1.75rem, 3.6dvh); }
    .columns .answer { grid-area: 1 / 1; justify-self: end; max-width: 24rem; text-align: right; text-wrap: balance; }
    .columns .sound { justify-content: flex-end; }
  }
  .meaning { font-size: 1.35rem; font-weight: 700; }
  .plain { font-size: 1.1rem; overflow-wrap: anywhere; }
  rt { font-size: max(0.26em, 11px); font-weight: 400; color: var(--muted); }
  .sentence rt { font-size: max(0.45em, 11px); }
  img { max-width: min(300px, 70vw); max-height: 200px; border-radius: 16px; }
  .sound { display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center; justify-content: center; margin: 6px 0; font-size: 0.9rem; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; }
  .answers { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; max-width: 620px; margin: 0 auto; }
  .show { min-height: 60px; max-width: 260px; width: 100%; justify-self: center; }
  .grade {
    font: inherit; line-height: 1.3; min-height: 60px; padding: 0; cursor: pointer; background: var(--card); color: var(--fg); border: 0; border-radius: 18px;
    /* Two quick taps are two taps, not a zoom. */
    touch-action: manipulation;
  }
  .grade:hover:not(:disabled) { background: var(--bg); }
  .grade strong, .grade span { display: block; }
  .grade span { color: var(--muted); font-size: 0.88rem; }
  .grade:disabled { opacity: 0.6; }
  .done { text-align: center; padding: 15vh 0; }
  .more { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px; margin: 20px 0; }
  .more input { width: 5em; }
</style>
