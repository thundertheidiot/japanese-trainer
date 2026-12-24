<script lang="ts">
  import { onMount } from 'svelte'
  import type { AiModels, AiTask } from '../../server/types'
  import Instructions from './Instructions.svelte'
  import { aiModels, chooseModel, server } from '../lib/server.svelte'

  /** Which AI model does what, and what it's told. The same on all devices. */
  const TASKS: { id: AiTask; label: string; hint: string }[] = [
    { id: 'story', label: 'Story', hint: 'From the next episode on.' },
    { id: 'sentences', label: 'Sentences and answers', hint: 'From the next conversation on: tomorrow, or after Start fresh on the Sentences page.' },
    ...(server.tutor ? [{ id: 'tutor' as const, label: 'Story tutor', hint: 'For episodes you haven\'t asked about yet.' }] : []),
  ]

  let info = $state.raw<AiModels | null>(null)
  let error = $state('')
  let saving = $state(false)

  async function attempt(work: () => Promise<void>) {
    error = ''
    try {
      await work()
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
  }
  onMount(() => void attempt(async () => void (info = await aiModels())))

  async function choose(task: AiTask, select: HTMLSelectElement) {
    saving = true
    await attempt(async () => void (info = { ...info!, ...(await chooseModel(task, select.value || null)) }))
    // Shows what is saved, also when saving failed.
    select.value = info!.chosen[task] ?? ''
    saving = false
  }

  /** One that was picked earlier stays in the list, even if the service has dropped it. */
  const options = (task: AiTask) => [...new Set([...(info?.chosen[task] ? [info.chosen[task]] : []), ...(info?.models ?? [])])]
</script>

<div class="models">
  <p class="head">AI</p>
  {#if info}
    {#each TASKS as t (t.id)}
      <div>
      <label>{t.label}
        <select value={info.chosen[t.id] ?? ''} disabled={saving} onchange={(e) => choose(t.id, e.currentTarget)}>
          <option value="">Standard ({info.standard})</option>
          {#each options(t.id) as m (m)}<option value={m}>{m}</option>{/each}
        </select>
      </label>
      <Instructions task={t.id} label={t.label} hint={t.hint} saved={info.instructions[t.id] ?? ''} />
      </div>
    {/each}
    {#if info.error}<p class="bad" role="alert">Couldn't list the models: {info.error}</p>{/if}
  {:else if !error}
    <p class="muted" role="status">Loading…</p>
  {/if}
  {#if error}<p class="bad" role="alert">{error}</p>{/if}
</div>

<style>
  .models { display: grid; gap: 10px; }
  .head { font-weight: 600; }
  p { margin: 0; }
  label { display: grid; gap: 4px; }
  select { min-width: 0; width: 100%; }
  .bad { color: var(--bad); overflow-wrap: anywhere; }
</style>
