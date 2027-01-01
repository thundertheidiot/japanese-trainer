<script lang="ts">
  import { countCards, requestPermission } from '../lib/anki'
  import { chooseGrammar, grammarItemId } from '../../server/grammar'
  import type { QuizItem } from '../lib/quiz/types'
  import type { Quest, ReviewStatus } from '../../server/types'
  import type { Planted } from '../garden/Field.svelte'
  import { stageById } from '../garden/plants'
  import { distinctClips, findClips, listenSource } from '../listen/clips'
  import { settings } from '../lib/settings.svelte'
  import { prepareForLater } from '../lib/speech.svelte'
  import { findWords } from '../sources/anki/words'
  import { openSettings } from '../settings/page.svelte'
  import Bed from './Bed.svelte'
  import QuestNote from './QuestNote.svelte'
  import { progress as earned, refreshProgress } from '../progress/progress.svelte'
  import { history, statusOf } from '../lib/history.svelte'
  import { formsDue, particlesDue, pointOf } from '../practice/grammar'
  import PointCard from '../story/PointCard.svelte'
  import { ankiUrl, review, server, syncHistory } from '../lib/server.svelte'
  import { begunToday, doneToday, syncDone, type Step } from './done.svelte'
  import type { Pair } from '../mixups/pairs'
  import { minutesFor, planSession, stepName, type Planned } from './session'
  import { buildDrill, findDuel, studyDay, type Drill } from './today'

  let { onreview, ondrill, onsentences, onopen, ontab, onprogress, onsession }: {
    onsession: (plan: Planned[], drill: Drill, pair: Pair | null) => void
    ontab: (id: string) => void; onprogress: () => void
    onreview: () => void; ondrill: (items: QuizItem[], what: 'drill' | 'readings' | 'production') => void; onsentences: (grammar?: string) => void; onopen: (tab: 'listen' | 'story' | 'forms' | 'builder') => void
  } = $props()

  /** Where a quest without a bed of its own is done. */
  const go = (to: Quest['go']) => ontab(to === 'mixups' ? 'mixups' : 'anki')

  let day = $state(studyDay())
  /** When the page last looked what is due. */
  let now = $state(Date.now())
  let loading = $state(true)
  let ankiError = $state('')
  let due = $state<number | null>(null)
  let reviewed = $state(0)
  let deck = $state<ReviewStatus | null>(null)
  let drill = $state<Drill | null>(null)
  let ankiThere = $state(false)
  /** Recordings there are to listen to, picked like the Listening tab does. */
  let clips = $state(0)
  /** Two words you mix up. */
  let pair = $state.raw<Pair | null>(null)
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

  const noCards = $derived(server.online && !server.reviewDeck)
  const noAi = $derived(server.member ? 'Your account has no AI' : 'No AI set up')
  /** When a deck can be done here the bed is about that one: its new cards count too, which `is:due` leaves out, and other decks don't. */
  const allReviewed = $derived(due !== null && (deck ? deck.counts.new + deck.counts.learning + deck.counts.review : due) === 0)
  const isDone = (s: Step) => doneToday(s, day)

  async function load() {
    loading = true
    ankiError = ''
    day = studyDay()
    await syncHistory()
    now = Date.now()
    void refreshProgress()
    // The plan follows by itself when this arrives, so nothing waits for it.
    void syncDone()
    let url: string | null = await ankiUrl()
    try {
      await requestPermission(url)
      if (server.reviewDeck) {
        deck = await review.status()
        server.reviewDeck = deck.deck
      }
      ;[due, reviewed] = await Promise.all([
        countCards(url, 'is:due -is:suspended -is:buried'),
        countCards(url, 'rated:1'),
      ])
    } catch (e) {
      ankiError = e instanceof Error ? e.message : String(e)
      due = null
      url = null
    }
    ankiThere = !!url && !noCards
    clips = url && listenSource() === 'anki' ? await countClips(url).catch(() => 0) : 0
    if (url) void showCards(url)
    try {
      ;[drill, pair] = await Promise.all([buildDrill(url), findDuel().catch(() => null)])
      prepareForLater([...drill.meaning, ...drill.reading, ...drill.production])
    } catch (e) {
      ankiError ||= e instanceof Error ? e.message : String(e)
    }
    loading = false
  }
  load()

  async function countClips(url: string): Promise<number> {
    const s = settings.listen
    const count = async (query: string) => distinctClips((await findClips(url, query, s)).clips).length
    return (await count(s.window)) || count('-is:new')
  }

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
    if (noCards) return 'No cards yet'
    if (due === null) return loading ? 'Checking…' : 'Your cards are unavailable'
    if (allReviewed) return `${reviewed} reviewed today`
    const what = deck ? `${server.reviewDeck}: ${deck.counts.new} new, ${deck.counts.learning} learning, ${deck.counts.review} due` : `${due} due. Review them in Anki`
    return `${what}. ${reviewed} reviewed today`
  })

  const drillFrom = $derived.by(() => {
    if (!drill) return ''
    const parts = []
    if (drill.stuck) parts.push(`${drill.stuck} keep failing in Anki`)
    if (drill.failed) parts.push(`${drill.failed} failed in Anki since yesterday`)
    if (drill.looked) parts.push(`${drill.looked} looked up in the story`)
    if (drill.trouble) parts.push(`${drill.trouble} missed here before`)
    return parts.join(', ') || "From this week's words"
  })
  /** What goes wrong most when you use it yourself. */
  const forms = $derived(formsDue(now))
  const particles = $derived(particlesDue(now))
  const plan = $derived(planSession({
    review: deck ? deck.counts.new + deck.counts.learning + deck.counts.review : 0,
    drill: drill?.meaning.length ?? 0, duel: pair ? 1 : 0, readings: drill?.reading.length ?? 0, production: drill?.production.length ?? 0,
    forms: forms.length ? Infinity : 0, builder: particles.length ? Infinity : 0,
    // There are always more premade ones.
    listen: listenSource() === 'premade' ? (ankiThere ? Infinity : 0) : clips,
    sentences: ankiThere && server.online ? Infinity : 0,
  }, isDone))
  const begun = $derived(begunToday(day))

  /** Points of the story's grammar that are due. */
  const grammar = $derived(chooseGrammar(history).practise.filter((g) => statusOf(grammarItemId(g.id)) === 'due'))
</script>

<svelte:document onvisibilitychange={onvisible} />

<div class="day">
  <p>{new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
  {#if p}
    <button onclick={onprogress} aria-label="Level {p.level}, {p.today.xp} of {p.today.goal} XP today, {p.streak.days} days in a row. Show all words and badges.">
      <span>Level {p.level} <span class="jp" lang="ja">{p.rank.ja}</span></span>
      <span class="xp">Today <span class="bar" class:full={p.today.xp >= p.today.goal}><i style:width="{Math.min(100, (p.today.xp / p.today.goal) * 100)}%"></i></span>{p.today.xp} / {p.today.goal} XP</span>
      <span>{p.streak.days} {p.streak.days === 1 ? 'day' : 'days'} in a row{p.streak.days && !p.streak.safe ? ', none yet today' : ''}</span>
      <span class="open">Words and badges</span>
    </button>
  {/if}
</div>

{#if ankiError}
  <div class="error-box" role="alert"><p>{ankiError}</p><button class="btn small ghost" onclick={load}>Retry</button></div>
{/if}
{#if deck?.syncError}<p class="muted">{deck.syncError}</p>{/if}
{#if server.syncError}<p class="muted">Progress isn't syncing: {server.syncError}</p>{/if}

{#if loading || plan.length || begun}
  <section class="session">
    <div>
      <h2>Today's session</h2>
      <p class="muted" role="status">
        {#if loading}Planning…
        {:else if plan.length}About {minutesFor(plan)} {minutesFor(plan) === 1 ? 'minute' : 'minutes'}: {plan.map(stepName).join(', ')}
        {:else}Done for today.{/if}
      </p>
    </div>
    {#if loading || plan.length}<button class="btn" disabled={loading || !drill} onclick={() => onsession(plan, drill!, pair)}>{begun ? 'Continue today' : 'Start today'}</button>{/if}
  </section>
{/if}

<ul class="beds">
  <Bed
    title="Reviews" text={reviewText} items={cards} done={allReviewed && !noCards} quests={questsFor('review')}
    action={server.reviewDeck ? 'Review' : noCards ? 'Add cards' : loading ? 'Checking…' : 'Refresh'} disabled={!server.reviewDeck && !noCards && loading} minor={!server.reviewDeck && !noCards}
    onclick={() => (server.reviewDeck ? onreview() : noCards ? openSettings('cards', 'Garden') : void load())}
  />
  <Bed
    title="Trouble words" done={isDone('drill')} items={planted(drill?.meaning ?? [], isDone('drill'))} quests={questsFor('drill')}
    text={!drill ? (loading ? 'Collecting…' : 'Unavailable') : drill.meaning.length ? drillFrom : 'None right now'}
    action={drill && !drill.meaning.length ? 'Pick words' : isDone('drill') ? 'Again' : 'Recall meanings'} disabled={!drill}
    onclick={() => (drill!.meaning.length ? ondrill(drill!.meaning, 'drill') : ontab('anki'))}
  />
  {#if drill?.reading.length}
    <Bed
      title="Reading mistakes" text="{drill.reading.length} to read again" done={isDone('readings')} items={planted(drill.reading, isDone('readings'))}
      action={isDone('readings') ? 'Again' : 'Practice readings'} onclick={() => ondrill(drill!.reading, 'readings')}
    />
  {/if}
  {#if drill?.production.length}
    <Bed
      title="From English" text={drill.again ? `${drill.again} due` : `${drill.production.length} new`} done={isDone('production')} items={planted(drill.production, isDone('production'))}
      action={isDone('production') ? 'Again' : 'Recall the Japanese'} onclick={() => ondrill(drill!.production, 'production')}
    />
  {/if}
  <Bed
    title="Listening" text={byEar.length ? `${byEar.length === SHOWN ? `${SHOWN} or more` : byEar.length} due` : listenSource() === 'premade' ? 'Premade sentences' : 'Recordings from your cards'} done={isDone('listen')} items={byEar} quests={questsFor('listen')}
    action={isDone('listen') ? 'Again' : 'Listen'} onclick={() => onopen('listen')}
  />
</ul>

<ul class="more bleed">
  <li>
    <div><h2>Story {#if isDone('story')}<span class="ok">Done</span>{/if}</h2><p>{server.ai ? "Today's episode" : noAi}<QuestNote quests={questsFor('story')} /></p></div>
    <button class="btn small ghost" disabled={!server.ai} onclick={() => onopen('story')}>Read</button>
  </li>
  <li>
    <div><h2>Sentences {#if isDone('sentences')}<span class="ok">Done</span>{/if}</h2><p>{server.online ? 'From your recent words' : "Can't reach the server"}<QuestNote quests={questsFor('sentences')} /></p></div>
    <button class="btn small ghost" disabled={!server.online} onclick={() => onsentences()}>Translate</button>
  </li>
  {#each [{ id: 'forms', title: 'Verb forms', points: forms }, { id: 'builder', title: 'Particles', points: particles }] as const as g (g.id)}
    {#if g.points.length || isDone(g.id)}
      <li>
        <div><h2>{g.title} {#if isDone(g.id)}<span class="ok">Done</span>{/if}</h2><p>{#if g.points.length}<span class="jp" lang="ja">{g.points.map((id) => pointOf(id).name).join(', ')}</span>{:else}None due{/if}</p></div>
        <button class="btn small ghost" onclick={() => onopen(g.id)}>{g.id === 'forms' ? 'Practice forms' : 'Build sentences'}</button>
      </li>
    {/if}
  {/each}
  {#if grammar.length}
    <li>
      <div>
        <h2>Grammar due</h2>
        {#each grammar as g (g.id)}
          <details>
            <summary><span class="jp" lang="ja">{g.name}</span> {g.short}</summary>
            <PointCard point={g} />
            {#if server.ai}<button class="btn small ghost" onclick={() => onsentences(`${g.name}: ${g.short}`)}>Use it in sentences</button>{/if}
          </details>
        {/each}
      </div>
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
  .session { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; margin: 8px 0 6px; padding: 16px 20px; background: var(--card); border-radius: 20px; }
  .session div { flex: 1 1 16em; }
  .session p { margin: 0; }
  summary { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; min-height: 44px; cursor: pointer; }
  summary .jp { font-weight: 700; color: var(--accent); }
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
