<script lang="ts">
  import type { CardsState, SyncState } from '../../server/types'
  import { cardsApi } from '../lib/server.svelte'

  /** The sync server that Anki's own apps can use as well. */
  let { sync, total, onchange }: {
    sync: SyncState
    /** How many cards there are here. */
    total: number
    onchange: (now: CardsState) => void
  } = $props()

  // svelte-ignore state_referenced_locally
  let address = $state(sync.server)
  let username = $state('')
  let password = $state('')
  let busy = $state(false)
  let error = $state('')

  async function run(change: () => Promise<CardsState>) {
    if (busy) return
    busy = true
    error = ''
    try {
      onchange(await change())
      password = ''
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      busy = false
    }
  }

  function connect(e: SubmitEvent) {
    e.preventDefault()
    void run(() => cardsApi.connect(address, username, password))
  }

  // Says when the recordings have arrived.
  $effect(() => {
    if (!sync.media) return
    const timer = setInterval(() => busy || void cardsApi.state().then(onchange, () => {}), 2000)
    return () => clearInterval(timer)
  })

  const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

<h3>Sync with the Anki app</h3>
{#if error}<p class="bad" role="alert">{error}</p>{/if}
{#if !sync.username}
  <p class="muted">With an Anki sync server you can review the same cards here and in Anki. Not AnkiWeb, which only allows Anki itself.</p>
  <form onsubmit={connect}>
    <label>Sync server <input class="text-input" bind:value={address} placeholder="sync.example.com" autocapitalize="off" autocorrect="off" spellcheck="false" required /></label>
    <label>Username <input class="text-input" bind:value={username} autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" required /></label>
    <label>Password <input class="text-input" type="password" bind:value={password} autocomplete="off" required /></label>
    <button class="btn" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
  </form>
{:else}
  <p>{sync.username} on {sync.server.replace(/^https?:\/\/|\/$/g, '')}</p>
  {#if sync.choose}
    <p><strong>The cards here and on the sync server don't match.</strong> That happens the first time, and after big changes to a deck. Which ones do you want to keep? The others are replaced, with their history.</p>
    <div class="row">
      <button class="btn small" disabled={busy} onclick={() => run(() => cardsApi.sync('there'))}>Keep the {total} here</button>
      <button class="btn small" disabled={busy} onclick={() => run(() => cardsApi.sync('here'))}>Keep the sync server's</button>
    </div>
  {:else}
    <p class="muted" role="status">
      {#if busy}Syncing…
      {:else if sync.error}<span class="bad">{sync.error}</span>
      {:else if sync.last}Synced {when(sync.last)}{sync.media ? '. Recordings and pictures are still on their way.' : ''}
      {/if}
    </p>
  {/if}
  <div class="row">
    {#if !sync.choose}<button class="btn small ghost" disabled={busy} onclick={() => run(() => cardsApi.sync())}>Sync now</button>{/if}
    <button class="link" disabled={busy} onclick={() => run(cardsApi.disconnect)}>Disconnect</button>
  </div>
{/if}

<style>
  h3 { font-size: 1rem; margin: 8px 0 -6px; }
  p { margin: 0; overflow-wrap: anywhere; }
  form { display: grid; gap: 10px; }
  label { display: grid; gap: 4px; font-size: 0.9rem; color: var(--muted); }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
  .btn { justify-self: start; }
  .bad { color: var(--bad); }
</style>
