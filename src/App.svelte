<script lang="ts">
  import Results from './components/Results.svelte'
  import ThemeToggle from './components/ThemeToggle.svelte'
  import { recordRun } from './lib/history.svelte'
  import type { QuizItem, QuizResult } from './lib/quiz/types'
  import { currentModeId, settings } from './lib/settings.svelte'
  import { getMode, resolveOptions } from './modes/registry'
  import { SOURCES, getSource } from './sources/registry'

  type Phase = 'setup' | 'quiz' | 'results'

  let phase = $state<Phase>('setup')
  let items = $state<QuizItem[]>([])
  let result = $state<QuizResult | null>(null)
  /** Bumped on every start so the mode component remounts fresh. */
  let runId = $state(0)

  const source = $derived(getSource(settings.sourceId))
  const Setup = $derived(source.setup)
  const mode = $derived(getMode(currentModeId(), settings.sourceId))
  const Mode = $derived(mode.component)
  const options = $derived(resolveOptions(mode, settings.modeOptions[mode.id]))

  function start(next: QuizItem[]) {
    items = next
    result = null
    runId++
    phase = 'quiz'
    window.scrollTo({ top: 0 })
  }

  function finish(r: QuizResult) {
    if (settings.trackProgress) recordRun(r)
    result = r
    phase = 'results'
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const toSetup = () => (phase = 'setup')
</script>

<main>
  {#if phase === 'setup'}
    <header>
      <h1>Japanese Practice</h1>
      <div class="right">
        <nav class="tabs" aria-label="Content">
          {#each SOURCES as s (s.id)}
            <button class:on={s.id === source.id} aria-current={s.id === source.id} onclick={() => (settings.sourceId = s.id)}>
              {s.name}
            </button>
          {/each}
        </nav>
        <ThemeToggle />
      </div>
    </header>
    <Setup onstart={start} />
  {:else}
    {#if phase === 'results' && result}
      <Results
        {result}
        showMissed={!mode.keepMountedOnFinish}
        choiceAnswers={mode.choiceAnswers}
        onretry={() => start(result!.items.filter((r) => !r.firstTry).map((r) => r.item))}
        onagain={() => start(items)}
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

<style>
  main { max-width: 1000px; margin: 0 auto; padding: 24px 16px 64px; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; }
  h1 { font-size: 1.6rem; margin: 0; }
  .right { display: flex; gap: 8px; align-items: center; }
  .tabs { display: flex; background: var(--chip); border-radius: 10px; padding: 3px; }
  .tabs button {
    font: inherit; font-weight: 600; border: 0; background: none; color: var(--muted);
    padding: 7px 18px; border-radius: 8px; cursor: pointer;
  }
  .tabs button.on { background: var(--card); color: var(--fg); box-shadow: 0 1px 3px rgb(0 0 0 / 0.12); }
</style>
