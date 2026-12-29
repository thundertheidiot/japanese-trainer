<script lang="ts">
  import { onMount } from 'svelte'
  import type { Member } from '../../server/types'
  import { members } from '../lib/server.svelte'

  /** Everybody else with an account, for the owner to log out. */

  let list = $state<Member[]>([])
  let error = $state('')
  let working = $state(true)

  async function run(ask: () => Promise<{ members: Member[] }>) {
    working = true
    error = ''
    try {
      list = (await ask()).members
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    } finally {
      working = false
    }
  }
  onMount(() => void run(members.list))

  const since = (at: number) => new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' })
  const logins = (n: number) => (n ? `${n} ${n === 1 ? 'login' : 'logins'}` : 'Not logged in')
</script>

{#if list.length || error}<h3>Members</h3>{/if}
{#if error}<p class="bad" role="alert">{error} <button class="link" disabled={working} onclick={() => run(members.list)}>Try again</button></p>{/if}
{#if list.length}
  <ul>
    {#each list as m (m.id)}
      <li>
        <span class="who">{m.name}<small>Since {since(m.created)} · <span role="status">{logins(m.logins)}</span></small></span>
        <button class="btn small ghost" disabled={working || !m.logins} aria-label="Log out {m.name}" onclick={() => run(() => members.logOut(m.id))}>Log out</button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; justify-content: space-between; align-items: center; gap: 16px; min-height: 54px; padding: 8px 0; border-bottom: 1px solid var(--line); }
  li:last-child { border-bottom: 0; }
  .who { min-width: 0; overflow-wrap: anywhere; }
  .btn { flex: none; }
</style>
