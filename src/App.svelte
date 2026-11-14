<script lang="ts">
  import Results from './components/Results.svelte'
  import Setup from './components/Setup.svelte'
  import { buildPool } from './lib/quiz/selection'
  import type { QuizItem, QuizResult } from './lib/quiz/types'
  import { settings } from './lib/settings.svelte'
  import { getMode, resolveOptions } from './modes/registry'

  type Phase = 'setup' | 'quiz' | 'results'

  let phase = $state<Phase>('setup')
  let items = $state<QuizItem[]>([])
  let result = $state<QuizResult | null>(null)
  /** Bumped on every start so the mode component remounts fresh. */
  let runId = $state(0)

  const mode = $derived(getMode(settings.modeId))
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
    result = r
    phase = 'results'
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const toSetup = () => (phase = 'setup')
</script>

<main>
  {#if phase === 'setup'}
    <Setup onstart={() => start(buildPool(settings.selection))} />
  {:else}
    {#if phase === 'results' && result}
      <Results
        {result}
        showMissed={!mode.keepMountedOnFinish}
        onretry={() => start(result!.items.filter((r) => !r.firstTry).map((r) => r.item))}
        onagain={() => start(items)}
        onback={toSetup}
      />
    {/if}
    {#if phase === 'quiz' || mode.keepMountedOnFinish}
      {#key runId}
        <Mode
          {items}
          {options}
          showScriptLabel={settings.showScriptLabel}
          onfinish={finish}
          onquit={toSetup}
        />
      {/key}
    {/if}
  {/if}
</main>

<style>
  main { max-width: 1000px; margin: 0 auto; padding: 24px 16px 64px; }
</style>
