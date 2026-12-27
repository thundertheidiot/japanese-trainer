<script lang="ts">
  import BuilderPage from './builder/BuilderPage.svelte'
  import FormsPage from './forms/FormsPage.svelte'
  import ListenPage from './listen/ListenPage.svelte'
  import MixupsPage from './mixups/MixupsPage.svelte'
  import StoryPage from './story/StoryPage.svelte'
  import Login from './components/Login.svelte'
  import NoRoom from './components/NoRoom.svelte'
  import Results from './components/Results.svelte'
  import SettingsMenu from './components/SettingsMenu.svelte'
  import { hush } from './lib/speech.svelte'
  import { credits, loadVoice } from './voice/voice.svelte'
  import VoicePicker from './voice/VoicePicker.svelte'
  import { recordRun } from './lib/history.svelte'
  import { queueRound } from './lib/outbox.svelte'
  import type { QuizItem, QuizResult } from './lib/quiz/types'
  import type { Skill } from '../server/schedule'
  import type { Plant } from '../server/types'
  import Celebrate from './progress/Celebrate.svelte'
  import ProgressPage from './progress/ProgressPage.svelte'
  import { buildDrill, findDuel, itemsFor, lengthDrill, type Drill } from './today/today'
  import { planSession, REPLANS, type Planned } from './today/session'
  import SessionBar from './today/SessionBar.svelte'
  import { knowWords } from './mixups/studied.svelte'
  import { ankiUrl, server, serverReady, syncHistory } from './lib/server.svelte'
  import ReviewPage from './review/ReviewPage.svelte'
  import { currentModeId, settings } from './lib/settings.svelte'
  import { getMode, MODES, resolveOptions } from './modes/registry'
  import SentencesPage from './sentences/SentencesPage.svelte'
  import { SOURCES, getSource } from './sources/registry'
  import TodayPage from './today/TodayPage.svelte'
  import { doneToday, markDone, type Step } from './today/done.svelte'
  import type { Pair } from './mixups/pairs'
  import Duel from './mixups/Duel.svelte'
  import CardsDialog from './cards/CardsDialog.svelte'
  import { cardsDialog } from './cards/cards.svelte'

  /** Words in one go from the garden. */
  const WATER = 15

  type Phase = 'setup' | 'quiz' | 'results' | 'review' | 'progress' | 'duel' | 'wait'

  let phase = $state<Phase>('setup')
  let items = $state<QuizItem[]>([])
  let result = $state<QuizResult | null>(null)
  /** Bumped on every start so the mode component remounts fresh. */
  let runId = $state(0)
  let startedAt = 0
  /** Today's step being worked on, ticked off when it's finished. */
  let step = $state<Step | null>(null)
  /** Set when Today sends you to the Sentences tab. */
  let sentences = $state<{ grammar?: string; count?: number } | null>(null)
  /** Set when Today sends you to the Listen or Story tab. */
  let autostart = $state(false)
  /** The day's session, when one is under way, and which of its steps this is. */
  let session = $state.raw<{ plan: Planned[]; at: number; drill: Drill; pair: Pair | null } | null>(null)
  /** Its current step is finished; what comes next waits for you. */
  let stepDone = $state(false)
  /** Goes up whenever something is opened, so that what was still being looked up doesn't take its place. */
  let moves = 0
  /** The review page is saving something the next step depends on. */
  let settling = $state(false)

  // Always open on the day's plan.
  settings.sourceId = 'today'
  /** What the Practice tab holds. */
  const PRACTICE = [...SOURCES, { id: 'sentences', name: 'Sentences' }, { id: 'builder', name: 'Build' }, { id: 'forms', name: 'Verb forms' }, { id: 'listen', name: 'Listening' }, { id: 'mixups', name: 'Mix-ups' }]
  const practicing = $derived(PRACTICE.some((s) => s.id === settings.sourceId))

  $effect(() => {
    const root = document.documentElement
    if (settings.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = settings.theme
    root.dataset.font = settings.font
  })

  const source = $derived(getSource(settings.sourceId))
  const Setup = $derived(source.setup)
  /** Today's drills can bring their own mode; tabs use the one picked there. */
  let ownMode = $state<string | null>(null)
  const mode = $derived(MODES.find((m) => m.id === ownMode) ?? getMode(currentModeId(), settings.sourceId))
  const Mode = $derived(mode.component)
  const options = $derived(resolveOptions(mode, settings.modeOptions[mode.id]))

  function openTab(id: string) {
    moves++
    hush()
    step = null
    session = null
    sentences = null
    autostart = false
    settings.sourceId = id
    if (practicing) settings.practice = id
  }

  function open(id: 'listen' | 'story') {
    moves++
    step = id
    autostart = true
    settings.sourceId = id
  }

  function practice(grammar?: string) {
    moves++
    step = 'sentences'
    sentences = { grammar }
    settings.sourceId = 'sentences'
  }

  function finishStep() {
    if (step) markDone(step)
    step = null
    stepDone = !!session
  }

  function startSession(plan: Planned[], drill: Drill, pair: Pair | null) {
    session = { plan, at: 0, drill, pair }
    runStep()
  }

  function runStep() {
    if (!session) return
    hush()
    moves++
    const { plan, at, drill } = session
    const { step: what, count } = plan[at]
    stepDone = false
    autostart = false
    sentences = null
    settings.sourceId = 'today'
    window.scrollTo({ top: 0 })
    if (what === 'review' || what === 'duel') phase = what
    else if (what === 'drill') start(drill.meaning.slice(0, count), 'meaning')
    else if (what === 'readings') start(drill.reading.slice(0, count), 'single')
    else if (what === 'production') start(drill.production.slice(0, count), 'produce')
    else {
      phase = 'setup'
      if (what === 'listen') autostart = true
      else sentences = { count }
      settings.sourceId = what
    }
    step = what
  }

  function nextStep() {
    if (!session) return
    step = null
    if (REPLANS.includes(session.plan[session.at].step)) return void replan()
    advance()
  }

  function advance() {
    if (!session) return
    if (session.at + 1 >= session.plan.length) return endSession()
    session = { ...session, at: session.at + 1 }
    runStep()
  }

  /** What was just failed in the reviews belongs in the drills, and what was just mixed up in the duel. There may have been neither before. */
  async function replan() {
    const mine = session!
    const { plan, at } = mine
    stepDone = false
    phase = 'wait'
    const [drill, pair] = await Promise.all([
      plan[at].step === 'review' ? ankiUrl().then(buildDrill).catch(() => mine.drill) : mine.drill,
      findDuel().catch(() => mine.pair),
    ])
    if (session !== mine) return
    const planned = (what: Planned['step']) => plan.find((p) => p.step === what)?.count ?? 0
    const there = {
      review: 0, drill: drill.meaning.length, duel: pair ? 1 : 0, readings: drill.reading.length, production: drill.production.length,
      listen: planned('listen'), sentences: planned('sentences'),
    }
    session = { plan: [...plan.slice(0, at + 1), ...planSession(there, doneToday, plan[at].step)], at, drill, pair }
    advance()
  }

  function endSession() {
    openTab('today')
    phase = 'setup'
    window.scrollTo({ top: 0 })
  }

  function start(next: QuizItem[], modeId: string | null = null) {
    moves++
    items = next
    ownMode = modeId
    result = null
    runId++
    startedAt = Date.now()
    phase = 'quiz'
    // So a wrong answer can be named after the word it belongs to.
    void knowWords()
    window.scrollTo({ top: 0 })
  }

  function finish(r: QuizResult) {
    if (settings.trackProgress) {
      const now = Date.now()
      const answered = r.items.filter((i) => i.attempts.length)
      recordRun(r, now, mode.id, mode.skill)
      if (answered.length)
        queueRound({
          at: now, mode: mode.id, source: settings.sourceId, items: answered.length, correct: answered.filter((i) => i.firstTry).length,
          seconds: Math.round((r.typing?.ms ?? now - startedAt) / 100) / 10, wpm: r.typing?.wpm, accuracy: r.typing?.accuracy,
        })
      void syncHistory()
    }
    finishStep()
    result = r
    phase = 'results'
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function toSetup() {
    if (session) return endSession()
    moves++
    hush()
    step = null
    phase = 'setup'
  }

  /** The mode that drills a skill, for what is started from the garden. */
  const MODE_FOR: Record<Exclude<Skill, 'listening'>, string> = { reading: 'single', meaning: 'meaning', production: 'produce' }

  const STEP_SKILL = { drill: 'meaning', readings: 'reading', production: 'production' } as const

  async function practiceLength(slipped: QuizItem[] = []) {
    const mine = ++moves
    const items = await lengthDrill(await ankiUrl(), slipped)
    if (mine === moves) start(items, 'single')
  }

  /** Drills some of the plants in the garden that are due for a skill. */
  async function water(plants: Plant[], skill: Skill) {
    if (skill === 'listening') {
      toSetup()
      return open('listen')
    }
    const mine = ++moves
    const items = await itemsFor(plants.slice(0, WATER).map((p) => p.id), await ankiUrl())
    if (mine !== moves) return
    if (!items.length) throw new Error("These words aren't on your cards any more.")
    start(items, MODE_FOR[skill])
  }

  let pickingVoice = $state(false)

  let ready = $state(false)
  void serverReady.then(() => {
    ready = true
    void loadVoice()
  })
  void syncHistory()
</script>

<!-- Voices may have been changed on another device meanwhile. -->
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && void loadVoice(true)} />

<main>
  {#if session && !server.noRoom}<SessionBar plan={session.plan} at={session.at} done={stepDone} waiting={phase === 'wait' || (phase === 'review' && settling)} onnext={nextStep} onend={endSession} />{/if}
  {#if server.noRoom}
    <NoRoom />
  {:else if !ready}
    <!-- Asking the server who you are takes a moment; don't flash a page you may not see. -->
  {:else if server.loginNeeded && phase === 'setup'}
    <Login />
  {:else if phase === 'review'}
    <ReviewPage onclose={session ? nextStep : toSetup} limit={session?.plan[session.at].count} onfinish={session ? finishStep : undefined} onsettling={(yes) => (settling = yes)} onvoices={() => (pickingVoice = true)} />
  {:else if phase === 'duel' && session?.pair}
    <div class="narrow"><Duel a={session.pair.a} b={session.pair.b} onclose={endSession} onfinish={finishStep} /></div>
  {:else if phase === 'wait'}
    <p class="muted" role="status">Picking your words…</p>
  {:else if phase === 'progress'}
    <ProgressPage onclose={toSetup} onwater={water} onlength={() => practiceLength()} onmove={() => moves++} />
  {:else if phase === 'setup'}
    <!-- A session leads from one thing to the next by itself. -->
    {#if !session}
    <header>
      <nav aria-label="Main">
        <button aria-current={settings.sourceId === 'today'} onclick={() => openTab('today')}>Garden</button>
        <button aria-current={practicing} onclick={() => openTab(PRACTICE.some((s) => s.id === settings.practice) ? settings.practice : 'kana')}>Practice</button>
        <button aria-current={settings.sourceId === 'story'} onclick={() => openTab('story')}>Read</button>
      </nav>
      <SettingsMenu onvoices={() => (pickingVoice = true)} />
    </header>
    {#if practicing}
      <nav class="practice bleed" aria-label="Practice">
        {#each PRACTICE as s (s.id)}<button aria-current={s.id === settings.sourceId} onclick={() => openTab(s.id)}>{s.name}</button>{/each}
      </nav>
    {/if}
    {/if}
    {#if settings.sourceId === 'today'}
      <TodayPage
        onreview={() => { moves++; phase = 'review' }} onsentences={practice} onopen={open} ontab={openTab} onsession={startSession}
        ondrill={(items, what) => { start(items, MODE_FOR[STEP_SKILL[what]]); step = what }}
        onprogress={() => { moves++; phase = 'progress'; window.scrollTo({ top: 0 }) }}
      />
    {:else if settings.sourceId === 'sentences'}
      {#key sentences}
        <div class="narrow"><SentencesPage grammar={sentences?.grammar} count={sentences?.count} both={!!session} autostart={!!sentences} onfinish={finishStep} /></div>
      {/key}
    {:else if settings.sourceId === 'builder'}
      <div class="narrow"><BuilderPage /></div>
    {:else if settings.sourceId === 'forms'}
      <div class="narrow"><FormsPage /></div>
    {:else if settings.sourceId === 'listen'}
      <div class="narrow"><ListenPage {autostart} count={session?.plan[session.at].count} onfinish={finishStep} /></div>
    {:else if settings.sourceId === 'story'}
      <!-- May come late, when another step is under way already. -->
      <StoryPage {autostart} onfinish={() => markDone('story')} />
    {:else if settings.sourceId === 'mixups'}
      <MixupsPage />
    {:else}
      <Setup onstart={(items) => start(items)} />
    {/if}
    {#if credits().length && settings.sourceId !== 'today'}<footer>{credits().join(', ')}</footer>{/if}
  {:else}
    {#if phase === 'results' && result}
      <Results
        {result}
        showMissed={!mode.keepMountedOnFinish}
        skill={mode.skill}
        onretry={() => { stepDone = false; start(result!.items.filter((r) => !r.firstTry).map((r) => r.item), ownMode) }}
        onagain={() => start(items, ownMode)}
        onback={toSetup}
        onlength={session ? undefined : practiceLength}
        onnext={session ? nextStep : undefined}
      />
    {/if}
    {#if phase === 'quiz' || mode.keepMountedOnFinish}
      {#key runId}
        <Mode {items} {options} showScriptLabel={settings.showScriptLabel} onfinish={finish} onquit={toSetup} />
      {/key}
    {/if}
  {/if}
</main>
<Celebrate />
{#if cardsDialog.open && !server.noRoom}<CardsDialog onclose={() => (cardsDialog.open = false)} />{/if}
{#if pickingVoice && !server.noRoom}<VoicePicker onclose={() => (pickingVoice = false)} />{/if}

<style>
  main { min-height: 100dvh; display: flex; flex-direction: column; padding-top: 8px; }
  /* Buttons on their own aren't as wide as the page. */
  main > :global(.btn), main > :global(.link) { align-self: flex-start; }
  header { display: flex; align-items: center; gap: 24px; margin-bottom: 8px; }
  nav { display: flex; gap: clamp(16px, 4vw, 28px); min-width: 0; }
  nav button { flex: none; min-height: 44px; padding: 0; font: inherit; font-size: 1.05rem; color: var(--muted); background: none; border: 0; white-space: nowrap; cursor: pointer; }
  nav button:hover { color: var(--fg); }
  nav button[aria-current='true'] { color: var(--fg); font-weight: 700; }
  .practice { gap: 20px; overflow-x: auto; scrollbar-width: none; margin-bottom: 14px; }
  /* Every tab starts at the same height, with text or without. */
  .practice + :global(p), .practice + :global(.narrow) > :global(p:first-child) { margin-top: 0; }
  .practice button { font-size: 1rem; border-bottom: 3px solid transparent; }
  .practice button[aria-current='true'] { border-color: var(--accent); }
  /* All of them in sight, rather than some of them off to the side. */
  @media (max-width: 560px) { .practice { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 0 12px; } .practice button { justify-self: start; } }
  footer { padding: 28px 0 16px; text-align: center; font-size: 0.8rem; color: var(--muted); }
</style>
