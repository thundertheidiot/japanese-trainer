<script lang="ts">
  import { untrack } from 'svelte'
  import AnswerDiff from '../../components/AnswerDiff.svelte'
  import Prompt from '../../components/Prompt.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import WordHint from '../../components/WordHint.svelte'
  import { answerLabel, isCorrect, normalize, spaceIsText } from '../../lib/quiz/answer'
  import { shuffle } from '../../lib/quiz/shuffle'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import { speakItem } from '../../lib/speech.svelte'
  import type { QuizItem } from '../../lib/quiz/types'
  import type { QuizModeProps } from '../types'

  let { items, options, showScriptLabel, onfinish, onquit }: QuizModeProps = $props()

  /**
   * pending   – not answered yet
   * correct   – right on the first try
   * wrong     – missed. With repeatMissed the answer stays hidden until the run ends and the
   *             cell reopens when revisited; otherwise the answer is shown straight away.
   * retry     – reopened after a miss; answer hidden again
   * corrected – right on a later attempt
   * skipped   – left empty when the run was finished early
   */
  type CellState = 'pending' | 'correct' | 'wrong' | 'retry' | 'corrected' | 'skipped'
  interface Cell { item: QuizItem; value: string; state: CellState }

  // A run is fixed at mount time; App remounts this component for each new run.
  const run = untrack(() => ({ items, shuffle: options.shuffle, repeatMissed: options.repeatMissed }))
  const tracker = new ResultTracker(run.items)
  let cells = $state<Cell[]>((run.shuffle ? shuffle(run.items) : run.items).map((item) => ({ item, value: '', state: 'pending' })))
  let finished = $state(false)
  const inputs: HTMLInputElement[] = []

  /** Can still be answered (now or after reopening). */
  const isOpen = (c: Cell) =>
    c.state === 'pending' || c.state === 'retry' || (run.repeatMissed && c.state === 'wrong')
  const isEditable = (c: Cell) => !finished && (c.state === 'pending' || c.state === 'retry')
  /** Hide corrections while misses are still being retried, so you have to recall them. */
  const showAnswer = (c: Cell) =>
    (c.state === 'wrong' || c.state === 'skipped') && (finished || !run.repeatMissed)
  /** The meaning waits for the answer, like corrections do. */
  const showMeaning = (c: Cell) => finished || !isOpen(c)
  /** Words and phrases need wider cells than single kana. */
  const wide = run.items.some((i) => [...i.prompt].length > 2 || i.meaning)
  /** Long phrases take two or three columns so the answer box fits the typed text. */
  function spanFor(c: Cell) {
    const n = Math.max(c.value.length, c.item.answers[0].length, [...c.item.prompt].length * 2)
    return n > 32 ? 3 : n > 16 ? 2 : undefined
  }
  const settled = $derived(cells.filter((c) => !isOpen(c)).length)

  $effect(() => inputs[0]?.focus())

  function reopen(i: number) {
    const c = cells[i]
    if (finished || !run.repeatMissed || c.state !== 'wrong') return
    c.state = 'retry'
    c.value = ''
  }

  function grade(i: number) {
    const c = cells[i]
    if (!isEditable(c)) return
    const given = normalize(c.value)
    if (!given) {
      if (c.state === 'retry') c.state = 'wrong' // left without answering: back to the queue
      return
    }
    const ok = isCorrect(c.item, given)
    c.state = ok ? (c.state === 'retry' ? 'corrected' : 'correct') : 'wrong'
    tracker.record(c.item, given, ok)
    if (ok) speakItem(c.item)
    if (!cells.some(isOpen)) finish()
  }

  /** Move forward, wrapping around, to the next cell that still needs an answer. */
  function focusNext(from: number) {
    for (let step = 1; step < cells.length; step++) {
      const j = (from + step) % cells.length
      if (isOpen(cells[j])) return inputs[j]?.focus()
    }
    // Only this cell is left: retry it in place.
    reopen(from)
  }

  function focusPrev(from: number) {
    for (let j = from - 1; j >= 0; j--) {
      if (isOpen(cells[j])) return inputs[j]?.focus()
    }
  }

  function onkeydown(i: number, e: KeyboardEvent) {
    // In multi-word answers (sentences) Space is part of the answer until it's complete.
    if (e.key === ' ' && isEditable(cells[i]) && spaceIsText(cells[i].item, cells[i].value)) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (e.repeat) return
      if (cells[i].state === 'wrong') return reopen(i)
      grade(i)
      if (!finished) focusNext(i)
    } else if (e.key === 'Backspace' && cells[i].value === '') {
      e.preventDefault()
      focusPrev(i)
    } else if (e.key === 'Escape') {
      onquit()
    }
  }

  function finish() {
    if (finished) return
    for (const c of cells) {
      if (c.state === 'pending') {
        c.state = 'skipped'
        tracker.record(c.item, '', false)
      } else if (c.state === 'retry') {
        c.state = 'wrong'
      }
    }
    finished = true
    ;(document.activeElement as HTMLElement | null)?.blur()
    onfinish(tracker.result())
  }
</script>

<div class="bar">
  <button class="link" onclick={onquit}>← {finished ? 'Back' : 'Quit'}</button>
  <span class="count">{settled} / {cells.length}</span>
  <span class="ok">✓ {tracker.firstTryCorrect}</span>
  <span class="bad">✗ {tracker.misses}</span>
  <span class="spacer"></span>
  {#if !finished}
    <button class="btn small" onclick={finish}>Finish</button>
  {/if}
</div>

<div class="grid" class:wide>
  {#each cells as cell, i (cell.item.id)}
    <label class="cell {cell.state}" data-script={cell.item.script} data-span={wide ? spanFor(cell) : undefined}>
      {#if showScriptLabel}<span class="tag"><ScriptTag script={cell.item.script} /></span>{/if}
      <span class="kana"><Prompt item={cell.item} /></span>
      {#if cell.item.shared}<span class="note"><WordHint item={cell.item} asks="reading" /></span>{/if}
      <input
        bind:this={inputs[i]}
        bind:value={cell.value}
        readonly={!isEditable(cell)}
        tabindex={!finished && isOpen(cell) ? 0 : -1}
        onfocus={() => reopen(i)}
        onkeydown={(e) => onkeydown(i, e)}
        onblur={() => grade(i)}
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-label="romaji for {cell.item.prompt}"
      />
      <span class="expected">{showAnswer(cell) ? answerLabel(cell.item) : ''}</span>
      {#if showAnswer(cell) && cell.state === 'wrong' && normalize(cell.value)}
        <AnswerDiff item={cell.item} typed={cell.value} compact />
      {/if}
      {#if cell.item.meaning}<span class="meaning" title={showMeaning(cell) ? cell.item.meaning : undefined}>{showMeaning(cell) ? cell.item.meaning : ''}</span>{/if}
    </label>
  {/each}
</div>
<p class="hint">Enter, Space or Tab moves on (in sentences Space types a space until the sentence is complete). Backspace in an empty box goes back.{run.repeatMissed ? ' Missed ones come back around until you get them.' : ''}</p>

<style>
  .bar {
    position: sticky; top: 0; z-index: 2;
    display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
    padding: 10px 0; margin-bottom: 12px; background: var(--bg); border-bottom: 1px solid var(--line);
    font-weight: 600;
  }
  .count { color: var(--muted); font-weight: 400; }
  .spacer { flex: 1; }
  .ok { color: var(--ok); }
  .bad { color: var(--bad); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
  .cell {
    position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px;
    background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 8px 6px 6px;
    border-top: 3px solid var(--script-color);
  }
  .tag { position: absolute; top: 3px; left: 4px; transform: scale(0.8); transform-origin: left top; }
  .kana { font-size: 2.2rem; line-height: 1.2; white-space: nowrap; }
  .grid.wide { grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); grid-auto-flow: dense; }
  /* Only span when the viewport has room for that many 190px columns. */
  @media (min-width: 440px) { .cell[data-span] { grid-column: span 2; } }
  @media (min-width: 640px) { .cell[data-span='3'] { grid-column: span 3; } }
  .grid.wide .kana { font-size: 1.35rem; line-height: 1.7; white-space: normal; text-align: center; word-break: keep-all; }
  .grid.wide input { margin-top: auto; }
  .note { font-size: 0.8rem; text-align: center; }
  .meaning {
    min-height: 2.5em;
    font-size: 0.75rem; color: var(--muted); text-align: center; line-height: 1.25;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  input {
    width: 100%; text-align: center; font-size: 1rem; padding: 4px; border-radius: 6px;
    border: 1px solid var(--line); background: var(--bg); color: var(--fg); outline: none;
  }
  input:focus { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent); }
  .expected { min-height: 1.1em; font-size: 0.75rem; font-weight: 600; color: var(--bad); }
  .correct { background: color-mix(in srgb, var(--ok) 12%, var(--card)); }
  .correct input { color: var(--ok); border-color: var(--ok); }
  .wrong { background: color-mix(in srgb, var(--bad) 12%, var(--card)); }
  .wrong input { color: var(--bad); border-color: var(--bad); text-decoration: line-through; }
  .retry input { border-color: var(--bad); }
  .corrected { background: color-mix(in srgb, var(--warn) 14%, var(--card)); }
  .corrected input { color: var(--warn); border-color: var(--warn); }
  .skipped { opacity: 0.75; }
  .skipped .expected { color: var(--muted); }
  .hint { color: var(--muted); font-size: 0.85rem; text-align: center; margin-top: 16px; }
</style>
