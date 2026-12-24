<script lang="ts">
  import { tick, untrack } from 'svelte'
  import Prompt from '../../components/Prompt.svelte'
  import WordHint from '../../components/WordHint.svelte'
  import { answerLabel, isCorrect, isPrefix, normalize, spaceIsText } from '../../lib/quiz/answer'
  import { shuffle } from '../../lib/quiz/shuffle'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import type { QuizItem, QuizResult } from '../../lib/quiz/types'
  import type { QuizModeProps } from '../types'
  import { isSlip } from './slips'
  import { accuracy, typedChars, wpm } from './stats'

  let { items, options, onfinish, onquit }: QuizModeProps = $props()

  /** Length of a timed run. */
  const TIME_LIMIT = 60_000

  /** `slip`: wrong, but only by a slip of the fingers. It costs speed, not the word's schedule. */
  interface Slot { item: QuizItem; typed: string; state: 'pending' | 'ok' | 'bad' | 'slip' }

  // A run is fixed at mount time; App remounts this component for each new run.
  const run = untrack(() => ({ items, timed: options.timed, showMeaning: options.showMeaning }))
  /** Untimed: every word once. Timed: reshuffled laps of the pool, topped up as you go. */
  let slots = $state<Slot[]>(toSlots(shuffle(run.items)))
  let index = $state(0)
  let input = $state('')
  let startedAt = $state<number | null>(null)
  let now = $state(performance.now())
  let endedAt = $state<number | null>(null)
  let keys = $state(0)
  let goodKeys = $state(0)
  let focused = $state(false)

  let inputEl: HTMLInputElement | undefined = $state()
  let boardEl: HTMLDivElement | undefined = $state()
  const wordEls: HTMLElement[] = $state([])

  function toSlots(list: QuizItem[]): Slot[] {
    return list.map((item) => ({ item, typed: '', state: 'pending' }))
  }

  const finished = $derived(endedAt !== null)
  const current = $derived(finished ? null : slots[index])
  /** The word before it, whose meaning may be shown by now. */
  const previous = $derived(finished ? null : slots[index - 1])
  /** How much of the input is still on track; only the characters after it are marked wrong. */
  const goodLen = $derived.by(() => {
    if (!current) return 0
    for (let k = input.length; k > 0; k--) if (isPrefix(current.item, input.slice(0, k))) return k
    return 0
  })
  const elapsed = $derived(startedAt === null ? 0 : (endedAt ?? now) - startedAt)
  const done = $derived(slots.slice(0, index).map((s) => ({ typed: normalize(s.typed), correct: s.state === 'ok' })))
  const liveWpm = $derived(Math.round(wpm(typedChars(done), elapsed)))
  const rawWpm = $derived(Math.round(wpm(typedChars(done, true), elapsed)))
  const acc = $derived(Math.round(accuracy(goodKeys, keys)))
  const correctWords = $derived(done.filter((w) => w.correct).length)
  /** Untimed runs show everything; timed ones only a little past the current word. */
  const visible = $derived(finished ? slots.slice(0, index) : run.timed ? slots.slice(0, index + 60) : slots)

  $effect(() => inputEl?.focus())

  // Clock: drives the live numbers and ends timed runs.
  $effect(() => {
    if (startedAt === null || finished) return
    const id = setInterval(() => {
      now = performance.now()
      if (run.timed && now - startedAt! >= TIME_LIMIT) finish()
    }, 100)
    return () => clearInterval(id)
  })

  // Keep the current word on the second visible line, monkeytype style.
  $effect(() => {
    const el = wordEls[index]
    if (!el || !boardEl || finished) return
    boardEl.scrollTop = Math.max(0, el.offsetTop - el.offsetHeight - 8)
  })

  function oninput(e: Event) {
    if (finished) return
    const el = e.currentTarget as HTMLInputElement
    read(el, e as InputEvent)
    // Phone keyboards insert a word and its space in one go. `input` is then empty before and after,
    // so nothing would clear the box, and this word would be taken for the next one too.
    if (el.value !== input) el.value = input
  }

  function read(el: HTMLInputElement, ie: InputEvent) {
    startedAt ??= performance.now()
    input = el.value.replace(/^\s+/, '').replace(/\s{2,}/g, ' ')
    const item = slots[index].item
    // Space (or a mobile keyboard's word break) ends the word. In multi-word answers (sentences)
    // it only does once the answer is complete; until then it's part of the answer.
    const space = input.search(/\s/)
    if (space >= 0) {
      const before = input.trimEnd()
      if (!item.spaced) {
        input = input.slice(0, space)
        return submit()
      }
      if (!spaceIsText(item, before)) {
        input = before
        return submit()
      }
    }
    if (ie.inputType?.startsWith('insert')) {
      keys++
      if (isPrefix(slots[index].item, input)) goodKeys++
    }
  }

  function submit() {
    if (finished || !normalize(input)) return
    const slot = slots[index]
    const ok = isCorrect(slot.item, input)
    slot.typed = input
    slot.state = ok ? 'ok' : isSlip(slot.item, input) ? 'slip' : 'bad'
    input = ''
    index++
    if (run.timed && slots.length - index < 40) slots.push(...toSlots(shuffle(run.items)))
    if (index >= slots.length) finish()
  }

  /** Backspace on an empty word reopens the previous one if it was wrong. Fixed, it counts as right. */
  function back() {
    const prev = slots[index - 1]
    if (!prev || prev.state === 'ok') return
    index--
    input = prev.typed
    prev.state = 'pending'
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') return onquit()
    if (finished) return
    if (e.key === 'Enter') {
      e.preventDefault()
      submit()
    } else if (e.key === 'Backspace' && input === '') {
      e.preventDefault()
      back()
    }
  }

  function finish() {
    if (finished) return
    endedAt = performance.now()
    inputEl?.blur()
    // Only now, as until here a mistake could still be fixed. Counts the words you reached, minus slips.
    const tracker = new ResultTracker(run.items)
    for (const s of slots.slice(0, index)) if (s.state !== 'slip') tracker.record(s.item, normalize(s.typed), s.state === 'ok')
    const r = tracker.result()
    const result: QuizResult = { items: r.items.filter((i) => i.attempts.length), typing: { wpm: liveWpm, accuracy: acc, ms: elapsed } }
    onfinish(result)
  }

  async function focusInput() {
    await tick()
    inputEl?.focus()
  }

  /** m:ss; rounds up for the countdown so it reads 0:01 until time is really out. */
  const fmt = (ms: number, up = false) => {
    const s = Math.max(0, (up ? Math.ceil : Math.floor)(ms / 1000))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
</script>

<div class="bar">
  <button class="link" onclick={onquit}>← {finished ? 'Back' : 'Quit'}</button>
  <span class="timer">{run.timed ? fmt(TIME_LIMIT - elapsed, true) : fmt(elapsed)}</span>
  {#if !run.timed}<span class="muted">{index} / {slots.length}</span>{/if}
  <span class="spacer"></span>
  <span><strong>{liveWpm}</strong> <span class="muted">wpm</span></span>
  <span><strong>{acc}%</strong> <span class="muted">acc</span></span>
  {#if !finished && startedAt !== null}
    <button class="btn small" onclick={finish}>Finish</button>
  {/if}
</div>

{#if finished}
  <div class="stats">
    <div><span class="big">{liveWpm}</span><span class="muted">wpm</span></div>
    <div><span class="big">{acc}%</span><span class="muted">accuracy</span></div>
    <div><span class="big">{rawWpm}</span><span class="muted">raw wpm</span></div>
    <div><span class="big">{correctWords}/{index}</span><span class="muted">words</span></div>
    <div><span class="big">{(elapsed / 1000).toFixed(1)}s</span><span class="muted">time</span></div>
  </div>
{/if}

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="board" class:done={finished} class:blurred={!focused && !finished} bind:this={boardEl} onclick={focusInput}>
  {#each visible as slot, i (i)}
    <span class="word {slot.state}" class:current={i === index && !finished} bind:this={wordEls[i]}
      title={slot.state === 'bad' || slot.state === 'slip' ? answerLabel(slot.item) : undefined}>
      <span class="jp-word"><Prompt item={slot.item} /></span>
      <span class="typed">
        {#if i === index && !finished}{input.slice(0, goodLen)}<span class="wrong">{input.slice(goodLen)}</span><span class="caret"></span>{:else}{slot.typed}{/if}
      </span>
      {#if finished && slot.state !== 'ok'}<span class="expected">{slot.item.answers[0]}</span>{/if}
    </span>
  {/each}
  {#if !focused && !finished}<div class="focus-hint">Click here or press any key to type</div>{/if}
</div>

{#if current?.item.shared}
  <p class="below"><WordHint item={current.item} asks="reading" /></p>
{/if}
{#if run.showMeaning && previous?.item.meaning}
  <p class="below"><span class="jp">{previous.item.prompt}</span> {previous.item.meaning}</p>
{/if}

<input
  class="sink"
  bind:this={inputEl}
  value={input}
  {oninput}
  {onkeydown}
  onfocus={() => (focused = true)}
  onblur={() => (focused = false)}
  autocomplete="off"
  autocapitalize="off"
  spellcheck="false"
  aria-label="Type the romaji"
/>

<svelte:window
  onkeydown={(e) => {
    // Any key while unfocused brings the typing box back.
    if (!finished && !focused && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) inputEl?.focus()
  }}
/>

<p class="hint">
  Type the romaji, Space to move on (in sentences, Space moves on once the sentence is complete; Enter
  gives up on it). Backspace on an empty word goes back to fix a mistake, which then counts as right. A word you
  break off by accident is a slip: it costs speed but doesn't count as missed. Esc quits.
  {run.timed ? 'The clock starts on your first key.' : ''}
</p>

<style>
  .bar {
    display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
    padding: 10px 0; margin-bottom: 16px; border-bottom: 1px solid var(--line);
  }
  .timer { font-size: 1.3rem; font-weight: 700; color: var(--accent); font-variant-numeric: tabular-nums; }
  .spacer { flex: 1; }
  .muted { color: var(--muted); }
  .bar strong { font-variant-numeric: tabular-nums; }

  .stats { display: flex; flex-wrap: wrap; justify-content: center; gap: 28px; margin: 4px 0 20px; }
  .stats > div { display: flex; flex-direction: column; align-items: center; }
  .big { font-size: 2rem; font-weight: 700; color: var(--accent); font-variant-numeric: tabular-nums; }

  .board {
    --row: 5.2rem;
    --gap: 8px;
    position: relative;
    display: flex; flex-wrap: wrap; align-content: flex-start; gap: var(--gap) 14px;
    height: calc(var(--row) * 3 + var(--gap) * 2); overflow: hidden;
    scroll-behavior: smooth; cursor: text; padding: 0 4px;
  }
  .board.done { height: auto; overflow: visible; cursor: default; }
  .board.blurred .word { filter: blur(3px); opacity: 0.5; }
  .focus-hint {
    position: absolute; inset: 0; display: grid; place-items: center;
    font-weight: 600; color: var(--fg); pointer-events: none;
  }

  .word {
    height: var(--row); max-width: 100%; overflow: hidden;
    display: flex; flex-direction: column; align-items: center; justify-content: flex-end;
    padding: 0 6px 4px; border-radius: 8px; border-bottom: 3px solid transparent;
  }
  .board.done .word { height: auto; justify-content: flex-start; }
  .jp-word { font-size: 1.7rem; line-height: 1.6; white-space: nowrap; }
  .typed { min-height: 1.3em; font-size: 0.95rem; font-family: ui-monospace, monospace; white-space: pre; }
  .expected { font-size: 0.8rem; font-family: ui-monospace, monospace; color: var(--muted); }

  .word.current { background: var(--chip); border-bottom-color: var(--accent); }
  .word.current .typed { color: var(--fg); }
  .word.current .wrong { color: var(--bad); text-decoration: underline wavy; text-underline-offset: 3px; }
  .word.ok .jp-word { opacity: 0.55; }
  .word.ok .typed { color: var(--ok); }
  .word.bad .jp-word { color: var(--bad); }
  .word.bad .typed { color: var(--bad); text-decoration: line-through; }

  .word.slip .jp-word, .word.slip .typed { color: var(--warn); }
  .word.slip .typed { text-decoration: line-through; }

  .caret {
    display: inline-block; width: 2px; height: 1.1em; margin-left: 1px; vertical-align: text-bottom;
    background: var(--accent); animation: blink 1s steps(1) infinite;
  }
  @keyframes blink { 50% { opacity: 0; } }

  .below { text-align: center; color: var(--muted); margin: 12px 0 0; }
  /* Off-screen but focusable, so phones still open their keyboard. */
  .sink { position: fixed; left: 0; bottom: 0; width: 1px; height: 1px; opacity: 0; border: 0; padding: 0; }
  .hint { color: var(--muted); font-size: 0.85rem; text-align: center; margin-top: 16px; }
</style>
