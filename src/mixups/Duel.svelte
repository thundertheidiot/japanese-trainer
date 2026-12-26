<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { skillId } from '../../server/schedule'
  import type { StudyEvent } from '../../server/types'
  import Prompt from '../components/Prompt.svelte'
  import { recordAnswer } from '../lib/history.svelte'
  import { queueRound } from '../lib/outbox.svelte'
  import { parseFurigana } from '../lib/japanese/furigana'
  import { duelSentences, server, syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { prepareItems, speakItem } from '../lib/speech.svelte'
  import { freshNeeded, makeDuel, optionText, sameSpelling, withFresh } from './duel'
  import SentenceText from './SentenceText.svelte'
  import { isKana, parseSentence, type Sentence, type Word } from './words'

  let { a, b, back = 'Back to the map', onanswer, onclose, onfinish }: {
    a: Word
    b: Word
    /** Where closing it leads. */
    back?: string
    /** Called with each answer that was recorded. */
    onanswer?: (e: Omit<StudyEvent, 'uid'>) => void
    onclose: () => void
    /** Called after the last question, when something else leads on from here. */
    onfinish?: () => void
  } = $props()

  /** Long enough to see that it was right. */
  const PAUSE = 700

  const kana = $derived(isKana(a))
  // A duel is fixed at mount time.
  let questions = $state.raw(untrack(() => makeDuel(a, b)))
  let index = $state(0)
  // Raw: a proxy would never equal the word it stands for.
  let picked = $state.raw<Word | null>(null)
  let score = $state(0)
  let startedAt = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  onDestroy(() => {
    closed = true
    clearTimeout(timer)
  })

  /** Has new sentences written meanwhile. Without an AI, or if it fails, the duel goes on with the cards' own. */
  async function freshen() {
    const asked = questions
    const count = freshNeeded(asked)
    if (!server.ai || !count) return
    const words = [a, b].map((w) => ({ id: w.id, text: w.prompt, reading: w.reading ?? w.prompt, meaning: w.meaning ?? '' }))
    const written = await duelSentences({ words, count }).catch(() => [])
    // Another duel may have begun meanwhile.
    if (closed || questions !== asked) return
    const fresh = written.flatMap((s) => {
      const sentence = parseSentence(s.ja, s.en, parseFurigana)
      return sentence ? [{ wordId: s.wordId, sentence }] : []
    })
    // The question on screen stays as it is.
    questions = withFresh(asked, index + 1, fresh)
  }
  untrack(() => void freshen())

  const q = $derived(questions[index])
  const done = $derived(index >= questions.length)
  /** Readings tell most pairs apart by themselves, so before you answer they only show if you ask for them. */
  const readings = $derived(!!picked || settings.mixups.furigana)
  const shown = (w: Word): Word => (readings ? w : { ...w, segments: undefined })
  const missed = $derived(!!picked && picked !== q?.target)

  $effect(() => prepareItems(questions.slice(index).map((x) => x.target)))

  function pick(w: Word) {
    if (done || picked) return
    picked = w
    const { target, other, kind } = q
    const correct = w === target
    if (correct) score++
    if (settings.trackProgress) {
      const id = skillId(target.id, kana ? 'reading' : 'meaning')
      const answer = { at: Date.now(), mode: 'duel', wrong: correct ? [] : [optionText(kind, w)], against: other.id }
      recordAnswer({ ...target, id }, correct, { ...answer, now: answer.at })
      onanswer?.({ ...answer, itemId: id, prompt: target.prompt, reading: target.reading, meaning: target.meaning, correct })
    }
    speakItem(target)
    if (correct) timer = setTimeout(next, PAUSE)
  }

  function next() {
    clearTimeout(timer)
    picked = null
    index++
    if (index < questions.length) return
    onfinish?.()
    if (!settings.trackProgress) return
    const now = Date.now()
    queueRound({ at: now, mode: 'duel', source: 'mixups', items: questions.length, correct: score, seconds: Math.round((now - startedAt) / 100) / 10 })
    void syncHistory()
  }

  function again() {
    questions = makeDuel(a, b)
    index = 0
    score = 0
    startedAt = Date.now()
    void freshen()
  }

  function close() {
    // Answers of a duel left early count too.
    void syncHistory()
    onclose()
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if (e.key === 'Escape') return close()
    const i = ['1', '2'].indexOf(e.key)
    if (i < 0 || done) return
    e.preventDefault()
    pick(q.options[i])
  }

  const focus = (el: HTMLElement) => el.focus()
</script>

<svelte:window {onkeydown} />

{#snippet card(w: Word, sentence: Sentence | undefined = w.sentence)}
  <div class="side" class:right={w === q?.target}>
    <p class="word"><Prompt item={w} /></p>
    <p>{kana ? w.answers[0] : w.meaning}</p>
    {#if sentence}
      <p class="example"><SentenceText {sentence} /></p>
      <p class="muted">{sentence.en}</p>
    {/if}
  </div>
{/snippet}

{#if done}
  <h2 tabindex="-1" {@attach (el) => { if (!onfinish) focus(el) }}>{score} of {questions.length} right</h2>
  <div class="both">{@render card(a)}{@render card(b)}</div>
  <div class="actions">
    <button class="btn" class:ghost={!!onfinish} onclick={again}>Again</button>
    {#if !onfinish}<button class="btn ghost" onclick={close}>{back}</button>{/if}
  </div>
{:else}
  <div class="top">
    <span>{index + 1} / {questions.length}</span>
    {#if !kana}<label><input type="checkbox" bind:checked={settings.mixups.furigana} /> Furigana</label>{/if}
    <button class="link" onclick={close}>Quit</button>
  </div>
  {#key q}
    <div class="question" tabindex="-1" use:focus>
      {#if q.kind === 'word'}
        <p class="ask">Which one is this?</p>
        <p class="en">{kana ? q.target.answers[0] : q.target.meaning}</p>
      {:else}
        <p class="ask">{kana ? 'How is this read?' : q.sentence ? 'What does the marked word mean?' : 'What does this mean?'}</p>
        {#if q.sentence}
          {#if !q.sentence.parts.some((p) => p.hit)}<p class="word"><Prompt item={shown(q.target)} /></p>{/if}
          <!-- With one spelling and two readings, the reading would give it away, asked for or not. -->
          <p class="sentence"><SentenceText sentence={q.sentence} furigana={readings} hideReading={!picked && sameSpelling(a, b)} /></p>
        {:else}
          <p class="big"><Prompt item={shown(q.target)} /></p>
        {/if}
      {/if}
    </div>
    <div class="options">
      {#each q.options as w, i (w.id)}
        <button class="option" class:jp={q.kind === 'word'} class:ok={picked && w === q.target} class:bad={picked === w && missed} disabled={!!picked} onclick={() => pick(w)}>
          <kbd aria-hidden="true">{i + 1}</kbd>
          {#if q.kind === 'word'}<Prompt item={shown(w)} />{:else}{optionText(q.kind, w)}{/if}
        </button>
      {/each}
    </div>
  {/key}
  <p class="verdict" class:miss={missed} role="status">{picked ? (missed ? 'Not quite' : 'Right') : ''}</p>
  {#if missed}
    <!-- The one that was asked about, to see what it meant. -->
    <div class="both">{@render card(q.target, q.sentence)}{@render card(q.other)}</div>
    <div class="actions"><button class="btn" onclick={next} use:focus>{index + 1 < questions.length ? 'Next' : 'Finish'}</button></div>
  {/if}
{/if}

<style>
  .top label { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; cursor: pointer; }
  .top { display: flex; justify-content: space-between; align-items: center; color: var(--muted); margin-bottom: 8px; }
  .question {
    background: var(--card); border-radius: 20px; padding: 16px; min-height: 150px; text-align: center; outline: none;
    display: flex; flex-direction: column; justify-content: center;
  }
  .question p { margin: 0; }
  .question .ask { color: var(--muted); font-size: 0.9rem; margin-bottom: 8px; }
  .en { font-size: 1.4rem; overflow-wrap: anywhere; }
  .sentence { font-size: 1.6rem; line-height: 2; }
  .big { font-size: 3.4rem; line-height: 1.5; }
  .options { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  .option {
    position: relative; min-height: 84px; min-width: 0; padding: 14px 12px; border-radius: 16px; border: 0;
    background: var(--soil); color: var(--fg); font: inherit; font-size: 1.05rem; line-height: 1.35; cursor: pointer; overflow-wrap: anywhere;
  }
  .option.jp { font-family: var(--font-jp); font-size: 1.5rem; line-height: 1.8; }
  .option:hover:enabled { background: var(--soil-dark); }
  .option:disabled { cursor: default; }
  .option :global(rt) { color: inherit; }
  .option.ok { background: color-mix(in srgb, var(--ok) 38%, var(--card)); }
  .option.bad { background: color-mix(in srgb, var(--bad) 38%, var(--card)); }
  kbd {
    position: absolute; top: 8px; left: 14px; font: inherit; font-size: 0.85rem;
  }
  .verdict { min-height: 1.4em; margin: 10px 0; text-align: center; font-weight: 600; color: var(--ok); }
  .verdict.miss { color: var(--bad); }
  .both { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .side { min-width: 0; background: var(--card); border-radius: 20px; padding: 12px; overflow-wrap: anywhere; }
  .side.right { background: color-mix(in srgb, var(--ok) 20%, var(--card)); }
  .side p { margin: 0; }
  .word { font-size: 1.6rem; line-height: 1.7; }
  .side .example { margin-top: 8px; line-height: 1.9; }
  .muted { color: var(--muted); font-size: 0.9rem; }
  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 14px; }
  h2 { outline: none; }
</style>
