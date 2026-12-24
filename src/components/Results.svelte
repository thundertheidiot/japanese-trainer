<script lang="ts">
  import type { Skill } from '../../server/schedule'
  import { answerLabel } from '../lib/quiz/answer'
  import AnswerDiff from './AnswerDiff.svelte'
  import Prompt from './Prompt.svelte'
  import type { QuizResult } from '../lib/quiz/types'

  let {
    result,
    showMissed = true,
    skill = 'reading',
    onretry,
    onagain,
    onback,
  }: {
    result: QuizResult
    /** Hide the missed list when the mode already shows its own review. */
    showMissed?: boolean
    /** Meanings given are shown as they are, not compared letter by letter like rōmaji. */
    skill?: Skill
    onretry: () => void
    onagain: () => void
    onback: () => void
  } = $props()

  const total = $derived(result.items.length)
  const firstTry = $derived(result.items.filter((r) => r.firstTry).length)
  const missed = $derived(result.items.filter((r) => !r.firstTry))
  const pct = $derived(total ? Math.round((firstTry / total) * 100) : 0)

  // The Enter that answered the last kana is still bubbling when this mounts; ignore it.
  const mountedAt = performance.now()

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.repeat || e.timeStamp <= mountedAt) return
    // Let Enter activate whatever button the user has focused themselves.
    if (document.activeElement instanceof HTMLButtonElement) return
    e.preventDefault()
    onagain()
  }
</script>

<svelte:window {onkeydown} />

<section class="results">
  <div class="summary">
    {#if total}
      <div class="pct">{pct}%</div>
      <div class="muted">{firstTry} of {total} right on the first try</div>
    {:else}
      <div class="muted">Nothing to count this time.</div>
    {/if}
  </div>

  {#if showMissed && missed.length}
    <h3>Missed</h3>
    <div class="missed">
      {#each missed as r (r.item.id)}
        <div class="m" data-script={r.item.script}>
          <div class="k"><Prompt item={r.item} /></div>
          <div class="r">{answerLabel(r.item)}</div>
          {#if r.item.meaning}<div class="r">{r.item.meaning}</div>{/if}
          {#if r.wrong.length && skill === 'meaning'}<div class="you picked">not “{r.wrong[0]}”</div>
          {:else if r.wrong.length}<div class="you"><AnswerDiff item={r.item} typed={r.wrong[0]} compact /></div>{/if}
        </div>
      {/each}
    </div>
  {/if}

  <div class="actions">
    {#if missed.length}<button class="btn" onclick={onretry}>Retry missed ({missed.length})</button>{/if}
    <button class="btn ghost" onclick={onagain}>Same set again <kbd>Enter</kbd></button>
    <button class="btn ghost" onclick={onback}>Change set</button>
  </div>
</section>

<style>
  .results { text-align: center; margin-bottom: 20px; }
  .pct { font-size: 3rem; font-weight: 700; line-height: 1.1; }
  .muted { color: var(--muted); }
  h3 { margin: 20px 0 8px; }
  .missed { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .m { min-width: 84px; max-width: 220px; padding: 8px 10px !important; }
  .m { background: var(--card); border: 1px solid var(--line); border-top: 3px solid var(--script-color); border-radius: 10px; padding: 8px 4px; }
  .k { font-size: 2rem; }
  .r { color: var(--muted); font-size: 0.85rem; }
  .you { margin-top: 4px; }
  .picked { color: var(--bad); font-size: 0.8rem; }
  kbd {
    font: inherit; font-size: 0.7rem; font-weight: 400; color: var(--muted);
    border: 1px solid var(--line); border-radius: 4px; padding: 1px 5px; margin-left: 6px;
  }
  .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 18px; }
</style>
