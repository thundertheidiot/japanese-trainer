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
  import type { Planted } from '../garden/Field.svelte'
  import { stageById } from '../garden/plants'
  import { findWords } from '../sources/anki/words'
  import Bed from './Bed.svelte'
  import QuestNote from './QuestNote.svelte'
  import { progress as earned, refreshProgress } from '../progress/progress.svelte'
  import { ankiUrl, review, server, syncHistory } from '../lib/server.svelte'
  import { buildDrill, grammarOfTheDay, type Drill, type GrammarPoint } from './today'

  let { onreview, ondrill, onsentences, onopen, ontab, onprogress }: {
    ontab: (id: string) => void; onprogress: () => void
    onreview: () => void; ondrill: (items: QuizItem[], skill: Skill) => void; onsentences: (grammar?: string) => void; onopen: (tab: 'listen' | 'story') => void
  } = $props()

  /** Where a quest without a bed of its own is done. */
  const go = (to: Quest['go']) => ontab(to === 'mixups' ? 'mixups' : 'anki')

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
  /** Words on the cards due in Anki, or once those are done, on today's. */
  let cards = $state.raw<Planted[]>([])

  /** More than fit on the widest screen. */
  const SHOWN = 40
  const p = $derived(earned.now)
  const stages = $derived(new Map(p?.garden.map((g) => [g.id, g.stage])))
  /** The server knows every device's answers, this browser perhaps only its own. A card you've had is past being a seed. */
  const grown = (id: string) => Math.max(1, stages.get(id) ?? stageById(id))
  const planted = (items: QuizItem[], done: boolean): Planted[] => items.map((i) => ({ id: i.id, prompt: i.prompt, stage: grown(i.id), thirsty: !done }))
  const byEar = $derived((p?.garden ?? []).filter((g) => g.thirsty.includes('listening')).slice(0, SHOWN).map((g) => ({ id: g.id, prompt: g.prompt, stage: g.stage, thirsty: true })))
  const questsFor = (...to: Quest['go'][]) => p?.quests.filter((q) => to.includes(q.go)) ?? []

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
    if (url) void showCards(url)
    try {
      drill = await buildDrill(url)
    } catch (e) {
      ankiError ||= e instanceof Error ? e.message : String(e)
    }
    loading = false
  }
  load()

  async function showCards(url: string) {
    const left = !allReviewed
    const inDeck = server.reviewDeck ? `"deck:${server.reviewDeck.replace(/["\\*_]/g, '\\$&')}" ` : ''
    // Only decoration: the numbers above say if Anki has trouble.
    const words = await findWords(url, `${inDeck}${left ? 'is:due -is:suspended -is:buried' : 'rated:1'}`).catch(() => [])
    cards = words.slice(0, SHOWN).map((e) => ({ id: e.id, prompt: e.text, stage: grown(e.id), thirsty: left }))
  }

  // Coming back from reviewing in the Anki app: look again.
  function onvisible() {
    if (document.visibilityState === 'visible' && !loading) load()
  }

  const reviewText = $derived.by(() => {
    if (due === null) return loading ? 'Checking…' : 'Unavailable while Anki is'
    if (allReviewed) return `All caught up, ${reviewed} reviewed today`
    const what = deck ? `${server.reviewDeck}: ${deck.counts.new} new, ${deck.counts.learning} learning, ${deck.counts.review} due` : `${due} due. Review them in Anki: this server has no review deck set up`
    return `${what}. ${reviewed} reviewed today`
  })

  const drillFrom = $derived.by(() => {
    if (!drill) return ''
    const parts = []
    if (drill.failed) parts.push(`${drill.failed} failed in Anki since yesterday`)
    if (drill.trouble) parts.push(`${drill.trouble} missed here before`)
    return parts.join(', ') || "Some of this week's words, as nothing failed lately"
  })
</script>

<svelte:document onvisibilitychange={onvisible} />

<div class="day">
  <p>{new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
  {#if p}
    <button onclick={onprogress} aria-label="Level {p.level}, {p.today.xp} of {p.today.goal} XP today, {p.streak.days} days in a row. Show all words and badges.">
      <span>Level {p.level} <span class="jp" lang="ja">{p.rank.ja}</span></span>
      <span class="xp">Today <span class="bar" class:full={p.today.xp >= p.today.goal}><i style:width="{Math.min(100, (p.today.xp / p.today.goal) * 100)}%"></i></span>{p.today.xp} / {p.today.goal} XP</span>
      <span>{p.streak.days} {p.streak.days === 1 ? 'day' : 'days'} in a row{p.streak.days && !p.streak.safe ? ', not counted yet today' : ''}</span>
      <span class="open">Words and badges</span>
    </button>
  {/if}
</div>

{#if ankiError}
  <div class="error-box" role="alert"><p>{ankiError}</p><button class="btn small ghost" onclick={load}>Retry</button></div>
{:else if sync?.error}
  <div class="error-box" role="alert">
    <p>Anki couldn't sync, so this may be out of date: {sync.error}</p>
    <button class="btn small ghost" onclick={load}>Retry</button>
  </div>
{/if}
{#if deck?.syncError}<p class="error-box" role="alert">{deck.syncError}</p>{/if}
{#if server.syncError}<p class="muted">Progress isn't syncing: {server.syncError}</p>{/if}

<ul class="beds">
  <Bed
    title="Reviews" text={reviewText} items={cards} done={allReviewed} quests={questsFor('review')}
    action={server.reviewDeck ? 'Review' : loading ? 'Checking…' : 'Refresh'} disabled={!server.reviewDeck && loading} minor={!server.reviewDeck}
    onclick={() => (server.reviewDeck ? onreview() : void load())}
  />
  <Bed
    title="Trouble words" done={isDone('drill')} items={planted(drill?.meaning ?? [], isDone('drill'))} quests={questsFor('drill')}
    text={!drill ? (loading ? 'Collecting…' : 'Unavailable') : drill.meaning.length ? drillFrom : 'None right now. Pick some words to practice instead'}
    action={drill && !drill.meaning.length ? 'Pick words' : isDone('drill') ? 'Again' : 'Recall meanings'} disabled={!drill}
    onclick={() => (drill!.meaning.length ? ondrill(drill!.meaning, 'meaning') : ontab('anki'))}
  />
  {#if drill?.reading.length}
    <Bed
      title="Reading mistakes" text="{drill.reading.length} to read again" done={isDone('readings')} items={planted(drill.reading, isDone('readings'))}
      action={isDone('readings') ? 'Again' : 'Practice readings'} onclick={() => ondrill(drill!.reading, 'reading')}
    />
  {/if}
  <Bed
    title="Listening" text={byEar.length ? `${byEar.length === SHOWN ? `${SHOWN} or more` : byEar.length} due` : 'Recordings from your cards'} done={isDone('listen')} items={byEar} quests={questsFor('listen')}
    action={isDone('listen') ? 'Again' : 'Listen'} onclick={() => onopen('listen')}
  />
</ul>

<ul class="more bleed">
  <li>
    <div><h2>Story {#if isDone('story')}<span class="ok">Done</span>{/if}</h2><p>{server.ai ? "Today's episode" : 'Needs an AI model set up on the server'}<QuestNote quests={questsFor('story')} /></p></div>
    <button class="btn small ghost" disabled={!server.ai} onclick={() => onopen('story')}>Read</button>
  </li>
  <li>
    <div><h2>Sentences {#if isDone('sentences')}<span class="ok">Done</span>{/if}</h2><p>{server.ai ? 'Translate a few made from your recent words' : 'Needs an AI model set up on the server'}<QuestNote quests={questsFor('sentences')} /></p></div>
    <button class="btn small ghost" disabled={!server.ai} onclick={() => onsentences()}>Translate</button>
  </li>
  {#if grammar}
    <li>
      <div>
        <h2>Grammar card {#if isDone('grammar')}<span class="ok">Done</span>{/if}</h2>
        <p class="jp">{grammar.question}</p>
        {#if showAnswer}<p class="jp">{grammar.answer}</p>{/if}
      </div>
      {#if !showAnswer}
        <button class="btn small ghost" onclick={() => { showAnswer = true; if (!server.ai) markDone('grammar') }}>Show</button>
      {:else if server.ai}
        <button class="btn small ghost" onclick={() => onsentences(`${grammar!.question} ${grammar!.answer}`)}>Use it</button>
      {/if}
    </li>
  {/if}
  {#each questsFor('mixups', 'anki') as q (q.id)}
    <li>
      <div><h2>{q.go === 'mixups' ? 'Mix-ups' : 'Your cards'}</h2><p><QuestNote quests={[q]} /></p></div>
      <button class="btn small ghost" onclick={() => go(q.go)}>Go</button>
    </li>
  {/each}
</ul>

<style>
  .day { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 2px 24px; }
  .day p { margin: 0; color: var(--muted); }
  .day button { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 22px; min-height: 44px; padding: 0; font: inherit; color: inherit; background: none; border: 0; cursor: pointer; text-align: left; }
  .day button:hover { color: var(--accent); }
  .open { color: var(--accent); font-weight: 700; }
  .xp { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
  .bar { width: 90px; height: 8px; border-radius: 4px; background: var(--line); overflow: hidden; }
  .bar i { display: block; height: 100%; border-radius: 4px; background: var(--accent); transition: width 0.6s; }
  .bar.full i { background: var(--ok); }
  ul { list-style: none; margin-block: 0; }
  .beds { padding: 0; }
  /* The rest of the day has no words of its own to show, so it's all ground. */
  .more { flex: 1; margin-top: 18px; padding-block: 8px 32px; background: var(--soil); }
  .more li { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 0; }
  .more li + li { border-top: 1px solid var(--soil-dark); }
  .more div { min-width: 0; overflow-wrap: anywhere; }
  .more .btn { flex: none; min-height: 44px; background: var(--card); }
  h2 { font-size: 1.15rem; margin: 0; }
  .more p { margin: 0; }
  /* Green on soil is too faint. */
  .more { --ok: var(--fg); }
  .ok { margin-left: 6px; font-size: 0.9rem; }
</style>
