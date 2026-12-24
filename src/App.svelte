<script lang="ts">
  import ListenPage from './listen/ListenPage.svelte'
  import MixupsPage from './mixups/MixupsPage.svelte'
  import StoryPage from './story/StoryPage.svelte'
  import Login from './components/Login.svelte'
  import Results from './components/Results.svelte'
  import ThemeToggle from './components/ThemeToggle.svelte'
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
  const TABS = [{ id: 'today', name: 'Today' }, { id: 'sentences', name: 'Sentences' }, { id: 'listen', name: 'Listen' }, { id: 'story', name: 'Story' }, { id: 'mixups', name: 'Mix-ups' }, ...SOURCES]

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
  }

  function open(id: 'listen' | 'story') {
    step = id
    autostart = true
    settings.sourceId = id
  }

  function practise(grammar?: string) {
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
      <h1>Japanese Practice</h1>
      <div class="right">
        <nav class="tabs" aria-label="Content">
          {#each TABS as s (s.id)}
            <button class:on={s.id === settings.sourceId} aria-current={s.id === settings.sourceId} onclick={() => openTab(s.id)}>
              {s.name}
            </button>
          {/each}
        </nav>
        {#if server.voice}<button class="voices" onclick={() => (pickingVoice = true)}>Voices</button>{/if}
        <ThemeToggle />
      </div>
    </header>
    {#if settings.sourceId === 'today'}
      <TodayPage onreview={() => (phase = 'review')} ondrill={(items, skill) => { step = skill === 'meaning' ? 'drill' : 'readings'; start(items, skill === 'meaning' ? 'meaning' : null) }} onsentences={practise} onopen={open} ontab={openTab} onprogress={() => { phase = 'progress'; window.scrollTo({ top: 0 }) }} />
    {:else if settings.sourceId === 'sentences'}
      {#key sentences}
        <SentencesPage grammar={sentences?.grammar} autostart={!!sentences} onfinish={finishStep} />
      {/key}
    {:else if settings.sourceId === 'listen'}
      <ListenPage {autostart} onfinish={finishStep} />
    {:else if settings.sourceId === 'story'}
      <!-- May come late, when another step is under way already. -->
      <StoryPage {autostart} onfinish={() => markDone('story')} />
    {:else if settings.sourceId === 'mixups'}
      <MixupsPage />
    {:else}
      <Setup onstart={(items) => start(items)} />
    {/if}
    {#if credits().length}<footer>{credits().join(', ')}</footer>{/if}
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
  main { max-width: 1000px; margin: 0 auto; padding: 24px 16px 64px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
  h1 { font-size: 1.6rem; margin: 0; }
  .right { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; max-width: 100%; }
  .tabs { display: flex; min-width: 0; max-width: 100%; overflow-x: auto; background: var(--chip); border-radius: 10px; padding: 3px; }
  .tabs button {
    font: inherit; font-weight: 600; border: 0; background: none; color: var(--muted); white-space: nowrap;
    padding: 7px 14px; border-radius: 8px; cursor: pointer;
  }
  .tabs button.on { background: var(--card); color: var(--fg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); }
  .voices { font: inherit; font-size: 0.9rem; font-weight: 600; color: var(--muted); background: var(--chip); border: 0; border-radius: 10px; padding: 10px 12px; cursor: pointer; }
  .voices:hover { color: var(--fg); }
  footer { margin-top: 32px; text-align: center; font-size: 0.8rem; color: var(--muted); font-family: var(--font-ui), var(--font-jp); }
  @media (max-width: 560px) {
    main { padding: 14px 12px 48px; }
    header { gap: 8px; }
    h1 { flex: 1; font-size: 1.15rem; }
    .right { display: contents; }
    .tabs { order: 1; width: 100%; }
    .tabs button { flex: 1 0 auto; padding: 9px 10px; font-size: 0.9rem; }
  }
</style>
