<script lang="ts">
  import { onMount, tick } from 'svelte'
  import Plant from '../garden/Plant.svelte'
  import { server } from '../lib/server.svelte'
  import Account from './Account.svelte'
  import Ai from './Ai.svelte'
  import Cards from './Cards.svelte'
  import General from './General.svelte'
  import { discardAll, MARK, saveAll, settingsPage, type Section } from './page.svelte'
  import Voices from './Voices.svelte'

  /** All settings. What was open before is hidden behind it, see App.svelte. */

  const online = $derived(server.online && !server.loginNeeded)
  const sections = $derived<{ id: Section; name: string; about: string }[]>([
    { id: 'general', name: 'General', about: 'Appearance and practice' },
    ...(online ? [{ id: 'cards' as const, name: 'Cards', about: 'Decks, import and sync' }] : []),
    ...(online && server.voice ? [{ id: 'voices' as const, name: 'Voices', about: 'Story cast, speed and pitch' }] : []),
    ...(online && server.ai ? [{ id: 'ai' as const, name: 'AI', about: 'Models and instructions' }] : []),
    ...(online && server.user ? [{ id: 'account' as const, name: 'Account', about: server.user }] : []),
  ])
  const current = $derived(sections.some((s) => s.id === settingsPage.section) ? settingsPage.section! : 'general')
  /** They stay once they were opened, with what was typed there and what is still being sent. */
  let visited = $state<Partial<Record<Section, boolean>>>({})
  $effect.pre(() => void (visited[current] = true))

  let title: HTMLElement
  let sheet: HTMLElement
  let leaving = $state(false)
  /** Something couldn't be saved, so it's shown instead of thrown away. */
  let unsaved = $state(false)
  let reloading = false
  let top = $state(0)

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null
    const scrolled = window.scrollY
    // So the browser's Back button leads out of here. Its Forward button brings the entry along.
    if (history.state !== MARK) history.pushState(MARK, '')
    window.scrollTo({ top: 0 })
    title.focus({ preventScroll: true })
    return () => {
      document.documentElement.style.scrollPaddingTop = ''
      void tick().then(() => {
        window.scrollTo({ top: scrolled })
        opener?.focus({ preventScroll: true })
      })
    }
  })
  // What is reached with Tab shouldn't end up behind the header.
  $effect(() => void (document.documentElement.style.scrollPaddingTop = `${top + 8}px`))

  function onpopstate(e: PopStateEvent) {
    if (reloading) return location.reload()
    if (e.state === MARK || !settingsPage.section) return
    // There may be something to wait for or to show first.
    history.pushState(MARK, '')
    void back()
  }

  /** Nothing can be changed while `work` is waited for. Says whether leaving is still possible after it. */
  async function wait(work: Promise<unknown>): Promise<boolean> {
    leaving = true
    await work
    leaving = false
    // Logged out meanwhile.
    return !!settingsPage.section && !settingsPage.importing
  }

  async function back() {
    if (leaving || settingsPage.importing) return
    // A field that was typed in says so when it loses focus.
    if (sheet.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
    let failed: Section | null = null
    if (!(await wait(saveAll().then((section) => (failed = section))))) return
    if (!failed) return leave()
    await show(failed)
    unsaved = true
  }

  async function discard() {
    if (leaving || settingsPage.importing) return
    if (await wait(discardAll())) leave()
  }

  function leave() {
    const mine = history.state === MARK
    if (!settingsPage.changed) {
      settingsPage.section = null
      if (mine) history.back()
      return
    }
    // The page stays until then: what is behind it still has the old cards.
    leaving = reloading = true
    if (mine) history.back()
    else location.reload()
  }

  async function show(id: Section) {
    unsaved = false
    settingsPage.section = id
    await tick()
    window.scrollTo({ top: 0 })
    sheet.querySelector<HTMLElement>('div:not([hidden]) > h2')?.focus({ preventScroll: true })
  }

  /** What is hidden behind this listens on the window. No key gets that far. */
  function onkeydown(e: KeyboardEvent) {
    e.stopPropagation()
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
    const field = (e.target as HTMLElement).closest?.<HTMLElement>('textarea, select, input:not([type=checkbox], [type=radio], [type=range])')
    if (field) field.blur()
    else void back()
  }
</script>

<svelte:window {onpopstate} />
<svelte:document {onkeydown} />

<div class="page" class:alone={sections.length === 1} role="main">
  <header bind:offsetHeight={top}>
    <h1 tabindex="-1" bind:this={title}><span class="flower"><Plant stage={4} name="萩" /></span>Settings</h1>
    {#if settingsPage.importing}<button class="link" onclick={() => show('cards')}>Adding cards…</button>
    {:else}<button class="link" disabled={leaving} onclick={back}>{leaving ? 'Saving…' : `← ${settingsPage.from}`}</button>{/if}
  </header>
  <div class="frame" inert={leaving}>
    {#if sections.length > 1}
      <nav aria-label="Settings">
        {#each sections as s (s.id)}
          <button aria-current={s.id === current ? 'page' : undefined} aria-label={s.name} onclick={() => show(s.id)}><b data-name={s.name}>{s.name}</b><span class="muted">{s.about}</span></button>
        {/each}
      </nav>
    {/if}
    <section bind:this={sheet}>
      {#if unsaved}<div class="error-box" role="alert"><p>Not everything could be saved.</p><button class="btn small ghost" onclick={discard}>Leave without saving</button></div>{/if}
      {#if visited.general}<div hidden={current !== 'general'}><General /></div>{/if}
      {#if visited.cards && online}<div hidden={current !== 'cards'}><Cards onback={back} /></div>{/if}
      {#if visited.voices && server.voice}<div hidden={current !== 'voices'}><Voices active={current === 'voices'} /></div>{/if}
      {#if visited.ai && server.ai}<div hidden={current !== 'ai'}><Ai /></div>{/if}
      {#if visited.account && server.user}<div hidden={current !== 'account'}><Account active={current === 'account'} /></div>{/if}
    </section>
  </div>
</div>

<style>
  .page { box-sizing: border-box; min-height: 100dvh; max-width: 1192px; margin-inline: auto; padding: 0 clamp(14px, 3vw, 40px) 32px; }
  .alone { max-width: 800px; }
  header { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; min-height: 60px; margin-bottom: 4px; background: var(--bg); }
  header .link { white-space: nowrap; }
  h1 { display: flex; align-items: center; gap: 4px; margin: 0; font-size: 1.55rem; line-height: 1.4; outline: none; }
  .flower :global(svg) { display: block; width: 36px; height: 42px; }
  nav { display: grid; gap: 4px; }
  nav button { min-width: 44px; padding: 12px 20px; border: 0; border-radius: 18px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  nav b { display: block; font-size: 1.08rem; line-height: 1.3; }
  nav span { display: block; font-size: 0.92rem; overflow-wrap: anywhere; }
  nav [aria-current] { background: var(--card); }
  section { min-width: 0; container-type: inline-size; }

  /* What the sections have in common. */
  .page :global(.link), .page :global(.btn.small) { min-height: 44px; }
  section :global(h2) { margin: 0 0 6px; font-size: 1.5rem; line-height: 1.4; outline: none; }
  section :global(* + h2) { margin-top: 36px; }
  section :global(h3) { margin: 32px 0 8px; font-size: 1.1rem; }
  section :global(p) { margin: 8px 0; overflow-wrap: anywhere; }
  section :global(a) { color: var(--accent); }
  section :global(select), section :global(.text-input) { min-height: 44px; }
  section :global(.bad) { color: var(--bad); }
  section :global(small) { display: block; color: var(--muted); font-size: 0.92rem; }
  section :global(.field) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; max-width: 30rem; margin: 14px 0; }
  section :global(.field > span:first-child) { color: var(--muted); font-size: 0.92rem; }
  section :global(.field > :is(select, input)) { width: 100%; min-width: 0; }
  section :global(.buttons) { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; margin: 12px 0; }
  section :global(.check) { display: flex; justify-content: space-between; align-items: center; gap: 16px; min-height: 54px; padding: 8px 0; border-bottom: 1px solid var(--line); cursor: pointer; }
  section :global(.check:last-child) { border-bottom: 0; }
  section :global(.check input) { flex: none; width: 19px; height: 19px; margin: 0; }

  @media (min-width: 820px) {
    .frame:has(nav) { display: grid; grid-template-columns: clamp(242px, 24vw, 300px) minmax(0, 1fr); gap: clamp(16px, 2.5vw, 36px); align-items: start; }
    nav { position: sticky; top: 64px; }
    nav button { min-height: 72px; }
    nav button:hover:not([aria-current]) { background: color-mix(in srgb, var(--card) 60%, transparent); }
    section { padding: 22px clamp(18px, 2.4vw, 32px); background: var(--card); border-radius: 24px; }
  }
  @media (max-width: 819.98px) {
    h1 { font-size: 1.3rem; }
    nav { display: flex; flex-wrap: wrap; gap: 2px 10px; margin: 0 -8px 16px; }
    nav:has(:nth-child(4)) { justify-content: space-between; gap: 2px; }
    nav button { min-height: 44px; padding: 4px 8px; border-radius: 13px; text-align: center; }
    nav b { font-size: 0.95rem; font-weight: 500; }
    nav [aria-current] b { font-weight: 700; }
    /* As wide as when it's chosen, so that nothing moves. */
    nav b::after { content: attr(data-name) / ''; display: block; height: 0; overflow: hidden; font-weight: 700; visibility: hidden; }
    nav span { display: none; }
    section :global(h2) { font-size: 1.35rem; }
  }
  @media (max-width: 360px) {
    nav button { padding-inline: 4px; }
    nav b { font-size: 0.875rem; }
  }
</style>
