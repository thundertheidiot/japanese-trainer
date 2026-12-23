<script lang="ts">
  const error = new URLSearchParams(location.search).get('login-error')
  if (error) history.replaceState(null, '', location.pathname)
</script>

<div class="login">
  <h1 class="jp">日本語</h1>
  {#if error}<p class="error" role="alert">{error}</p>{:else}<p>Log in to see your words and progress.</p>{/if}
  <a class="btn" href="/auth/login">Log in</a>
</div>

<style>
  .login { min-height: 70vh; display: grid; place-content: center; justify-items: center; gap: 8px; text-align: center; }
  h1 { font-size: 3rem; margin: 0; }
  p { color: var(--muted); margin: 0 0 12px; }
  .error { color: var(--bad); font-weight: 600; }
  a { text-decoration: none; }
</style>
