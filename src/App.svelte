<script lang="ts">
  import ListenPage from './listen/ListenPage.svelte'
  import MixupsPage from './mixups/MixupsPage.svelte'
  import StoryPage from './story/StoryPage.svelte'
  import Login from './components/Login.svelte'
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
  import { itemsFor } from './today/today'
  import { ankiUrl, server, serverReady, syncHistory } from './lib/server.svelte'
  import ReviewPage from './review/ReviewPage.svelte'
  import { currentModeId, settings } from './lib/settings.svelte'
  import { getMode, MODES, resolveOptions } from './modes/registry'
  import SentencesPage from './sentences/SentencesPage.svelte'
  import { SOURCES, getSource } from './sources/registry'
  import TodayPage, { markDone, type Step } from './today/TodayPage.svelte'

  /** Words in one go from the garden. */
  const WATER = 15

  type Phase = 'setup' | 'quiz' | 'results' | 'review' | 'progress'

  let phase = $state<Phase>('setup')
  let items = $state<QuizItem[]>([])
  let result = $state<QuizResult | null>(null)
  /** Bumped on every start so the mode component remounts fresh. */
  let runId = $state(0)
  let startedAt = 0
  /** Today's step being worked on, ticked off when it's finished. */
  let step = $state<Step | null>(null)
  /** Set when Today sends you to the Sentences tab. */
  let sentences = $state<{ grammar?: string } | null>(null)
  /** Set when Today sends you to the Listen or Story tab. */
  let autostart = $state(false)

  // Always open on the day's plan.
  settings.sourceId = 'today'
  /** What the Practice tab holds. */
  const PRACTICE = [...SOURCES, { id: 'sentences', name: 'Sentences' }, { id: 'listen', name: 'Listening' }, { id: 'mixups', name: 'Mix-ups' }]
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
    hush()
    step = null
    sentences = null
    autostart = false
    settings.sourceId = id
    if (practicing) settings.practice = id
  }

  function open(id: 'listen' | 'story') {
    step = id
    autostart = true
    settings.sourceId = id
  }

  function practice(grammar?: string) {
    step = grammar ? 'grammar' : 'sentences'
    sentences = { grammar }
    settings.sourceId = 'sentences'
  }

  function finishStep() {
    if (step) markDone(step)
    step = null
  }

  function start(next: QuizItem[], modeId: string | null = null) {
    items = next
    ownMode = modeId
    result = null
    runId++
    startedAt = Date.now()
    phase = 'quiz'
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
    hush()
    step = null
    phase = 'setup'
  }

  /** Drills some of the plants in the garden that are due for a skill. */
  async function water(plants: Plant[], skill: Skill) {
    if (skill === 'listening') {
      toSetup()
      return open('listen')
    }
    const items = await itemsFor(plants.slice(0, WATER).map((p) => p.id), await ankiUrl())
    if (!items.length) throw new Error("These words can't be found any more. Is Anki running?")
    start(items, skill === 'meaning' ? 'meaning' : 'single')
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
  {#if !ready}
    <!-- Asking the server who you are takes a moment; don't flash a page you may not see. -->
  {:else if server.loginNeeded && phase === 'setup'}
    <Login />
  {:else if phase === 'review'}
    <ReviewPage onclose={toSetup} />
  {:else if phase === 'progress'}
    <ProgressPage onclose={toSetup} onwater={water} />
  {:else if phase === 'setup'}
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
    {#if settings.sourceId === 'today'}
      <TodayPage onreview={() => (phase = 'review')} ondrill={(items, skill) => { step = skill === 'meaning' ? 'drill' : 'readings'; start(items, skill === 'meaning' ? 'meaning' : null) }} onsentences={practice} onopen={open} ontab={openTab} onprogress={() => { phase = 'progress'; window.scrollTo({ top: 0 }) }} />
    {:else if settings.sourceId === 'sentences'}
      {#key sentences}
        <div class="narrow"><SentencesPage grammar={sentences?.grammar} autostart={!!sentences} onfinish={finishStep} /></div>
      {/key}
    {:else if settings.sourceId === 'listen'}
      <div class="narrow"><ListenPage {autostart} onfinish={finishStep} /></div>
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
        onretry={() => start(result!.items.filter((r) => !r.firstTry).map((r) => r.item), ownMode)}
        onagain={() => start(items, ownMode)}
        onback={toSetup}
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
{#if pickingVoice}<VoicePicker onclose={() => (pickingVoice = false)} />{/if}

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
  .practice button { font-size: 1rem; border-bottom: 3px solid transparent; }
  .practice button[aria-current='true'] { border-color: var(--accent); }
  /* All six in sight, rather than some of them off to the side. */
  @media (max-width: 560px) { .practice { display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 0 12px; } .practice button { justify-self: start; } }
  footer { padding: 28px 0 16px; text-align: center; font-size: 0.8rem; color: var(--muted); }
</style>
