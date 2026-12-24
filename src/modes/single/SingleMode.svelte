<script lang="ts">
  import { tick, untrack } from 'svelte'
  import AnswerDiff from '../../components/AnswerDiff.svelte'
  import LastWord from '../../components/LastWord.svelte'
  import MistakeNote from '../../components/MistakeNote.svelte'
  import Prompt from '../../components/Prompt.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import Scene from '../../garden/Scene.svelte'
  import { stageById } from '../../garden/plants'
  import WordHint from '../../components/WordHint.svelte'
  import { answerLabel, isCorrect, normalize, spaceIsText } from '../../lib/quiz/answer'
  import { shuffle } from '../../lib/quiz/shuffle'
  import { promptSize } from '../../lib/quiz/size'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import { prepareItems, speakItem } from '../../lib/speech.svelte'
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
  $effect(() => {
    if (current) prepareItems([current, ...queue])
  })

  /** Longest text the box has to fit: what was typed, or the expected answer. */
  const answerLen = $derived(current ? Math.max(input.length, current.answers[0].length) : 0)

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

<div class="wrap">
  <div class="top">
    <button class="link" onclick={onquit}>← Quit</button>
    <span>{done} / {total}</span>
  </div>
  <div class="progress"><div style:width="{(done / total) * 100}%"></div></div>

  {#if current}
    <Scene stage={stageById(current.id)} name={current.prompt} thirsty={missed}>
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
        enterkeyhint="go"
      />
      <div role="status">{#if missed}<p class="feedback">Correct: <strong>{answerLabel(current)}</strong></p>{/if}</div>
      {#if missed && normalize(input)}<div class="diff"><AnswerDiff item={current} typed={input} /></div>{/if}
      {#if missed && normalize(input)}<MistakeNote item={current} typed={input} />{/if}
      {#if missed && current.meaning}<div class="meaning">{current.meaning}</div>{/if}
      <!-- Pressing it leaves the focus where it is, so a phone keeps its keyboard open. -->
      <button class="btn small act" class:ghost={!missed && !input.trim()} onmousedown={(e) => e.preventDefault()} onclick={submit}>{missed ? 'Next' : input.trim() ? 'Check' : "I don't know"}</button>
    </div>
    {#if hasMeanings && !missed}<LastWord item={last} empty="The meaning shows up after your answer." />{/if}
      {#snippet ground()}
        <div class="score">
          <span class="ok">✓ {tracker.firstTryCorrect}</span>
          <span class="bad">✗ {tracker.misses}</span>
        </div>
        <p class="hint keys">Enter or Space to submit (in sentences Space types a space until the sentence is complete). After a miss, press it again to continue.</p>
      {/snippet}
    </Scene>
  {/if}
</div>

<style>
  .wrap { flex: 1; display: flex; flex-direction: column; text-align: center; }
  .top { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 0.9rem; }
  .progress { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; margin: 10px 0 12px; }
  .progress > div { height: 100%; background: var(--accent); transition: width 0.15s; }
  .tagline { min-height: 1.2rem; }
  .kana { line-height: 1.5; font-weight: 500; overflow-wrap: anywhere; }
  .meaning { color: var(--muted); margin-top: 8px; }
  .answer {
    max-width: 100%; margin-top: 18px; font-family: inherit; font-size: 1.6rem; text-align: center;
    padding: 10px; border: 0; border-bottom: 3px solid var(--line); border-radius: 0; background: none; color: var(--fg); outline: none;
  }
  .answer:focus { border-color: var(--accent); }
  .card.bad .answer { border-color: var(--bad); color: var(--bad); }
  .feedback { margin: 10px 0 0; }
  .feedback strong { font-size: 1.5rem; }
  .act { min-height: 44px; margin-top: 14px; }
  .diff { margin-top: 8px; }
  .score { display: flex; justify-content: center; gap: 22px; font-weight: 700; font-size: 1.1rem; }
  .hint { font-size: 0.85rem; margin: 6px auto 0; max-width: 60ch; }
</style>
