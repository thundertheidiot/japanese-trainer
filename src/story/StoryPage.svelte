<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { StoryEpisode, StoryState, StorySteer } from '../../server/types'
  import { studyDay } from '../../server/schedule'
  import { loadVoice } from '../voice/voice.svelte'
  import { server, serverReady, story, syncHistory } from '../lib/server.svelte'
  import Episode from './Episode.svelte'
  import GrammarList from './GrammarList.svelte'
  import Steer from './Steer.svelte'
  import { storyWords } from './words'

  /** `autostart` writes today's episode if it isn't there yet (used from Today). */
  let { autostart = false, onfinish }: { autostart?: boolean; onfinish?: () => void } = $props()

  const POLL_MS = 3000

  let ready = $state(false)
  let info = $state.raw<StoryState | null>(null)
  let shown = $state.raw<StoryEpisode | null>(null)
  /** Wishes for the story that aren't saved yet. */
  let draft = $state.raw<StorySteer | null>(null)
  let busy = $state(false)
  let error = $state('')
  let retry = () => {}
  /** Set when the page is left, so waiting for the episode ends too. */
  let gone = false
  onDestroy(() => (gone = true))

  const hasToday = $derived(!!info?.episodes.some((e) => e.day === info!.today))
  const others = $derived(info?.episodes.filter((e) => e.day !== shown?.day) ?? [])

  async function attempt(work: () => Promise<void>, again: () => void) {
    busy = true
    error = ''
    retry = again
    try {
      await work()
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    busy = false
  }

  /** Waits for an episode being written, here or on another device, and opens it. */
  async function wait() {
    let failures = 0
    while (info?.writing && !gone) {
      await new Promise((r) => setTimeout(r, POLL_MS))
      try {
        info = await story.state()
        failures = 0
      } catch (e) {
        // The server goes on writing while a phone is briefly offline.
        if (++failures >= 5) throw e
      }
    }
    if (gone) return
    if (info?.error) throw new Error(info.error)
    if (hasToday) shown = await story.episode(info!.today)
    // Somebody new may have joined, and wants a voice.
    void loadVoice(true)
  }

  async function saveSteer() {
    const sent = draft
    if (!sent) return
    info = { ...(await story.steer(sent)), error: '' }
    if (draft === sent) draft = null
  }

  const load = (write: boolean): Promise<void> =>
    attempt(async () => {
      info = await story.state()
      if (write && !info.writing && !hasToday) {
        await saveSteer()
        const words = await storyWords()
        // The next grammar point depends on the latest answers.
        await syncHistory()
        info = await story.write(words)
      }
      // An old failure is no news when only looking.
      if (!write && info.error) info = { ...info, error: '' }
      await wait()
    }, () => load(write || !!info?.error))

  const open = (day: string): Promise<void> =>
    attempt(async () => {
      shown = await story.episode(day)
      window.scrollTo({ top: 0 })
    }, () => open(day))

  void serverReady.then(() => {
    ready = true
    if (server.online && (server.ai || !server.loginNeeded)) void load(autostart && !!server.ai)
  })

  /** Reading past 4am finishes yesterday's episode, not the new day's. */
  async function finished(day: string) {
    try {
      info = await story.state()
    } catch {
      // Offline: go by this device's clock.
      return void (day === studyDay() && onfinish?.())
    }
    if (day === info.today) onfinish?.()
  }

  /** Left open overnight, there may be a new day to write for. */
  async function onvisibilitychange() {
    if (document.visibilityState !== 'visible' || busy || !info || gone) return
    const latest = await story.state().catch(() => null)
    if (latest && !busy && !gone) info = { ...latest, error: '' }
  }

  const date = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
</script>

<svelte:document {onvisibilitychange} />

{#snippet rest()}
  {#if shown && !hasToday && server.ai}
    <p><button class="btn small" disabled={busy} onclick={() => { shown = null; void load(true) }}>Write today's episode</button></p>
  {/if}
  {#if info && server.ai}<Steer saved={info.steer} bind:draft disabled={busy} onsave={saveSteer} />{/if}
  {#if others.length}
    <details class="past">
      <summary>{shown ? 'Other' : 'Earlier'} episodes ({others.length})</summary>
      <ul>
        {#each others as e (e.day)}
          <li><button class="link" disabled={busy} onclick={() => open(e.day)}>{e.number}. {e.title}</button> <span class="muted">{date(e.day)}</span></li>
        {/each}
      </ul>
    </details>
  {/if}
  <GrammarList />
{/snippet}

<div class="story">
  {#if error}
    <div class="error-box" role="alert">
      <p>{error}</p>
      <button class="btn small ghost" onclick={() => retry()}>Try again</button>
    </div>
  {/if}

  {#if ready && !server.ai}
    <p class="muted">
      {server.member ? "This needs the AI, which isn't part of your account." : server.online ? 'The server has no AI model set up.' : 'This needs the trainer\'s server, which isn\'t running here.'}
      {#if !server.member}See “Server” in docs/guide.md.{/if}
    </p>
  {/if}

  {#if shown}
    {#key shown.day}
      <Episode episode={shown} fresh={shown.day === info?.today} onfinish={() => finished(shown!.day)}>
        {@render rest()}
      </Episode>
    {/key}
  {:else if info?.writing || (busy && ready && !hasToday)}
    <p class="muted" role="status">{info?.writing ? 'Writing today\'s episode and checking its words. This can take a few minutes; you can leave and come back.' : 'Loading…'}</p>
  {:else if info && server.ai && !hasToday && !error}
    <p class="muted">A story that goes on day by day, written with the words on your cards. Each episode has at most one new piece of grammar.</p>
    <button class="btn" disabled={busy} onclick={() => load(true)}>Write today's episode</button>
  {/if}
  {#if info && !info.writing && !shown}{@render rest()}{/if}
</div>

<style>
  /* Explanations mix English with Japanese. */
  .story { font-family: var(--font-ui), var(--font-jp); }
  .past { margin-top: 24px; }
  summary { cursor: pointer; padding: 6px 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .link { font-size: 1rem; text-align: left; padding: 6px 0; margin: 0; }
</style>
