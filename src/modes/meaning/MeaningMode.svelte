<script lang="ts">
  import { tick, untrack } from 'svelte'
  import LastWord from '../../components/LastWord.svelte'
  import MistakeNote from '../../components/MistakeNote.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import Scene from '../../garden/Scene.svelte'
  import { stageById } from '../../garden/plants'
  import WordHint from '../../components/WordHint.svelte'
  import { answerLabel } from '../../lib/quiz/answer'
  import { gradeMeaning } from '../../lib/quiz/meaning'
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
  const queue: QuizItem[] = shuffle(runItems)

  let current = $state<QuizItem | null>(queue.shift() ?? null)
  let input = $state('')
  let missed = $state(false)
  let done = $state(0)
  let last = $state<QuizItem | null>(null)
  let note = $state('')
  let inputEl: HTMLInputElement | undefined = $state()

  $effect(() => inputEl?.focus())
  $effect(() => {
    if (current) prepareItems([current, ...queue])
  })

  async function advance() {
    input = ''
    missed = false
    current = queue.shift() ?? null
    if (!current) return onfinish(tracker.result())
    await tick()
    inputEl?.focus()
  }

  /** The current word was right: show it below and move on. */
  function pass(why = '') {
    last = current
    note = why
    done++
    return advance()
  }

  function submit() {
    if (!current || missed) return
    const given = input.trim()
    const grade = gradeMeaning(current.meaning, given)
    tracker.record(current, given, grade !== 'wrong')
    speakItem(current)
    if (grade === 'wrong') {
      missed = true
      last = null
    } else return pass(grade === 'typo' ? `you typed “${given}”` : '')
  }

  function next() {
    if (!current || !missed) return
    // Bring it back a few cards later.
    if (options.repeatMissed) queue.splice(Math.min(queue.length, 3 + Math.floor(Math.random() * 4)), 0, current)
    else done++
    return advance()
  }

  function wasRight() {
    if (!current || !missed) return
    tracker.takeBack(current)
    return pass()
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing) return
    e.preventDefault()
    if (e.repeat) return
    if (missed) next()
    else submit()
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onquit()} />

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
      <!-- Never with furigana: the reading comes with the answer. -->
      <div class="word jp" style:font-size={promptSize(current.prompt)}>{current.prompt}</div>
      <WordHint item={current} asks="meaning" />
      <input
        class="answer"
        bind:this={inputEl}
        bind:value={input}
        readonly={missed}
        {onkeydown}
        placeholder="in English"
        aria-label="Meaning in English"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="go"
      />
      <div role="status">
        {#if missed}
          <p class="meaning">{current.meaning}</p>
          <p class="reading">{#if current.reading}<span class="jp">{current.reading}</span>{/if} {answerLabel(current)}</p>
          <MistakeNote item={current} typed={input} english />
        {/if}
      </div>
      <!-- Pressing one leaves the focus where it is, so a phone keeps its keyboard open. -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="actions" onmousedown={(e) => e.preventDefault()}>
        {#if missed}
          {#if input.trim()}<button class="btn small ghost" onclick={wasRight}>I was right</button>{/if}
          <button class="btn small" onclick={next}>Next</button>
        {:else}
          <button class="btn small" class:ghost={!input.trim()} onclick={submit}>{input.trim() ? 'Check' : "I don't know"}</button>
        {/if}
      </div>
    </div>
    {#if !missed}<LastWord item={last} {note} empty="The reading and full meaning show up after your answer." />{/if}
      {#snippet ground()}
        <div class="score">
          <span class="ok">✓ {tracker.firstTryCorrect}</span>
          <span class="bad">✗ {tracker.misses}</span>
        </div>
        <p class="hint keys">One meaning is enough. Enter to check, and again to continue after a miss. If a miss was fair, choose “I was right”. Esc to quit.</p>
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
  .word { line-height: 1.5; font-weight: 500; overflow-wrap: anywhere; }
  .answer {
    width: 100%; max-width: 380px; margin-top: 18px; font: inherit; font-size: 1.3rem; text-align: center;
    padding: 10px; border: 0; border-bottom: 3px solid var(--line); border-radius: 0; background: none; color: var(--fg); outline: none;
  }
  .answer:focus { border-color: var(--accent); }
  .card.bad .answer { border-color: var(--bad); color: var(--bad); }
  .meaning { margin: 12px 0 0; font-size: 1.15rem; font-weight: 600; }
  .reading { margin: 4px 0 0; color: var(--muted); }
  .actions { display: flex; justify-content: center; gap: 10px; margin-top: 14px; }
  .actions .btn { min-height: 44px; }
  .score { display: flex; justify-content: center; gap: 22px; font-weight: 700; font-size: 1.1rem; }
  .hint { font-size: 0.85rem; margin: 6px auto 0; max-width: 60ch; }
</style>
