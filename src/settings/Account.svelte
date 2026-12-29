<script lang="ts">
  import { logout, server } from '../lib/server.svelte'
  import { settingsPage } from './page.svelte'
</script>

<h2 tabindex="-1">Account</h2>
<p>{server.user}</p>
<div class="buttons">
  <button class="btn ghost" disabled={settingsPage.importing} onclick={() => logout()}>Log out</button>
  <button class="link" disabled={settingsPage.importing} onclick={() => logout({ everywhere: true })}>Log out everywhere</button>
</div>
