<script lang="ts" module>
  import { persisted } from '../lib/persisted.svelte'
  import { studyDay } from './today'

  export type Step = 'drill' | 'readings' | 'sentences' | 'grammar' | 'listen' | 'story'
  const progress = persisted<{ day: string; done: Step[] }>('japanese:today:v1', { day: '', done: [] })

  export function markDone(step: Step) {
    const day = studyDay()
    if (progress.day !== day) Object.assign(progress, { day, done: [] })
    if (!progress.done.includes(step)) progress.done.push(step)
  }
</script>

<script lang="ts">
  import { countCards, requestPermission, syncAnki, type SyncStatus } from '../lib/anki'
  import type { Skill } from '../../server/schedule'
  import type { QuizItem } from '../lib/quiz/types'
  import type { Quest, ReviewStatus } from '../../server/types'
  import TodayPanel from '../progress/TodayPanel.svelte'
  import { refreshProgress } from '../progress/progress.svelte'
  import { ankiUrl, logout, review, server, syncHistory } from '../lib/server.svelte'
  import { buildDrill, grammarOfTheDay, type Drill, type GrammarPoint } from './today'

  let { onreview, ondrill, onsentences, onopen, ontab, onprogress }: {
    ontab: (id: string) => void; onprogress: () => void
    onreview: () => void; ondrill: (items: QuizItem[], skill: Skill) => void; onsentences: (grammar?: string) => void; onopen: (tab: 'listen' | 'story') => void
  } = $props()

  /** Where a quest is done. */
  function go(to: Quest['go']) {
    if (to === 'listen' || to === 'story') onopen(to)
    else if (to === 'sentences') onsentences()
    else if (to === 'drill' && drill?.meaning.length) ondrill(drill.meaning, 'meaning')
    else if (to === 'review' && deck) onreview()
    else ontab(to === 'mixups' ? 'mixups' : 'anki')
  }

  let day = $state(studyDay())
  let loading = $state(true)
  let ankiError = $state('')
  let due = $state<number | null>(null)
  let reviewed = $state(0)
  let deck = $state<ReviewStatus | null>(null)
  let sync = $state<SyncStatus | null>(null)
  let drill = $state<Drill | null>(null)
  let grammar = $state<GrammarPoint | null>(null)
  let showAnswer = $state(false)

  /** New cards count too when the deck can be done here; `is:due` leaves them out. */
  const allReviewed = $derived(due === 0 && (!deck || deck.counts.new + deck.counts.learning + deck.counts.review === 0))
  const isDone = (s: Step) => progress.day === day && progress.done.includes(s)

  async function load() {
    loading = true
    ankiError = ''
    if (day !== studyDay()) {
      day = studyDay()
      showAnswer = false
    }
    await syncHistory()
    void refreshProgress()
    let url: string | null = await ankiUrl()
    try {
      await requestPermission(url)
      sync = await syncAnki(url)
      if (server.reviewDeck) deck = await review.status()
      ;[due, reviewed, grammar] = await Promise.all([
        countCards(url, 'is:due -is:suspended -is:buried'),
        countCards(url, 'rated:1'),
        grammarOfTheDay(url, day),
      ])
    } catch (e) {
      ankiError = e instanceof Error ? e.message : String(e)
      due = null
      url = null
    }
    try {
      drill = await buildDrill(url)
    } catch (e) {
      ankiError ||= e instanceof Error ? e.message : String(e)
    }
    loading = false
  }
  load()

  // Coming back from reviewing in the Anki app: look again.
  function onvisible() {
    if (document.visibilityState === 'visible' && !loading) load()
  }

  const drillFrom = $derived.by(() => {
    if (!drill) return ''
    const parts = []
    if (drill.failed) parts.push(`${drill.failed} you failed in Anki since yesterday`)
    if (drill.trouble) parts.push(`${drill.trouble} whose meaning you missed here before`)
    return parts.join(', ') || "Nothing failed lately, so here are some of this week's words"
  })
</script>

<svelte:document onvisibilitychange={onvisible} />

<p class="sub">{new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>

<TodayPanel ongo={go} onmore={onprogress} />

{#if ankiError}
  <div class="error" role="alert"><p>{ankiError}</p><button class="btn small ghost" onclick={load}>Retry</button></div>
{:else if sync?.error}
  <div class="error" role="alert">
    <p>Anki couldn't sync, so this may be out of date: {sync.error}</p>
    <button class="btn small ghost" onclick={load}>Retry</button>
  </div>
{/if}
{#if server.syncError}<p class="warn">Progress isn't syncing: {server.syncError}</p>{/if}

<ol>
  <li class:done={allReviewed}>
    <div class="text">
      <h2>Anki reviews</h2>
      <p>
        {#if due === null}{loading ? 'Checking…' : 'Unavailable while Anki is'}
        {:else if allReviewed}All caught up. {reviewed} reviewed today.
        {:else}{due} due, {reviewed} reviewed today.{#if !server.reviewDeck}{' '}Do these in the Anki app, then sync it.{/if}{/if}
      </p>
      {#if deck}
        <p>{server.reviewDeck}: {deck.counts.new} new, {deck.counts.learning} learning, {deck.counts.review} to review</p>
        {#if deck.syncError}<p class="bad">{deck.syncError}</p>{/if}
      {/if}
    </div>
    {#if server.reviewDeck}
      <button class="btn small" disabled={!deck} onclick={onreview}>Review</button>
    {:else}
    <button class="btn small ghost" onclick={load} disabled={loading}>{loading ? 'Checking…' : 'Check again'}</button>
    {/if}
  </li>

  <li class:done={isDone('drill')}>
    <div class="text">
      <h2>Trouble words</h2>
      <p>
        {#if !drill}{loading ? 'Collecting…' : 'Unavailable'}
        {:else if drill.meaning.length}{drillFrom}. Do you remember what they mean?
        {:else}Nothing to drill. Practise something in the other tabs first.{/if}
      </p>
      {#if drill?.meaning.length}<p class="jp words">{drill.meaning.map((i) => i.prompt).join('　')}</p>{/if}
    </div>
    <button class="btn small" disabled={!drill?.meaning.length} onclick={() => ondrill(drill!.meaning, 'meaning')}>Drill {drill?.meaning.length || ''}</button>
  </li>

  {#if drill?.reading.length}
    <li class:done={isDone('readings')}>
      <div class="text">
        <h2>Misread</h2>
        <p>{drill.reading.length} you misread here before, or failed in Anki and that have no meaning to ask.</p>
        <p class="jp words">{drill.reading.map((i) => i.prompt).join('　')}</p>
      </div>
      <button class="btn small" onclick={() => ondrill(drill!.reading, 'reading')}>Drill {drill.reading.length}</button>
    </li>
  {/if}

  <li class:done={isDone('sentences')}>
    <div class="text">
      <h2>Sentences</h2>
      <p>{server.ai ? 'Translate a few new sentences made from your recent words.' : 'Needs an AI model set up on the server.'}</p>
    </div>
    <button class="btn small" disabled={!server.ai} onclick={() => onsentences()}>Practise</button>
  </li>

  <li class:done={isDone('listen')}>
    <div class="text">
      <h2>Listening</h2>
      <p>Hear your words and their sentences without the text.</p>
    </div>
    <button class="btn small" onclick={() => onopen('listen')}>Listen</button>
  </li>

  <li class:done={isDone('story')}>
    <div class="text">
      <h2>Story</h2>
      <p>{server.ai ? "Today's episode, written with the words you know." : 'Needs an AI model set up on the server.'}</p>
    </div>
    <button class="btn small" disabled={!server.ai} onclick={() => onopen('story')}>Read</button>
  </li>

  {#if grammar}
    <li class:done={isDone('grammar')}>
      <div class="text">
        <h2>Grammar</h2>
        <p class="jp q">{grammar.question}</p>
        {#if showAnswer}<p class="jp">{grammar.answer}</p>{/if}
      </div>
      {#if !showAnswer}
        <button class="btn small" onclick={() => { showAnswer = true; if (!server.ai) markDone('grammar') }}>Show</button>
      {:else if server.ai}
        <button class="btn small" onclick={() => onsentences(`${grammar!.question} ${grammar!.answer}`)}>Use it</button>
      {/if}
    </li>
  {/if}
</ol>
{#if server.user}<p class="user">{server.user} · <button class="link" onclick={logout}>Log out</button></p>{/if}

<style>
  .sub { color: var(--muted); margin: 0 0 16px; }
  ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  li {
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    background: var(--card); border: 1px solid var(--line); border-left: 4px solid var(--accent);
    border-radius: 12px; padding: 14px 16px;
  }
  li.done { border-left-color: var(--ok); }
  li.done h2::after { content: '✓ done'; margin-left: 8px; font-size: 0.8rem; color: var(--ok); }
  .text { min-width: 0; }
  li .btn { flex: none; min-height: 40px; }
  h2 { font-size: 1.05rem; margin: 0 0 2px; }
  li p { margin: 0; color: var(--muted); }
  li .q, li .words { color: var(--fg); }
  .words { margin-top: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .error {
    display: flex; gap: 12px; align-items: center; justify-content: space-between; margin-bottom: 12px; padding: 10px 16px;
    background: color-mix(in srgb, var(--bad) 10%, var(--card)); border: 1px solid var(--bad); border-radius: 12px;
  }
  .error p { margin: 0; }
  li .bad { color: var(--bad); }
  .user { color: var(--muted); font-size: 0.85rem; text-align: center; margin-top: 24px; }
  .warn { color: var(--muted); }
</style>
