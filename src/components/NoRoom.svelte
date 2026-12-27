<script lang="ts">
  import { logout } from '../lib/server.svelte'

  let error = $state('')
  const leave = () => logout().catch((e) => (error = e instanceof Error ? e.message : String(e)))
</script>

<div class="full" role="alert">
  <h1>This browser's storage is full</h1>
  <p>Somebody else used the trainer here before, and there is no room to keep their progress apart from yours. Nothing was changed.</p>
  <p>Use another browser, or log out so that they can log in again.</p>
  <button class="btn" onclick={leave}>Log out</button>
  {#if error}<p class="error">{error}</p>{/if}
</div>

<style>
  .full { min-height: 70vh; max-width: 30rem; margin: 0 auto; display: grid; place-content: center; justify-items: center; gap: 12px; text-align: center; }
  h1 { font-size: 1.5rem; margin: 0; }
  p { color: var(--muted); margin: 0; }
  .error { color: var(--bad); }
</style>
