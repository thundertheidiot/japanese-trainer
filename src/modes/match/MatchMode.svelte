<script lang="ts">
  import { untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import Prompt from '../../components/Prompt.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import { answerLabel } from '../../lib/quiz/answer'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import { speakItem, speechSupported } from '../../lib/speech.svelte'
  import type { QuizItem } from '../../lib/quiz/types'
  import type { QuizModeProps } from '../types'
  import { MatchBoard, type MeaningCard } from './board.svelte'

  let { items, options, showScriptLabel, onfinish, onquit }: QuizModeProps = $props()

  const BOARD_SIZE = 5
  const DECOYS = 2
  const LEFT_KEYS = '12345'
  const RIGHT_KEYS = 'asdfghjkl'

  // A run is fixed at mount time; App remounts this component for each new run.
  const runItems = untrack(() => items)
  const opts = untrack(() => options)
  const total = runItems.length
  const tracker = new ResultTracker(runItems)
  const board = new MatchBoard(runItems, { size: BOARD_SIZE, decoys: opts.decoys ? DECOYS : 0 })

  /** Words missed since they were last matched; they come back once matched (if enabled). */
  const missedIds = new Set<string>()
  let done = $state(0)
  let selWord = $state<string | null>(null)
  let selMeaning = $state<number | null>(null)
  /** Flash state, keyed by word id (left) and card key (right). */
  let okIds = $state(new Set<string>())
  let badIds = $state(new Set<string>())
  let okKeys = $state(new Set<number>())
  let badKeys = $state(new Set<number>())
  let last = $state<QuizItem | null>(null)

  function selectWord(item: QuizItem | null) {
    if (!item || okIds.has(item.id)) return
    selWord = selWord === item.id ? null : item.id
    tryMatch()
  }

  function selectMeaning(card: MeaningCard | null) {
    if (!card || okKeys.has(card.key)) return
    selMeaning = selMeaning === card.key ? null : card.key
    tryMatch()
  }

  function tryMatch() {
    if (selWord === null || selMeaning === null) return
    const li = board.left.findIndex((w) => w?.id === selWord)
    const ri = board.right.findIndex((c) => c?.key === selMeaning)
    selWord = selMeaning = null
    // The selection went stale (e.g. a decoy was swapped out); just drop it.
    if (li < 0 || ri < 0) return
    const word = board.left[li]!
    const card = board.right[ri]!

    if (card.item.id === word.id) {
      tracker.record(word, word.meaning ?? '', true)
      last = word
      speakItem(word)
      okIds = new Set(okIds).add(word.id)
      okKeys = new Set(okKeys).add(card.key)
      setTimeout(() => {
        okIds.delete(word.id)
        okKeys.delete(card.key)
        okIds = new Set(okIds)
        okKeys = new Set(okKeys)
        board.replace(li, ri)
        if (opts.repeatMissed && missedIds.delete(word.id)) board.requeue(word)
        else done++
        if (board.finished) onfinish(tracker.result())
      }, 280)
    } else {
      tracker.record(word, card.item.meaning ?? '', false)
      missedIds.add(word.id)
      badIds = new Set(badIds).add(word.id)
      badKeys = new Set(badKeys).add(card.key)
      setTimeout(() => {
        badIds.delete(word.id)
        badKeys.delete(card.key)
        badIds = new Set(badIds)
        badKeys = new Set(badKeys)
      }, 450)
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if (e.key === 'Escape') return onquit()
    const l = LEFT_KEYS.indexOf(e.key)
    const r = RIGHT_KEYS.indexOf(e.key.toLowerCase())
    if (l >= 0 && l < board.left.length) selectWord(board.left[l])
    else if (r >= 0 && r < board.right.length) selectMeaning(board.right[r])
    else return
    e.preventDefault()
  }

  /** Shrink long words/phrases so cards keep a similar height. */
  function sizeFor(text: string) {
    const n = [...text].length
    if (n <= 4) return '1.7rem'
    if (n <= 8) return '1.35rem'
    return '1.1rem'
  }
</script>

<svelte:window {onkeydown} />

<div class="wrap">
  <div class="top">
    <button class="link" onclick={onquit}>← Quit</button>
    <span>{done} / {total}</span>
  </div>
  <div class="progress"><div style:width="{(done / total) * 100}%"></div></div>

  <div class="board" class:flip={opts.flip}>
    <div class="col words" role="group" aria-label="Japanese">
      {#each board.left as w, i (i)}
        {#if w}
          {#key w.id}
            <button
              class="card word" in:fade={{ duration: 180 }}
              data-script={w.script}
              class:sel={selWord === w.id} class:ok={okIds.has(w.id)} class:bad={badIds.has(w.id)}
              onclick={() => selectWord(w)}
            >
              <kbd>{LEFT_KEYS[i]}</kbd>
              {#if showScriptLabel}<span class="tag"><ScriptTag script={w.script} /></span>{/if}
              <span class="jp-text" style:font-size={sizeFor(w.prompt)}><Prompt item={w} /></span>
            </button>
          {/key}
        {:else}
          <div class="card empty" aria-hidden="true"></div>
        {/if}
      {/each}
    </div>

    <div class="col meanings" role="group" aria-label="English">
      {#each board.right as c, i (i)}
        {#if c}
          {#key c.key}
            <button
              class="card meaning" in:fade={{ duration: 180 }}
              class:sel={selMeaning === c.key} class:ok={okKeys.has(c.key)} class:bad={badKeys.has(c.key)}
              onclick={() => selectMeaning(c)}
            >
              <kbd>{RIGHT_KEYS[i]}</kbd>
              <span>{c.item.meaning}</span>
            </button>
          {/key}
        {:else}
          <div class="card empty" aria-hidden="true"></div>
        {/if}
      {/each}
    </div>
  </div>

  <div class="last" aria-live="polite">
    {#if last}
      {#key last.id}
        <div class="reveal" in:fade={{ duration: 150 }}>
          <span class="jp big" data-script={last.script}>{last.prompt}</span>
          {#if last.reading}<span class="jp">{last.reading}</span>{/if}
          <span class="romaji">{answerLabel(last)}</span>
          <span class="muted">{last.meaning}</span>
          {#if speechSupported}
            <button class="link say" onclick={() => speakItem(last!, true)} aria-label="Say it again" title="Say it again">🔊</button>
          {/if}
        </div>
      {/key}
    {:else}
      <span class="muted">Pick a word and its meaning, in either order.</span>
    {/if}
  </div>

  <div class="score">
    <span class="ok-t">✓ {tracker.firstTryCorrect}</span>
    <span class="bad-t">✗ {tracker.misses}</span>
  </div>
  <p class="hint">Click, or use <kbd>1</kbd>–<kbd>5</kbd> for words and <kbd>A</kbd>–<kbd>J</kbd> for meanings. Esc to quit.</p>
</div>

<style>
  .wrap { max-width: 860px; margin: 0 auto; }
  .top { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 0.9rem; }
  .progress { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; margin: 10px 0 20px; }
  .progress > div { height: 100%; background: var(--accent); transition: width 0.15s; }

  .board { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: start; }
  .board.flip .words { order: 2; }
  .col { display: flex; flex-direction: column; gap: 8px; min-width: 0; }

  .card {
    position: relative; min-height: 64px; width: 100%;
    display: flex; align-items: center; justify-content: center; text-align: center;
    padding: 8px 26px; border-radius: 12px; border: 2px solid var(--line);
    background: var(--card); color: var(--fg); font: inherit; cursor: pointer;
    overflow-wrap: anywhere;
    transition: border-color 0.12s, background-color 0.12s, transform 0.12s;
  }
  .card:hover { border-color: var(--muted); }
  .word { border-left: 4px solid var(--script-color); font-weight: 700; line-height: 1.6; }
  .meaning { font-size: 0.98rem; line-height: 1.3; }
  .card.sel { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--card)); }
  .card.ok { border-color: var(--ok); background: color-mix(in srgb, var(--ok) 16%, var(--card)); cursor: default; }
  .card.bad { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 14%, var(--card)); animation: shake 0.3s; }
  .card.empty { background: none; border-style: dashed; opacity: 0.4; cursor: default; }
  @keyframes shake {
    25% { transform: translateX(-4px); }
    75% { transform: translateX(4px); }
  }

  .card kbd { position: absolute; top: 6px; left: 8px; }
  .word .tag { position: absolute; top: 4px; right: 6px; font-size: 0.7rem; font-weight: 400; }
  kbd {
    font: inherit; font-size: 0.68rem; font-weight: 400; color: var(--muted); text-transform: uppercase;
    border: 1px solid var(--line); border-radius: 4px; padding: 0 4px; line-height: 1.4;
  }

  .last {
    min-height: 3.2rem; margin-top: 18px; display: flex; justify-content: center; align-items: center;
    background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; text-align: center;
  }
  .reveal { display: flex; flex-wrap: wrap; gap: 4px 14px; justify-content: center; align-items: baseline; }
  .big { font-size: 1.4rem; font-weight: 700; color: var(--script-color); }
  .romaji { font-weight: 600; }
  .say { font-size: 1rem; }
  .muted { color: var(--muted); }

  .score { display: flex; justify-content: center; gap: 18px; margin-top: 14px; font-weight: 600; }
  .ok-t { color: var(--ok); }
  .bad-t { color: var(--bad); }
  .hint { color: var(--muted); font-size: 0.85rem; margin-top: 12px; text-align: center; }

  @media (max-width: 560px) {
    .board { gap: 8px; }
    .card { padding: 8px 10px 8px 22px; min-height: 58px; }
    .meaning { font-size: 0.88rem; }
    .card kbd { display: none; }
    .card { padding-left: 10px; }
  }
</style>
