<script lang="ts">
  import { onMount, tick } from 'svelte'
  import BuilderPage from './builder/BuilderPage.svelte'
  import FormsPage from './forms/FormsPage.svelte'
  import JishoPane from './jisho/JishoPane.svelte'
  import { canLookUp, jisho, lookUp, selectedText } from './jisho/jisho.svelte'
  import ListenPage from './listen/ListenPage.svelte'
  import MixupsPage from './mixups/MixupsPage.svelte'
  import StoryPage from './story/StoryPage.svelte'
  import Login from './components/Login.svelte'
  import NoRoom from './components/NoRoom.svelte'
  import Results from './components/Results.svelte'
  import { addLayer, backLayer, onpopstate, startBack } from './lib/back.svelte'
  import { hush } from './lib/speech.svelte'
  import { credits, loadVoice } from './voice/voice.svelte'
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
  import SensesPage from './senses/SensesPage.svelte'
  import { currentModeId, settings } from './lib/settings.svelte'
  import { getMode, MODES, resolveOptions } from './modes/registry'
  import SentencesPage from './sentences/SentencesPage.svelte'
  import PracticeFrame, { isPractice } from './practice/PracticeFrame.svelte'
  import { getSource } from './sources/registry'
  import TodayPage from './today/TodayPage.svelte'
  import { doneToday, markDone, type Step } from './today/done.svelte'
  import type { Pair } from './mixups/pairs'
  import Duel from './mixups/Duel.svelte'
  import SettingsPage from './settings/SettingsPage.svelte'
  import { openSettings, settingsPage } from './settings/page.svelte'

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
  /** Set when Today sends you to a tab that begins by itself. */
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
  const practicing = $derived(isPractice(settings.sourceId))
  /** A narrow window shows the list of what there is to practice, or one of its pages. */
  let opened = $state(false)
  /** The page has a round of its own under way. */
  let playing = $state(false)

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
    playing = false
    opened = true
    settings.sourceId = id
    if (practicing) settings.practice = id
    if (id === 'anki' || id === 'vocab') settings.wordsFrom = id
  }

  const narrow = matchMedia('(max-width: 819.98px)')
  /** Goes from a page of the practice back to the list, when that's where it was opened. */
  let toList: () => void = () => (opened = false)

  /** Remembers where you are, for the Back button. False when it's where you're going. */
  function leaveFor(id: string, page = true): boolean {
    const from = { id: settings.sourceId, opened, toList, y: window.scrollY }
    if (from.id === id && (opened === page || !narrow.matches || !practicing)) return false
    const back = () => {
      remove()
      // From a page back to the list, that stays at what was open.
      openTab(!from.opened && practicing && isPractice(from.id) && narrow.matches ? settings.sourceId : from.id)
      opened = from.opened
      toList = from.toList
      void tick().then(() => window.scrollTo({ top: from.y }))
    }
    const remove = addLayer(back, () => goTo(id, page))
    toList = page && !from.opened && isPractice(from.id) && isPractice(id) ? back : () => (opened = false)
    return true
  }

  /** Opens a tab because you asked for it. */
  function goTo(id: string, page = true) {
    leaveFor(id, page)
    openTab(id)
    opened = page
  }

  function openPractice() {
    if (practicing && !opened) return
    goTo(isPractice(settings.practice) ? settings.practice : 'kana', false)
  }

  function open(id: 'listen' | 'story' | 'forms' | 'builder') {
    leaveFor(id)
    moves++
    step = id
    autostart = opened = true
    settings.sourceId = id
  }

  function practice(grammar?: string) {
    leaveFor('sentences')
    moves++
    step = 'sentences'
    sentences = { grammar }
    opened = true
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
      if (what === 'sentences') sentences = { count }
      else autostart = true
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
      forms: planned('forms'), builder: planned('builder'), listen: planned('listen'), sentences: planned('sentences'),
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

  const inSettings = $derived(!!settingsPage.section && !server.noRoom)
  // Then there is nothing to set, and the login is behind it.
  $effect(() => {
    if (server.loginNeeded) settingsPage.section = null
  })
  let reviewPage = $state<ReturnType<typeof ReviewPage>>()
  // Everything that takes the place of the tabs: a round, its results, a review, the progress, and all of a session as one.
  backLayer(() => phase !== 'setup' || !!session, () => (phase === 'review' && !session && reviewPage ? reviewPage.back() : toSetup()))
  onMount(startBack)

  /** What is open now, by name, or null where there is no way to the settings. */
  const place = () => {
    if (phase === 'review') return 'Review'
    if (phase !== 'setup' || session || playing || server.loginNeeded) return null
    return settings.sourceId === 'today' ? 'Garden' : practicing ? 'Practice' : 'Read'
  }
  /** The browser's Forward button, after its Back button left the settings. */
  function settingsAgain() {
    const from = place()
    if (from) openSettings('general', from)
  }
  $effect(() => {
    if (!inSettings) return
    // What was still being looked up shouldn't start behind it.
    moves++
    hush()
  })

  function lookUpSelected() {
    const text = selectedText()
    lookUp(text, text)
  }
  /** Ctrl+K opens and closes the dictionary. While it's open, something newly selected is looked up instead. */
  async function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !canLookUp() || inSettings || document.querySelector('dialog[open]')) return
    e.preventDefault()
    // Held down, it would open and close all the time.
    if (e.repeat) return
    const text = selectedText()
    if (jisho.open && (!text || text === jisho.selected)) {
      jisho.open = false
      return
    }
    lookUpSelected()
    if (text) return
    await tick()
    document.querySelector<HTMLInputElement>('input[aria-label="Search Jisho"]')?.select()
  }

  let ready = $state(false)
  void serverReady.then(() => {
    ready = true
    void loadVoice()
  })
  void syncHistory()
</script>

<!-- Voices may have been changed on another device meanwhile. -->
<svelte:window {onkeydown} {onpopstate} />
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && void loadVoice(true)} />

<!-- The settings lie over the app, which stays as it was: leaving a review would end it. -->
<div hidden={inSettings} inert={inSettings}>
<main class:roomy={phase === 'setup' && !session} class:with-jisho={jisho.open && canLookUp()}>
  {#if session && !server.noRoom}<SessionBar plan={session.plan} at={session.at} done={stepDone} waiting={phase === 'wait' || (phase === 'review' && settling)} onnext={nextStep} onend={endSession} />{/if}
  {#if server.noRoom}
    <NoRoom />
  {:else if !ready}
    <!-- Asking the server who you are takes a moment; don't flash a page you may not see. -->
  {:else if server.loginNeeded && phase === 'setup'}
    <Login />
  {:else if phase === 'review'}
    <ReviewPage bind:this={reviewPage} onclose={session ? nextStep : toSetup} limit={session?.plan[session.at].count} onfinish={session ? finishStep : undefined} onsettling={(yes) => (settling = yes)} />
  {:else if phase === 'duel' && session?.pair}
    <div class="narrow"><Duel a={session.pair.a} b={session.pair.b} onclose={endSession} onfinish={finishStep} /></div>
  {:else if phase === 'wait'}
    <p class="muted" role="status">Picking your words…</p>
  {:else if phase === 'progress'}
    <ProgressPage onclose={toSetup} onwater={water} onlength={() => practiceLength()} onmove={() => moves++} />
  {:else if phase === 'setup'}
    <!-- A session leads from one thing to the next by itself, and a round has its own way out. -->
    {#if !session && !playing}
    <header>
      <nav aria-label="Main">
        <button aria-current={settings.sourceId === 'today'} onclick={() => goTo('today')}>Garden</button>
        <button aria-current={practicing} onclick={openPractice}>Practice</button>
        <button aria-current={settings.sourceId === 'story'} onclick={() => goTo('story')}>Read</button>
      </nav>
      <div class="right">
        {#if canLookUp()}<button aria-label="Jisho" aria-keyshortcuts="Control+K" aria-expanded={jisho.open} onclick={() => (jisho.open ? (jisho.open = false) : lookUpSelected())}>Jisho <kbd class="keys">Ctrl+K</kbd></button>{/if}
        <button onclick={() => openSettings('general', place()!)}>Settings</button>
      </div>
    </header>
    {/if}
    {#if settings.sourceId === 'today'}
      <TodayPage
        onreview={() => { moves++; phase = 'review' }} onsentences={practice} onopen={open} ontab={goTo} onsession={startSession}
        ondrill={(items, what) => { start(items, MODE_FOR[STEP_SKILL[what]]); step = what }}
        onprogress={() => { moves++; phase = 'progress'; window.scrollTo({ top: 0 }) }}
      />
    {:else if settings.sourceId === 'story'}
      <!-- May come late, when another step is under way already. -->
      <StoryPage {autostart} onfinish={() => markDone('story')} />
    {:else}
      <PracticeFrame current={settings.sourceId} bind:opened solo={!!session || playing} onpick={goTo} onlist={() => toList()}>
        {#if settings.sourceId === 'sentences'}
          {#key sentences}<SentencesPage grammar={sentences?.grammar} count={sentences?.count} both={!!session} autostart={!!sentences} bind:playing onfinish={finishStep} />{/key}
        {:else if settings.sourceId === 'builder'}<BuilderPage {autostart} count={session?.plan[session.at].count} bind:playing onfinish={finishStep} />
        {:else if settings.sourceId === 'forms'}<FormsPage {autostart} count={session?.plan[session.at].count} bind:playing onfinish={finishStep} />
        {:else if settings.sourceId === 'senses'}<SensesPage bind:playing />
        {:else if settings.sourceId === 'listen'}<ListenPage {autostart} count={session?.plan[session.at].count} bind:playing onfinish={finishStep} />
        {:else if settings.sourceId === 'mixups'}<MixupsPage bind:playing />
        {:else}<Setup onstart={(items) => start(items)} />{/if}
      </PracticeFrame>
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
{#if jisho.open && canLookUp()}<JishoPane />{/if}
<Celebrate />
</div>
{#if inSettings}<SettingsPage again={settingsAgain} />{/if}

<style>
  main { min-height: 100dvh; display: flex; flex-direction: column; padding-top: 8px; }
  /* Buttons on their own aren't as wide as the page. */
  main > :global(.btn), main > :global(.link) { align-self: flex-start; }
  header { display: flex; align-items: center; gap: clamp(12px, 3vw, 24px); margin-bottom: 8px; }
  .right { display: flex; margin-left: auto; gap: clamp(12px, 3vw, 24px); }
  .right > button { min-height: 44px; padding: 0; font: inherit; color: var(--muted); background: none; border: 0; cursor: pointer; }
  .right > button:hover, .right > button[aria-expanded='true'] { color: var(--fg); }
  .right kbd { margin-left: 4px; font: inherit; font-size: 0.8rem; color: var(--muted); }
  nav { display: flex; gap: clamp(16px, 4vw, 28px); min-width: 0; }
  nav button { flex: none; min-height: 44px; padding: 0; font: inherit; font-size: 1.05rem; color: var(--muted); background: none; border: 0; white-space: nowrap; cursor: pointer; }
  nav button:hover { color: var(--fg); }
  nav button[aria-current='true'] { color: var(--fg); font-weight: 700; }
  /* Room for the list and its page next to each other. The header stays where it is from one tab to the next. */
  .roomy { --pad: max(clamp(14px, 3vw, 40px), calc((100vw - 1360px) / 2)); }
  /* The dictionary is next to the page, or over its bottom. It takes the place of the story's tutor, whose question stays. */
  .with-jisho :global(.tutor) { display: none; }
  .with-jisho :global(.beside) { padding: 0; }
  @media (min-width: 1200px) {
    .with-jisho { --beside: max(var(--pad), calc(var(--jisho) + 60px)); padding-right: var(--beside); }
    .with-jisho :global(.bleed) { margin-right: calc(-1 * var(--beside)); padding-right: var(--beside); }
  }
  @media (max-width: 1199.98px) { .with-jisho { padding-bottom: 62dvh; } }
  footer { padding: 28px 0 16px; text-align: center; font-size: 0.8rem; color: var(--muted); }
</style>
