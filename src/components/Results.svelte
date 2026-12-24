<script lang="ts">
  import type { Skill } from '../../server/schedule'
  import { kanaToRomaji } from '../lib/japanese/romaji'
  import { answerLabel } from '../lib/quiz/answer'
  import { isLength, nameSlip, slipsIn } from '../lib/quiz/slip'
  import AnswerDiff from './AnswerDiff.svelte'
  import Prompt from './Prompt.svelte'
  import type { QuizItem, QuizResult } from '../lib/quiz/types'

  let {
    result,
    showMissed = true,
    skill = 'reading',
    onretry,
    onagain,
    onback,
    onlength,
    onnext,
  }: {
    result: QuizResult
    /** Hide the missed list when the mode already shows its own review. */
    showMissed?: boolean
    /** Meanings given are shown as they are, not compared letter by letter like rōmaji. */
    skill?: Skill
    onretry: () => void
    onagain: () => void
    onback: () => void
    /** Starts the drill on long vowels and っ, offered after a slip in one, with the words it was in. */
    onlength?: (slipped: QuizItem[]) => Promise<void>
    /** Goes on with the day's session, instead of with this set. */
    onnext?: () => void
  } = $props()

  const total = $derived(result.items.length)
  const firstTry = $derived(result.items.filter((r) => r.firstTry).length)
  const missed = $derived(result.items.filter((r) => !r.firstTry))
  /** Named by the first answer, as that's the one that counted. */
  const slips = $derived(new Map(skill === 'meaning' ? [] : missed.filter((r) => r.wrong.length).map((r) => [r, slipsIn(r.item, kanaToRomaji(r.wrong[0]))] as const)))
  const held = $derived([...slips].filter(([, s]) => isLength(s)).map(([r]) => r.item))
  let busy = $state(false)
  let error = $state('')

  async function practiceLength() {
    busy = true
    error = ''
    await onlength!(held).catch((e) => (error = e instanceof Error ? e.message : String(e)))
    busy = false
  }
  const pct = $derived(total ? Math.round((firstTry / total) * 100) : 0)

  // The Enter that answered the last kana is still bubbling when this mounts; ignore it.
  const mountedAt = performance.now()

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.repeat || e.timeStamp <= mountedAt) return
    // Let Enter activate whatever button the user has focused themselves.
    if (document.activeElement instanceof HTMLButtonElement) return
    e.preventDefault()
    ;(onnext ?? onagain)()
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
          {:else if r.wrong.length}<div class="you"><AnswerDiff item={r.item} typed={kanaToRomaji(r.wrong[0])} compact /></div>{/if}
          {#if slips.get(r)?.length}<div class="r">{nameSlip(slips.get(r)!)}</div>{/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if error}<p role="alert">{error}</p>{/if}
  <div class="actions">
    {#if missed.length}<button class="btn" class:ghost={!!onnext} onclick={onretry}>Retry missed ({missed.length})</button>{/if}
    {#if onlength && held.length}<button class="btn ghost" disabled={busy} onclick={practiceLength}>Practice long vowels and っ</button>{/if}
    {#if !onnext}
      <button class="btn ghost" onclick={onagain}>Same set again <kbd class="keys">Enter</kbd></button>
      <button class="btn ghost" onclick={onback}>Change set</button>
    {/if}
  </div>
</section>

<style>
  .results { text-align: center; margin-bottom: 20px; }
  .pct { font-size: 3rem; font-weight: 700; line-height: 1.1; }
  h3 { margin: 20px 0 8px; }
  .missed { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .m { min-width: 84px; max-width: 220px; padding: 10px 14px; background: var(--card); border-radius: 16px; }
  .k { font-size: 2rem; }
  .r { color: var(--muted); font-size: 0.85rem; }
  .you { margin-top: 4px; }
  .picked { color: var(--bad); font-size: 0.8rem; }
  kbd {
    font: inherit; font-size: 0.8rem; font-weight: 400; color: var(--muted); margin-left: 6px;
  }
  .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 18px; }
</style>
