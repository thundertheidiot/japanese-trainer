<script lang="ts">
  import { untrack } from 'svelte'
  import type { PracticeConversation } from '../../server/types'
  import { freshConversation, practiceConversation } from '../lib/server.svelte'

  /** The conversation with the AI: its size, how long it stays cached, and a way out. Looks again when `after` changes. */
  let { after }: { after: unknown } = $props()

  let info = $state.raw<PracticeConversation | null>(null)
  /** When `info` arrived, by this device's clock. */
  let since = 0
  let now = $state(Date.now())
  let busy = $state(false)
  let error = $state('')
  /** Only the latest request counts. */
  let run = 0

  async function load(from: () => Promise<PracticeConversation | null>) {
    const mine = ++run
    const found = await from()
    if (mine !== run) return
    since = now = Date.now()
    info = found
  }

  const look = () => void load(practiceConversation).catch(() => {})

  $effect(() => {
    void after
    // Nice to know, but nothing to bother anybody with when it fails.
    untrack(look)
  })
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 10_000)
    return () => clearInterval(timer)
  })

  const passed = $derived(info ? now - since : 0)
  const left = $derived(info?.cacheLeft == null ? null : Math.max(0, info.cacheLeft - passed))
  const minutes = (ms: number) => Math.ceil(ms / 60_000)
  const size = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`)

  async function fresh() {
    busy = true
    error = ''
    try {
      await load(freshConversation)
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    busy = false
  }
</script>

<!-- It may have gone on, or ended, on another device. -->
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && look()} />

{#if info}
  <p class="muted">
    <span>
      AI conversation: {#if info.tokens}{size(info.tokens)} tokens, {size(info.cached)} from cache last time.{:else}{info.turns} {info.turns === 1 ? 'request' : 'requests'}.{/if}
      {#if left === null}Last used {Math.floor((info.age + passed) / 60_000)} min ago.
      {:else if left}Cached for {minutes(left)} more min.
      {:else}<strong>Cache expired.</strong>{/if}
    </span>
    <button class="link" disabled={busy} onclick={fresh}>Start fresh</button>
  </p>
{/if}
{#if error}<p class="bad" role="alert">Couldn't start fresh: {error}</p>{/if}

<style>
  p { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; margin: 24px 0 0; font-size: 0.85rem; }
  .bad { color: var(--bad); }
</style>
