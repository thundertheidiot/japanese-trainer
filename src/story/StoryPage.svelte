<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { PremadeState, StoryEpisode, StoryState, StorySteer } from '../../server/types'
  import { studyDay } from '../../server/schedule'
  import { loadVoice } from '../voice/voice.svelte'
  import { premade, server, serverReady, story, syncHistory } from '../lib/server.svelte'
  import Episode from './Episode.svelte'
  import GrammarList from './GrammarList.svelte'
  import Steer from './Steer.svelte'
  import { settings } from '../lib/settings.svelte'
  import { storyWords } from './words'

  /** `autostart` writes today's episode if it isn't there yet (used from Today). */
  let { autostart = false, onfinish }: { autostart?: boolean; onfinish?: () => void } = $props()

  const POLL_MS = 3000

  let ready = $state(false)
  let info = $state.raw<StoryState | null>(null)
  let shown = $state.raw<StoryEpisode | null>(null)
  /** Wishes for the story that aren't saved yet. */
  let draft = $state.raw<StorySteer | null>(null)
  let stories = $state.raw<PremadeState['stories']>([])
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

  /** Waits for an episode being written, here or on another device, and opens it, or that of `day`. */
  async function wait(day?: string) {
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
    if (day || hasToday) shown = await story.episode(day ?? info!.today)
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

  /** Writes the episode of this day and all later ones again, then opens the first of them. */
  const rewrite = (from: string): Promise<void> =>
    attempt(async () => {
      const before = shown
      shown = null
      try {
        await saveSteer()
        info = await story.rewrite(from, await storyWords())
        await wait(from)
      } catch (e) {
        shown = before
        throw e
      }
    }, () => rewrite(from))

  function askRewrite(all: boolean) {
    const [latest] = info!.episodes
    const first = info!.episodes.at(-1)!
    const what = all ? `Write all ${info!.episodes.length} episodes again, from the start of the story` : `Write episode ${latest.number} again`
    if (confirm(`${what}? The old text, what you wrote back and the tutor chat are lost.`)) void rewrite(all ? first.day : latest.day)
  }

  const open = (day: string): Promise<void> =>
    attempt(async () => {
      shown = await story.episode(day)
      window.scrollTo({ top: 0 })
    }, () => open(day))

  const openPremade = (id: string): Promise<void> =>
    attempt(async () => {
      const { words, upcoming } = await storyWords(true)
      shown = await premade.open({ id, words, upcoming })
      window.scrollTo({ top: 0 })
      void loadVoice(true)
    }, () => openPremade(id))

  void serverReady.then(() => {
    ready = true
    if (server.online && !server.loginNeeded) void premade.state().then((s) => (stories = s.stories), () => {})
    if (server.online && (server.ai || !server.loginNeeded)) void load(autostart && !!server.ai)
  })

  /** Reading past 4am finishes yesterday's episode, not the new day's. */
  async function finished(day: string) {
    if (day.startsWith('story:')) {
      if (settings.trackProgress) await premade.read(day.slice('story:'.length)).then((s) => (stories = s.stories), () => {})
      return
    }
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
  {#if info?.episodes.length && server.ai}
    <p class="again">
      {#if shown?.day === info.episodes[0].day}<button class="btn small ghost" disabled={busy} onclick={() => askRewrite(false)}>Write this episode again</button>{/if}
      {#if info.episodes.length > 1}<button class="btn small ghost" disabled={busy} onclick={() => askRewrite(true)}>Write all episodes again</button>{/if}
    </p>
  {/if}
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
  {#if stories.length}
    <section>
      <h3>Premade stories</h3>
      <ul>
        {#each stories as s (s.id)}
          <li><button class="link" disabled={busy || shown?.day === `story:${s.id}`} onclick={() => openPremade(s.id)}>{s.title}</button> {#if s.read}<span class="muted">Read</span>{/if}</li>
        {/each}
      </ul>
    </section>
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

  {#if ready && !server.ai && !shown}
    <p class="muted">
      {server.member ? 'Your account has no AI.' : server.online ? 'No AI set up.' : "Can't reach the trainer's server."}
    </p>
  {/if}

  {#if shown}
    {#key shown}
      <Episode episode={shown} fresh={shown.day === info?.today} onfinish={() => finished(shown!.day)}>
        {@render rest()}
      </Episode>
    {/key}
  {:else if info?.writing || (busy && ready && !hasToday)}
    <p class="muted" role="status">{info?.rewriting && info.rewriting.of > 1 ? `Writing episode ${info.rewriting.at} of ${info.rewriting.of}. Each takes a few minutes.` : info?.rewriting ? 'Writing the episode again. This takes a few minutes.' : info?.writing ? 'Writing today\'s episode. This takes a few minutes.' : 'Loading…'}</p>
  {:else if info && server.ai && !hasToday && !error}
    <button class="btn" disabled={busy} onclick={() => load(true)}>Write today's episode</button>
  {/if}
  {#if info && !info.writing && !shown}{@render rest()}{/if}
</div>

<style>
  /* Explanations mix English with Japanese. */
  .story { font-family: var(--font-ui), var(--font-jp); }
  .past, section { margin-top: 24px; }
  h3 { font-size: 1.2rem; margin: 0 0 4px; }
  .again { display: flex; flex-wrap: wrap; gap: 8px; margin: 24px 0 0; }
  summary { cursor: pointer; padding: 6px 0; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .link { font-size: 1rem; text-align: left; padding: 6px 0; margin: 0; }
</style>
