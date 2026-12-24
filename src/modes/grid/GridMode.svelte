<script lang="ts">
  import { untrack } from 'svelte'
  import AnswerDiff from '../../components/AnswerDiff.svelte'
  import Prompt from '../../components/Prompt.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import { answerLabel, isCorrect, normalize } from '../../lib/quiz/answer'
  import { shuffle } from '../../lib/quiz/shuffle'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import { prepareItems, speakItem } from '../../lib/speech.svelte'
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
  const settled = $derived(cells.filter((c) => !isOpen(c)).length)

  $effect(() => inputs[0]?.focus())

  function reopen(i: number) {
    const c = cells[i]
    if (finished || !run.repeatMissed || c.state !== 'wrong') return
    c.state = 'retry'
    c.value = ''
  }

  function onfocus(i: number) {
    reopen(i)
    if (!finished) prepareItems([...cells.slice(i), ...cells.slice(0, i)].filter(isOpen).map((c) => c.item))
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

<!-- Once finished, the results above have the score and what to do next. -->
{#if !finished}
  <div class="bar">
    <button class="link" onclick={onquit}>← Quit</button>
    <span class="count">{settled} / {cells.length}</span>
    <span class="ok">✓ {tracker.firstTryCorrect}</span>
    <span class="bad">✗ {tracker.misses}</span>
    <span class="spacer"></span>
    <button class="btn small" onclick={finish}>Finish</button>
  </div>
{/if}

<div class="grid">
  {#each cells as cell, i (cell.item.id)}
    <label class="cell {cell.state}" data-script={cell.item.script}>
      {#if showScriptLabel}<span class="tag"><ScriptTag script={cell.item.script} /></span>{/if}
      <span class="kana"><Prompt item={cell.item} /></span>
      <input
        bind:this={inputs[i]}
        bind:value={cell.value}
        readonly={!isEditable(cell)}
        tabindex={!finished && isOpen(cell) ? 0 : -1}
        onfocus={() => onfocus(i)}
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
    </label>
  {/each}
</div>
{#if !finished}<p class="hint keys">Enter, Space or Tab moves on. Backspace in an empty box goes back.{run.repeatMissed ? ' Missed ones come back around until you get them.' : ''}</p>{/if}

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
    --soil-now: var(--soil); background: var(--card); border-radius: 16px; padding: 8px 0 0; overflow: hidden;
  }
  .tag { position: absolute; top: 3px; left: 4px; transform: scale(0.8); transform-origin: left top; }
  .kana { padding: 0 6px; font-size: 2.2rem; line-height: 1.2; white-space: nowrap; }
  input {
    /* The soil the kana stands in is where you type. */
    order: 1; margin-top: auto; width: 100%; min-height: 40px; text-align: center; font: inherit; padding: 4px;
    border: 0; background: var(--soil-now); color: var(--fg); outline: none;
  }
  input:focus { box-shadow: inset 0 0 0 3px var(--accent); border-radius: 0 0 16px 16px; }
  .expected { min-height: 1.1em; font-size: 0.75rem; font-weight: 600; color: var(--bad); }
  .correct { --soil-now: color-mix(in srgb, var(--ok) 38%, var(--card)); }
  .wrong { --soil-now: color-mix(in srgb, var(--bad) 38%, var(--card)); }
  .wrong input { text-decoration: line-through; }
  .retry { --soil-now: color-mix(in srgb, var(--bad) 22%, var(--card)); }
  .corrected { --soil-now: color-mix(in srgb, var(--warn) 38%, var(--card)); }
  .skipped { opacity: 0.75; }
  .skipped .expected { color: var(--muted); }
  .hint { color: var(--muted); font-size: 0.85rem; text-align: center; margin-top: 16px; }
</style>
