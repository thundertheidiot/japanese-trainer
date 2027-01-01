<script lang="ts">
  import { onMount } from 'svelte'
  import type { JishoWord } from '../../server/types'
  import { alignFurigana } from '../lib/japanese/furigana'
  import { backLayer } from '../lib/back.svelte'
  import { canSpeak, speak } from '../lib/speech.svelte'
  import { jisho, lookUp, search, searchMore } from './jisho.svelte'

  /** Next to the page when there is room, else over its bottom half. */
  let input: HTMLInputElement
  let list: HTMLElement
  /** What had the focus before, for when this closes. */
  let before: Element | null = null

  onMount(() => {
    before = document.activeElement
    // With a word to look up there is nothing to type, and a phone would only show its keyboard.
    if (!jisho.busy) input.focus({ preventScroll: true })
    return () => before instanceof HTMLElement && before.isConnected && before.focus({ preventScroll: true })
  })

  backLayer(() => true, () => (jisho.open = false), () => (jisho.open = true))

  // Another search starts at its top.
  $effect(() => {
    void jisho.found
    list.scrollTop = 0
  })

  type Form = JishoWord['forms'][number]
  const segments = (f: Form) => (f.reading ? alignFurigana(f.text, f.reading) : [{ text: f.text }])

  function onsubmit(e: SubmitEvent) {
    e.preventDefault()
    // Out of the way of what it finds, on a phone.
    if (matchMedia('(pointer: coarse)').matches) input.blur()
    void search()
  }

  function onkeydown(e: KeyboardEvent) {
    // Ctrl+K goes on to the app. All other keys would also answer the question next to this.
    if (e.ctrlKey || e.metaKey) return
    e.stopPropagation()
    if (e.key === 'Escape' && !e.isComposing) jisho.open = false
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside aria-label="Jisho" {onkeydown}>
  <form role="search" {onsubmit}>
    <input bind:this={input} bind:value={jisho.text} class="text-input" type="search" enterkeyhint="search" maxlength="100" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search Jisho" placeholder="Japanese or English" />
    <button class="btn small">Search</button>
    <button type="button" class="link" aria-label="Close" aria-keyshortcuts="Control+K" onclick={() => (jisho.open = false)}>Close<kbd class="keys">Ctrl+K</kbd></button>
  </form>
  <div class="list" bind:this={list} aria-busy={jisho.busy}>
    {#each jisho.words as w, i (i)}
      {@const [first, ...others] = w.forms}
      <article>
        <div class="head">
          <h3 class="jp" lang="ja">{#each segments(first) as s, i (i)}{#if s.ruby}<ruby>{s.text}<rt>{s.ruby}</rt></ruby>{:else}{s.text}{/if}{/each}</h3>
          <span class="muted">{[w.common && 'Common', w.jlpt && `N${w.jlpt}`].filter(Boolean).join(', ')}</span>
          {#if canSpeak()}<button class="link" aria-label="Listen to {first.text}" onclick={() => speak([{ text: first.text, ruby: first.reading }], { force: true })}>Listen</button>{/if}
        </div>
        <ol>
          {#each w.senses as s, i (i)}
            <li>
              {#if s.kind && s.kind !== w.senses[i - 1]?.kind}<span class="kind">{s.kind}</span>{/if}
              {s.meaning}
              {#if s.notes.length}<span class="note">{s.notes.join('. ')}</span>{/if}
              {#if s.see.length}<span class="note">See {#each s.see as other (other)}<button class="link jp" lang="ja" onclick={() => lookUp(other.split(' ')[0])}>{other}</button>{' '}{/each}</span>{/if}
            </li>
          {/each}
        </ol>
        {#if others.length}<p class="note">Also <span class="jp" lang="ja">{others.map((f) => (f.reading && f.reading !== first.reading ? `${f.text}（${f.reading}）` : f.text)).join('、')}</span></p>{/if}
      </article>
    {/each}
    {#if jisho.error}<p class="bad" role="alert">{jisho.error}</p>{/if}
    {#if jisho.busy}<p class="muted" role="status">Searching…</p>
    {:else if jisho.found && !jisho.words.length}<p class="muted" role="status">Nothing found for “{jisho.found}”.</p>
    {:else if jisho.more}<button class="btn small ghost" onclick={searchMore}>More</button>{/if}
    {#if jisho.found}<p class="source"><a href="https://jisho.org/search/{encodeURIComponent(jisho.found)}" target="_blank" rel="noreferrer">Open on jisho.org</a></p>{/if}
  </div>
</aside>

<style>
  aside { position: fixed; z-index: 4; display: flex; flex-direction: column; overflow: hidden; background: var(--card); }
  form { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  /* 16px: iPhones zoom in on anything smaller. */
  input { flex: 1; min-width: 0; font-size: 1rem; }
  form .link { flex: none; line-height: 1.2; }
  /* Under the word, to leave the field its width. */
  @media (min-width: 560.02px) and (not (pointer: coarse)) { kbd { display: block; } }
  kbd { font: inherit; font-size: 0.75rem; white-space: nowrap; color: var(--muted); }
  .list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 16px max(16px, env(safe-area-inset-bottom)); overflow-wrap: anywhere; }
  article { padding: 12px 0; border-bottom: 1px solid var(--line); }
  .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; }
  .head .muted { font-size: 0.85rem; }
  .head .link { margin-left: auto; }
  h3 { margin: 0; font-size: 1.5rem; font-weight: 500; line-height: 1.7; }
  rt { font-size: max(0.45em, 11px); font-weight: 400; color: var(--muted); }
  ol { margin: 4px 0 0; padding-left: 1.5em; }
  li { margin-bottom: 4px; }
  li::marker { color: var(--muted); }
  .kind, .note { display: block; font-size: 0.85rem; color: var(--muted); }
  .note { margin: 0; }
  .note .link { font-size: inherit; padding: 0; margin: 0; }
  .bad { color: var(--bad); }
  .list > .btn { margin-top: 14px; }
  .source { margin: 14px 0 0; font-size: 0.85rem; }
  a { color: var(--accent); }
  /* App.svelte keeps this much room for it. */
  @media (min-width: 1200px) {
    aside { right: 20px; top: 16px; bottom: 16px; width: var(--jisho); border: 1px solid var(--line); border-radius: 20px; }
  }
  @media (max-width: 1199.98px) {
    aside { left: 0; right: 0; bottom: 0; height: 60dvh; border-top: 1px solid var(--line); box-shadow: 0 -6px 24px rgb(0 0 0 / 0.14); }
  }
</style>
