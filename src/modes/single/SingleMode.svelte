<script lang="ts">
  import { tick, untrack } from 'svelte'
  import AnswerDiff from '../../components/AnswerDiff.svelte'
  import LastWord from '../../components/LastWord.svelte'
  import Prompt from '../../components/Prompt.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import WordHint from '../../components/WordHint.svelte'
  import { answerLabel, isCorrect, normalize, spaceIsText } from '../../lib/quiz/answer'
  import { shuffle } from '../../lib/quiz/shuffle'
  import { promptSize } from '../../lib/quiz/size'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import { speakItem } from '../../lib/speech.svelte'
  import type { QuizItem } from '../../lib/quiz/types'
  import type { QuizModeProps } from '../types'

  let { items, options, showScriptLabel, onfinish, onquit }: QuizModeProps = $props()

  // A run is fixed at mount time; App remounts this component for each new run.
  const runItems = untrack(() => items)
  const total = runItems.length
  const tracker = new ResultTracker(runItems)
  const hasMeanings = runItems.some((i) => i.meaning)
  const queue: QuizItem[] = shuffle(runItems)

  let current = $state<QuizItem | null>(queue.shift() ?? null)
  let input = $state('')
  let missed = $state(false)
  let done = $state(0)
  let last = $state<QuizItem | null>(null)
  let inputEl: HTMLInputElement | undefined = $state()

  $effect(() => inputEl?.focus())

  /** Longest text the box has to fit: what was typed, or the expected answer. */
  const answerLen = $derived(current ? Math.max(input.length, current.answers[0].length) : 0)
  /** Widen the card for long words/phrases so the prompt and answer stay readable. */
  const long = $derived(!!current && ([...current.prompt].length > 8 || answerLen > 16))

  async function advance() {
    input = ''
    missed = false
    current = queue.shift() ?? null
    if (!current) return onfinish(tracker.result())
    await tick()
    inputEl?.focus()
  }

  function submit() {
    if (!current) return
    if (missed) return advance()
    const given = normalize(input)
    speakItem(current)
    if (isCorrect(current, given)) {
      tracker.record(current, given, true)
      done++
      last = current
      return advance()
    }
    tracker.record(current, given, false)
    missed = true
    last = null
    if (options.repeatMissed) {
      // Bring it back a few cards later.
      const pos = Math.min(queue.length, 3 + Math.floor(Math.random() * 4))
      queue.splice(pos, 0, current)
    } else {
      done++
    }
  }

  function onkeydown(e: KeyboardEvent) {
    // In multi-word answers (sentences) Space is part of the answer until it's complete.
    if (e.key === ' ' && current && !missed && spaceIsText(current, input)) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!e.repeat) submit()
    } else if (e.key === 'Escape') {
      onquit()
    }
  }
</script>

<div class="wrap" class:long>
  <div class="top">
    <button class="link" onclick={onquit}>← Quit</button>
    <span>{done} / {total}</span>
  </div>
  <div class="progress"><div style:width="{(done / total) * 100}%"></div></div>

  {#if current}
    <div class="card" class:bad={missed} data-script={current.script}>
      <div class="tagline">
        {#if showScriptLabel}<ScriptTag script={current.script} />{/if}
      </div>
      <div class="kana" style:font-size={promptSize(current.prompt)}><Prompt item={current} /></div>
      <WordHint item={current} asks="reading" />
      <input
        class="answer"
        style:width="max(280px, {answerLen + 3}ch)"
        style:font-size="min(1.6rem, calc((100vw - 90px) / {((answerLen + 3) * 0.55).toFixed(2)}))"
        bind:this={inputEl}
        bind:value={input}
        readonly={missed}
        {onkeydown}
        placeholder="romaji"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
      />
      <div class="feedback">{missed ? answerLabel(current) : ''}</div>
      {#if missed && normalize(input)}<div class="diff"><AnswerDiff item={current} typed={input} /></div>{/if}
      {#if missed && current.meaning}<div class="meaning">{current.meaning}</div>{/if}
    </div>
    {#if hasMeanings && !missed}<LastWord item={last} empty="The meaning shows up after your answer." />{/if}
  {/if}

  <div class="score">
    <span class="ok">✓ {tracker.firstTryCorrect}</span>
    <span class="bad">✗ {tracker.misses}</span>
  </div>
  <p class="hint">Enter or Space to submit (in sentences Space types a space until the sentence is complete). After a miss, press it again to continue.</p>
</div>

<style>
  .wrap { max-width: 520px; margin: 0 auto; text-align: center; transition: max-width 0.15s; }
  .wrap.long { max-width: 960px; }
  .top { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 0.9rem; }
  .progress { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; margin: 10px 0 24px; }
  .progress > div { height: 100%; background: var(--accent); transition: width 0.15s; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 20px 16px 24px; }
  .tagline { min-height: 1.2rem; }
  .kana { line-height: 1.5; font-weight: 700; overflow-wrap: anywhere; }
  .meaning { color: var(--muted); margin-top: 8px; }
  .answer {
    max-width: 100%; margin-top: 18px; font-size: 1.6rem; text-align: center;
    padding: 10px; border-radius: 10px; border: 2px solid var(--line); background: var(--bg); color: var(--fg); outline: none;
  }
  .answer:focus { border-color: var(--accent); }
  .card.bad .answer { border-color: var(--bad); color: var(--bad); }
  .feedback { min-height: 1.6em; margin-top: 10px; font-weight: 600; color: var(--bad); }
  .diff { margin-top: 8px; }
  .score { display: flex; justify-content: center; gap: 18px; margin-top: 14px; font-weight: 600; }
  .ok { color: var(--ok); }
  .bad { color: var(--bad); }
  .hint { color: var(--muted); font-size: 0.85rem; margin-top: 16px; }
</style>
