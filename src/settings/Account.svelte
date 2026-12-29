<script lang="ts">
  import { logout, server } from '../lib/server.svelte'
  import Members from './Members.svelte'
  import { settingsPage } from './page.svelte'

  let { active }: {
    /** Whether it's the section on screen. */
    active: boolean
  } = $props()
</script>

<h2 tabindex="-1">Account</h2>
<p>{server.user}</p>
<div class="buttons">
  <button class="btn ghost" disabled={settingsPage.importing} onclick={() => logout()}>Log out</button>
  <button class="link" disabled={settingsPage.importing} onclick={() => logout({ everywhere: true })}>Log out everywhere</button>
</div>
{#if !server.member && active}<Members />{/if}
