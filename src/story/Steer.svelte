<script lang="ts">
  import type { StorySteer } from '../../server/types'

  /** `draft` holds changes that aren't saved yet, or null. */
  let { saved, draft = $bindable(), disabled, onsave }: {
    saved: StorySteer
    draft: StorySteer | null
    disabled: boolean
    onsave: () => Promise<void>
  } = $props()

  const now = $derived(draft ?? saved)
  let saving = $state(false)
  let error = $state('')

  async function save(e: SubmitEvent) {
    e.preventDefault()
    saving = true
    error = ''
    try {
      await onsave()
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    saving = false
  }

  // svelte-ignore state_referenced_locally
  let open = $state(!!now.text)
</script>

<details bind:open>
  <summary>Change where the story goes</summary>
  <form onsubmit={save}>
    <textarea rows="3" maxlength="500" aria-label="What you want from the story" placeholder="A trip to the sea, a mystery, less about food…"
      bind:value={() => now.text, (text) => (draft = { ...now, text })}></textarea>
    <label class="muted"><input type="checkbox" bind:checked={() => now.keep, (keep) => (draft = { ...now, keep })} /> Use for every episode, not just the next</label>
    <div class="actions">
      <button class="btn small" disabled={disabled || saving || !draft}>Save</button>
      <span class="muted" role="status">{#if !draft && saved.text}Saved for {saved.keep ? 'every episode' : 'the next episode'}.{/if}</span>
    </div>
    {#if error}<p class="error" role="alert">Couldn't save: {error}</p>{/if}
  </form>
</details>

<style>
  details { margin-top: 24px; }
  summary { cursor: pointer; padding: 6px 0; }
  textarea {
    font: inherit; width: 100%; padding: 8px 10px; margin: 6px 0; border-radius: 12px; border: 0;
    background: var(--chip); color: var(--fg); resize: vertical;
  }
  .actions { display: flex; align-items: center; gap: 12px; margin-top: 10px; }
  .error { color: var(--bad); font-weight: 600; }
</style>
