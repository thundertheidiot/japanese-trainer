<script lang="ts">
  import { grammarItemId, type GrammarQuestion } from '../../server/grammar'
  import { recordAnswer } from '../lib/history.svelte'
  import { queueRound } from '../lib/outbox.svelte'
  import { syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { pointOf } from './explain'

  /** Questions on the grammar of an episode, asked with its own lines where they allow it. */
  let { questions, ondone }: { questions: GrammarQuestion[]; ondone: () => void } = $props()

  const started = Date.now()
  let index = $state(0)
  let picked = $state('')
  let right = $state(0)

  const q = $derived(questions[index])
  const point = $derived(q && pointOf(q.id))

  function pick(option: string) {
    if (picked) return
    picked = option
    const correct = option === q.answer
    if (correct) right++
    if (settings.trackProgress)
      recordAnswer({ id: grammarItemId(q.id), prompt: point?.name ?? q.id, meaning: point?.short }, correct, { mode: 'story', wrong: correct ? [] : [option] })
  }

  function next() {
    index++
    picked = ''
    if (index < questions.length) return
    if (settings.trackProgress) {
      const now = Date.now()
      queueRound({ at: now, mode: 'story', source: 'story', items: questions.length, correct: right, seconds: Math.round((now - started) / 1000) })
      void syncHistory()
    }
    ondone()
  }

  const focusIt = (el: HTMLElement) => el.focus()
</script>

{#if q}
  <div class="card">
    <p class="muted small">Question {index + 1} of {questions.length}</p>
    {#if q.kind === 'fill'}
      <p class="jp ja">{q.before}<span class="gap" class:filled={picked}>{picked ? q.answer : '　？　'}</span>{q.after}</p>
      <p class="muted">{q.en}</p>
    {:else if q.kind === 'use'}
      <p class="jp ja">{q.before}<span class="gap filled">{q.piece}</span>{q.after}</p>
      <p class="muted">{q.en}</p>
      <p>What does <span class="jp">{q.piece}</span> do here?</p>
    {:else}
      <!-- Its English is the answer. -->
      <p class="jp ja">{q.before}{q.after}</p>
      <p>What does it mean?</p>
    {/if}
    {#key index}
      <div class="options" role="group" aria-label="Answers">
        {#each q.options as o, i (o)}
          <button class="option jp" class:right={picked && o === q.answer} class:wrong={picked === o && o !== q.answer} disabled={!!picked} onclick={() => pick(o)}
            {@attach (el) => { if (i === 0) focusIt(el) }}>{o}</button>
        {/each}
      </div>
    {/key}
    {#if picked}
      <div class="result" class:ok={picked === q.answer} role="status">
        <strong>{picked === q.answer ? 'Correct' : 'Not quite'}</strong>
        {#if point}<p><span class="jp">{point.name}</span>: {point.explain}</p>{/if}
      </div>
      <button class="btn" onclick={next} {@attach focusIt}>{index + 1 < questions.length ? 'Next' : 'Finish'}</button>
    {/if}
  </div>
{/if}

<style>
  .card { background: var(--card); border-radius: 20px; padding: 16px; }
  .small { font-size: 0.85rem; }
  p { margin: 0 0 8px; }
  .ja { font-size: 1.4rem; line-height: 1.8; }
  .gap { border-bottom: 2px solid var(--accent); }
  .gap.filled { font-weight: 600; }
  .options { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0; }
  .option {
    font: inherit; font-family: var(--font-jp); font-size: 1.1rem; min-height: 44px; padding: 8px 16px; cursor: pointer;
    color: var(--fg); background: var(--chip); border: 2px solid transparent; border-radius: 10px; text-align: left;
  }
  .option:disabled { cursor: default; }
  .option.right { border-color: var(--ok); }
  .option.wrong { border-color: var(--bad); }
  .result { padding: 12px 16px; border-radius: 14px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); margin-bottom: 14px; }
  .result strong { color: var(--bad); }
  .result.ok { background: color-mix(in srgb, var(--ok) 14%, var(--card)); }
  .result.ok strong { color: var(--ok); }
</style>
