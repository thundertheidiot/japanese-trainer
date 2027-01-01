<script lang="ts" module>
  /** What there is to practice, in the order of the list. `ids` are the pages behind it. */
  const ROWS = [
    { ids: ['kana'], sign: 'ア', stage: 2, name: 'Kana', text: 'Hiragana and katakana' },
    { ids: ['vocab', 'anki'], sign: '犬', stage: 2, name: 'Vocabulary', text: 'Anki cards or dictionary' },
    { ids: ['senses'], sign: 'もう', stage: 1, name: 'Word meanings', text: 'One word, several meanings' },
    { ids: ['sentences'], sign: '文', stage: 1, name: 'Translate sentences', text: 'Words from your cards' },
    { ids: ['builder'], sign: 'を', stage: 2, name: 'Build sentences', text: 'Particles' },
    { ids: ['forms'], sign: 'て', stage: 1, name: 'Verb forms', text: 'Polite, casual, 〜て, 〜たい' },
    { ids: ['listen'], sign: '耳', stage: 2, name: 'Listening', text: 'Type what you hear' },
    { ids: ['mixups'], sign: 'シツ', stage: 2, name: 'Mix-ups', text: 'Pairs you confuse' },
  ]
  export const isPractice = (id: string) => ROWS.some((r) => r.ids.includes(id))
</script>

<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import Plant from '../garden/Plant.svelte'
  import { settings } from '../lib/settings.svelte'
  import { ready } from './ready.svelte'

  /** The list, with what is chosen next to it. A narrow window shows one or the other: `opened` says which. `solo`: a round is under way, so there's only that. */
  let { current, opened = $bindable(), solo, onpick, onlist, children }: {
    current: string; opened: boolean; solo: boolean; onpick: (id: string) => void; onlist: () => void; children: Snippet
  } = $props()

  const row = $derived(ROWS.find((r) => r.ids.includes(current))!)
  let title = $state<HTMLElement>()
  let list = $state<HTMLElement>()

  async function pick(ids: string[]) {
    // Vocabulary opens with the words it had last.
    onpick(ids.includes(current) ? current : (ids.find((id) => id === settings.wordsFrom) ?? ids[0]))
    window.scrollTo({ top: 0 })
    await tick()
    // In a narrow window what was pressed is gone now.
    if (list && !list.offsetParent) title?.focus({ preventScroll: true })
  }

  async function back() {
    onlist()
    window.scrollTo({ top: 0 })
    await tick()
    list?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true })
  }

  /** The page comes along, as it says so when there is nothing to start. */
  function start() {
    onpick(current)
    ready.start?.()
  }

  $effect(() => {
    void solo
    window.scrollTo({ top: 0 })
  })
</script>

<div class="frame" class:opened class:solo>
  {#if !solo}
    <nav aria-label="Practice" bind:this={list}>
      {#if ready.start}
        <div class="now">
          <p><b>{row.name}</b><span class="muted">{ready.what}</span></p>
          <button class="btn small" aria-label="Start: {row.name}" disabled={ready.disabled} onclick={start}>Start</button>
        </div>
      {/if}
      {#each ROWS as r (r.name)}
        <button class="item" aria-current={r === row} onclick={() => pick(r.ids)}>
          <span class="bed" aria-hidden="true"><Plant stage={r.stage} name={r.sign + r.name} /><span class="jp" lang="ja">{r.sign}</span></span>
          <span class="about"><b>{r.name}</b>{' '}<span class="muted">{r.text}</span></span>
        </button>
      {/each}
    </nav>
  {/if}
  <!-- Whoever is busy in it keeps it when the window gets narrow. -->
  <section onfocusin={() => (opened = true)}>
    {#if !solo}
      <button class="link back" onclick={back}>‹ Practice</button>
      <h1 tabindex="-1" bind:this={title}>{row.name}</h1>
    {/if}
    {@render children()}
  </section>
</div>

<style>
  .item { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 14px; align-items: center; width: 100%; min-height: 78px; padding: 0 14px 0 8px; border: 0; border-radius: 18px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .bed { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 68px; background: linear-gradient(to top, var(--soil) 32px, transparent 32px); }
  .bed :global(svg) { flex: none; width: 48px; height: 55px; }
  .bed .jp { flex: none; height: 32px; line-height: 32px; white-space: nowrap; }
  .about b { display: block; font-size: 1.08rem; line-height: 1.3; }
  .about .muted { font-size: 0.92rem; }
  section { min-width: 0; }
  h1 { margin: 0 0 4px; font-size: 1.5rem; line-height: 1.4; outline: none; }
  .solo section { width: 100%; max-width: 720px; margin-inline: auto; }
  .now { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; padding: 12px 14px 12px 18px; border-radius: 20px; background: var(--card); }
  .now p { margin: 0; min-width: 0; }
  .now span, .now b { display: block; }
  @media (min-width: 820px) {
    .frame:not(.solo) { display: grid; grid-template-columns: clamp(276px, 26vw, 340px) minmax(0, 1fr); gap: clamp(16px, 2.5vw, 36px); align-items: start; margin-bottom: 28px; }
    nav { position: sticky; top: 12px; max-height: calc(100dvh - 24px); overflow-y: auto; scrollbar-width: thin; }
    .item:hover { background: color-mix(in srgb, var(--card) 60%, transparent); }
    .item[aria-current='true'] { background: var(--card); }
    .frame:not(.solo) section { --pad: clamp(18px, 2.4vw, 32px); padding: 22px var(--pad); background: var(--card); border-radius: 24px; }
    .back, .now { display: none; }
  }
  @media (max-width: 819.98px) {
    .frame { flex: 1; display: flex; flex-direction: column; }
    .frame:not(.opened):not(.solo) section, .opened nav { display: none; }
    section { flex: 1; display: flex; flex-direction: column; }
    .item { padding-inline: 0; }
    .back { align-self: flex-start; min-height: 44px; }
  }
</style>
