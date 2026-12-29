<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import type { AiTask } from '../../server/types'
  import { saveInstructions } from '../lib/server.svelte'
  import { beforeLeaving, track } from './page.svelte'

  /** What the learner always wants to tell the AI for one task. Saves by itself. */
  let { task, label, hint, saved }: { task: AiTask; label: string; hint: string; saved: string } = $props()

  const MAX = 4000
  let text = $state(untrack(() => saved))
  /** What the server has, as far as we know. */
  let sent = untrack(() => saved)
  let note = $state('')
  let failed = $state(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  /** One at a time, so an older text can't arrive last. */
  let saving = Promise.resolve(true)
  let open = $state(false)

  function save() {
    clearTimeout(timer)
    saving = saving.then(async () => {
      const now = text
      if (now === sent) return true
      note = 'Saving…'
      failed = false
      try {
        await saveInstructions(task, now)
        sent = now
        note = 'Saved'
        return true
      } catch (e) {
        failed = open = true
        note = `Not saved: ${e instanceof Error ? e.message : e}`
        return false
      }
    })
    track('ai', saving)
  }

  function oninput() {
    note = ''
    clearTimeout(timer)
    timer = setTimeout(save, 800)
  }
  onDestroy(beforeLeaving({ flush: save, discard: () => clearTimeout(timer) }))
  onDestroy(() => clearTimeout(timer))
</script>

<details bind:open>
  <summary>Instructions{#if text.trim()}{' '}<span class="muted">(set)</span>{/if}</summary>
  <textarea bind:value={text} {oninput} onblur={save} rows="5" maxlength={MAX} aria-label="Instructions for {label}"></textarea>
  <div class="below muted">
    <span>{hint}</span>
    <span>{text.length} / {MAX}</span>
  </div>
  {#if note}<p class:bad={failed} class:muted={!failed} role={failed ? 'alert' : 'status'}>{note} {#if failed}<button class="link" onclick={save}>Try again</button>{/if}</p>{/if}
</details>

<style>
  summary { display: list-item; padding: 10px 0; cursor: pointer; }
  /* 16px: iPhones zoom in on anything smaller. */
  textarea { display: block; width: 100%; padding: 10px 14px; border: 0; border-radius: 14px; background: var(--chip); color: inherit; font: inherit; font-size: 1rem; resize: vertical; }
  .below { display: flex; justify-content: space-between; gap: 16px; margin-top: 6px; font-size: 0.92rem; }
  .below span:last-child { flex: none; font-variant-numeric: tabular-nums; }
</style>
