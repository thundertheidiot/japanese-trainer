<script lang="ts">
  import type { CardsState, SyncState } from '../../server/types'
  import { cardsApi } from '../lib/server.svelte'

  /** The sync server that Anki's own apps can use as well. */
  let { sync, total, write, blocked, onlook }: {
    sync: SyncState
    /** How many cards there are here. */
    total: number
    /** Makes a change to the cards; throws when it doesn't work. */
    write: (change: () => Promise<CardsState>) => Promise<void>
    /** Something else is changing them. */
    blocked: boolean
    /** Called with how things are now, when nothing was changed here. */
    onlook: (now: CardsState) => void
  } = $props()

  // svelte-ignore state_referenced_locally
  let address = $state(sync.server)
  let username = $state('')
  let password = $state('')
  let working = $state(false)
  const busy = $derived(working || blocked)
  let error = $state('')

  async function run(change: () => Promise<CardsState>) {
    if (busy) return
    working = true
    error = ''
    try {
      await write(change)
      password = ''
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      working = false
    }
  }

  function connect(e: SubmitEvent) {
    e.preventDefault()
    void run(() => cardsApi.connect(address, username, password))
  }

  // Says when the recordings have arrived.
  $effect(() => {
    if (!sync.media) return
    const timer = setInterval(() => busy || void cardsApi.state().then(onlook, () => {}), 2000)
    return () => clearInterval(timer)
  })

  const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

<h3>Sync with the Anki app</h3>
{#if error}<p class="bad" role="alert">{error}</p>{/if}
{#if !sync.username}
  <p class="muted">Needs your own Anki sync server. AnkiWeb doesn't work.</p>
  <form onsubmit={connect}>
    <label class="field"><span>Sync server</span><input class="text-input" bind:value={address} placeholder="sync.example.com" autocapitalize="off" autocorrect="off" spellcheck="false" required /></label>
    <label class="field"><span>Username</span><input class="text-input" bind:value={username} autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" required /></label>
    <label class="field"><span>Password</span><input class="text-input" type="password" bind:value={password} autocomplete="off" required /></label>
    <button class="btn" disabled={busy}>{working ? 'Connecting…' : 'Connect'}</button>
  </form>
{:else}
  <p>{sync.username} on {sync.server.replace(/^https?:\/\/|\/$/g, '')}</p>
  {#if sync.choose}
    <p><strong>The cards here and on the sync server don't match.</strong> Which ones do you want to keep? The others are replaced, with their history.</p>
    <div class="buttons">
      <button class="btn small" disabled={busy} onclick={() => run(() => cardsApi.sync('there'))}>Keep the {total} here</button>
      <button class="btn small" disabled={busy} onclick={() => run(() => cardsApi.sync('here'))}>Keep the sync server's</button>
    </div>
  {:else}
    <p class="muted" role="status">
      {#if working}Syncing…
      {:else if sync.error}<span class="bad">{sync.error}</span>
      {:else if sync.last}Synced {when(sync.last)}{sync.media ? '. Media is still loading.' : ''}
      {/if}
    </p>
  {/if}
  <div class="buttons">
    {#if !sync.choose}<button class="btn small ghost" disabled={busy} onclick={() => run(() => cardsApi.sync())}>Sync now</button>{/if}
    <button class="link" disabled={busy} onclick={() => run(cardsApi.disconnect)}>Disconnect</button>
  </div>
{/if}
