<script lang="ts">
  import { tick, untrack } from 'svelte'
  import LastWord from '../../components/LastWord.svelte'
  import ScriptTag from '../../components/ScriptTag.svelte'
  import Scene from '../../garden/Scene.svelte'
  import { stageById } from '../../garden/plants'
  import MistakeNote from '../../components/MistakeNote.svelte'
  import Prompt from '../../components/Prompt.svelte'
  import { answerLabel } from '../../lib/quiz/answer'
  import { alsoFits, isWord } from '../../lib/quiz/produce'
  import { shuffle } from '../../lib/quiz/shuffle'
  import { ResultTracker } from '../../lib/quiz/tracker.svelte'
  import { prepareItems, speakItem } from '../../lib/speech.svelte'
  import type { QuizItem } from '../../lib/quiz/types'
  import type { VocabEntry } from '../../data/vocab/types'
  import { loadVocab } from '../../sources/vocab/load'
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
  /** Another word that fits the English too, so it's asked again. */
  let other = $state.raw<VocabEntry | null>(null)
  let inputEl: HTMLInputElement | undefined = $state()
  let dictionary: VocabEntry[] = []
  // Without it, a second word for the same English counts as wrong, which “I was right” can undo.
  loadVocab().then((d) => (dictionary = d), () => {})

  $effect(() => inputEl?.focus())
  $effect(() => {
    if (current) prepareItems([current, ...queue])
  })

  async function advance() {
    input = ''
    missed = false
    other = null
    current = queue.shift() ?? null
    if (!current) return onfinish(tracker.result())
    await tick()
    inputEl?.focus()
  }

  /** The current word was right: show it below and move on. */
  function pass() {
    last = current
    done++
    return advance()
  }

  function submit() {
    if (!current || missed) return
    const given = input.trim()
    const right = isWord(current, given)
    if (!right) {
      const also = alsoFits(current, given, dictionary)
      if (also) {
        other = also
        input = ''
        return
      }
    }
    tracker.record(current, given, right)
    speakItem(current)
    if (right) return pass()
    missed = true
    other = null
    last = null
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

<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.isComposing && onquit()} />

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
      <div class="word">{current.meaning}</div>
      <p class="also" role="status">
        {#if other}
          <span class="jp" lang="ja">{other.text}{other.segments ? ` (${other.reading})` : ''}</span> fits too, but another word is meant.
          {#if current.context?.word}<br /><span class="jp" lang="ja">{current.context.before}<b>＿＿</b>{current.context.after}</span>{/if}
        {/if}
      </p>
      <input
        class="answer"
        bind:this={inputEl}
        bind:value={input}
        readonly={missed}
        {onkeydown}
        placeholder="in Japanese"
        aria-label="The word in Japanese: rōmaji, kana or kanji"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="go"
      />
      <div role="status">
        {#if missed}
          <p class="right"><Prompt item={current} /></p>
          <p class="reading">{#if current.reading}<span class="jp">{current.reading}</span>{/if} {answerLabel(current)}</p>
          <MistakeNote item={current} typed={input} />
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
    {#if !missed}<LastWord item={last} empty="The word shows up after your answer." />{/if}
      {#snippet ground()}
        <div class="score">
          <span class="ok">✓ {tracker.firstTryCorrect}</span>
          <span class="bad">✗ {tracker.misses}</span>
        </div>
        <p class="hint keys">Rōmaji, kana or kanji. Enter to check, and again to continue after a miss. If a miss was fair, choose “I was right”. Esc to quit.</p>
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
  .word { font-size: clamp(1.5rem, 5vw, 2.2rem); line-height: 1.5; font-weight: 500; overflow-wrap: anywhere; }
  .also { min-height: 1.5em; margin: 6px 0 0; color: var(--muted); }
  .answer {
    width: 100%; max-width: 380px; margin-top: 18px; font: inherit; font-size: 1.3rem; text-align: center;
    padding: 10px; border: 0; border-bottom: 3px solid var(--line); border-radius: 0; background: none; color: var(--fg); outline: none;
  }
  .answer:focus { border-color: var(--accent); }
  .card.bad .answer { border-color: var(--bad); color: var(--bad); }
  .right { margin: 12px 0 0; font-size: 2rem; line-height: 1.6; font-weight: 600; }
  .reading { margin: 4px 0 0; color: var(--muted); }
  .actions { display: flex; justify-content: center; gap: 10px; margin-top: 14px; }
  .actions .btn { min-height: 44px; }
  .score { display: flex; justify-content: center; gap: 22px; font-weight: 700; font-size: 1.1rem; }
  .hint { font-size: 0.85rem; margin: 6px auto 0; max-width: 60ch; }
</style>
