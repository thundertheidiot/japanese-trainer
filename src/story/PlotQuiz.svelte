<script lang="ts">
  import type { StoryLine, StoryQuestion } from '../../server/types'
  import Furigana from './Furigana.svelte'

  /** Questions about what happens in an episode. They have no schedule: it won't be asked again. */
  let { questions, lines, ondone }: { questions: StoryQuestion[]; lines: StoryLine[]; ondone: (right: number) => void } = $props()

  let index = $state(0)
  let picked = $state('')
  let right = $state(0)
  const q = $derived(questions[index])

  function pick(option: string) {
    if (picked) return
    picked = option
    if (option === q.answer) right++
  }

  function next() {
    picked = ''
    if (index + 1 < questions.length) index++
    else ondone(right)
  }

  const focusIt = (el: HTMLElement) => el.focus()
</script>

<div class="card">
  <p class="muted small">What happened? Question {index + 1} of {questions.length}</p>
  <p class="question">{q.question}</p>
  {#key index}
    <div class="options" role="group" aria-label="Answers">
      {#each q.options as o, i (o)}
        <button class="option" class:right={picked && o === q.answer} class:wrong={picked === o && o !== q.answer} disabled={!!picked} onclick={() => pick(o)}
          {@attach (el) => { if (i === 0) focusIt(el) }}>{o}</button>
      {/each}
    </div>
  {/key}
  {#if picked}
    <div class="result" class:ok={picked === q.answer} role="status">
      <strong>{picked === q.answer ? 'Correct' : 'Not quite'}</strong>
      <p class="jp ja" lang="ja"><Furigana segments={lines[q.line].pieces.flatMap((p) => p.segments)} /></p>
      <p class="muted">{lines[q.line].en}</p>
    </div>
    <button class="btn" onclick={next} {@attach focusIt}>Next</button>
  {/if}
</div>

<style>
  .card { background: var(--card); border-radius: 20px; padding: 16px; }
  .small { font-size: 0.85rem; }
  p { margin: 0 0 8px; }
  .question { font-size: 1.2rem; }
  .options { display: grid; gap: 8px; margin: 14px 0; }
  .option {
    font: inherit; min-height: 44px; padding: 8px 16px; cursor: pointer; color: var(--fg); background: var(--chip); border: 2px solid transparent;
    border-radius: 10px; text-align: left;
  }
  .option:disabled { cursor: default; }
  .option.right { border-color: var(--ok); }
  .option.wrong { border-color: var(--bad); }
  .result { padding: 12px 16px; border-radius: 14px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); margin-bottom: 14px; }
  .result.ok { background: color-mix(in srgb, var(--ok) 14%, var(--card)); }
  .result strong { color: var(--bad); }
  .result.ok strong { color: var(--ok); }
  .ja { font-size: 1.3rem; line-height: 2; }
</style>
