<script lang="ts">
  import { onMount } from 'svelte'
  import type { AiModels, AiTask } from '../../server/types'
  import Instructions from './Instructions.svelte'
  import { track } from './page.svelte'
  import { aiModels, chooseModel, server } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'

  /** Which AI model does what, and what it's told. The same on all devices. */
  const TASKS: { id: AiTask; label: string; hint: string }[] = [
    { id: 'story', label: 'Story', hint: 'From the next episode on.' },
    { id: 'sentences', label: 'Sentences and answers', hint: 'From tomorrow, or after Start fresh under Translate sentences.' },
    ...(server.tutor ? [{ id: 'tutor' as const, label: 'Story tutor', hint: 'For episodes you haven\'t asked about yet.' }] : []),
  ]

  let info = $state.raw<AiModels | null>(null)
  let error = $state('')
  let saving = $state(false)

  /** Says whether it worked. */
  async function attempt(work: () => Promise<void>): Promise<boolean> {
    error = ''
    try {
      await work()
      return true
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      return false
    }
  }
  const load = () => attempt(async () => void (info = await aiModels()))
  onMount(() => void load())

  async function choose(task: AiTask, select: HTMLSelectElement) {
    saving = true
    const work = attempt(async () => void (info = { ...info!, ...(await chooseModel(task, select.value || null)) }))
    track('ai', work)
    await work
    // Shows what is saved, also when saving failed.
    select.value = info!.chosen[task] ?? ''
    saving = false
  }

  /** One that was picked earlier stays in the list, even if the service has dropped it. */
  const options = (task: AiTask) => [...new Set([...(info?.chosen[task] ? [info.chosen[task]] : []), ...(info?.models ?? [])])]
</script>

<h2 tabindex="-1">AI</h2>
<label class="check"><span>Always do AI checking<small>Premade sentences too</small></span><input type="checkbox" bind:checked={settings.sentences.alwaysAi} /></label>
{#if info}
  {#if info.error}<p class="bad" role="alert">Couldn't list the models: {info.error}</p>{/if}
  {#each TASKS as t (t.id)}
    <h3 id="ai-{t.id}">{t.label}</h3>
    <label class="field"><span>Model</span>
      <select aria-describedby="ai-{t.id}" value={info.chosen[t.id] ?? ''} disabled={saving} onchange={(e) => choose(t.id, e.currentTarget)}>
        <option value="">Standard ({info.standard})</option>
        {#each options(t.id) as m (m)}<option value={m}>{m}</option>{/each}
      </select>
    </label>
    <Instructions task={t.id} label={t.label} hint={t.hint} saved={info.instructions[t.id] ?? ''} />
  {/each}
{:else if !error}
  <p class="muted" role="status">Loading…</p>
{/if}
{#if error}<p class="bad" role="alert">{error} {#if !info}<button class="link" onclick={load}>Try again</button>{/if}</p>{/if}
