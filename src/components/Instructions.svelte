<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import type { AiTask } from '../../server/types'
  import { saveInstructions } from '../lib/server.svelte'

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
  let saving = Promise.resolve()

  function save() {
    clearTimeout(timer)
    saving = saving.then(async () => {
      const now = text
      if (now === sent) return
      note = 'Saving…'
      failed = false
      try {
        await saveInstructions(task, now)
        sent = now
        note = 'Saved'
      } catch (e) {
        failed = true
        note = `Not saved: ${e instanceof Error ? e.message : e}`
      }
    })
  }

  function oninput() {
    note = ''
    clearTimeout(timer)
    timer = setTimeout(save, 800)
  }
  // The menu can be closed right after typing.
  onDestroy(save)
</script>

<details>
  <summary>Instructions{#if text.trim()}{' '}<span class="muted">(set)</span>{/if}</summary>
  <textarea bind:value={text} {oninput} onblur={save} rows="5" maxlength={MAX} aria-label="Instructions for {label}" placeholder="What you'd otherwise tell it every time"></textarea>
  <p class="muted">{hint}</p>
  {#if note}<p class:bad={failed} role={failed ? 'alert' : 'status'}>{note}</p>{/if}
</details>

<style>
  summary { cursor: pointer; padding: 6px 0; font-size: 0.9rem; }
  /* 16px: iPhones zoom in on anything smaller. */
  textarea { display: block; font: inherit; font-size: 1rem; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; padding: 8px 12px; resize: vertical; width: 100%; }
  p { margin: 4px 0 0; font-size: 0.85rem; overflow-wrap: anywhere; }
  .bad { color: var(--bad); }
</style>
