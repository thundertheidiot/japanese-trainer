<script lang="ts">
  import { onMount, tick } from 'svelte'
  import type { TutorChat, TutorQuote } from '../../server/types'
  import { tutor } from '../lib/server.svelte'

  /** Questions about one episode, and the answers. `about`: the part of the text the next question is about. */
  let { day, about = $bindable(), focus = false, onclose }: { day: string; about: TutorQuote | null; focus?: boolean; onclose: () => void } = $props()

  const MAX = 2000

  let chat = $state<TutorChat | null>(null)
  let connected = $state(false)
  let question = $state('')
  let sending = $state(false)
  let stopping = $state(false)
  let error = $state('')
  let list: HTMLElement
  let input: HTMLTextAreaElement
  /** Whether new text scrolls along: not while something further up is being read. */
  let atEnd = true

  const busy = $derived(sending || !!chat?.busy)
  const writing = $derived(chat?.live.some((l) => l.text) ?? false)

  // The pane is made anew for each episode.
  onMount(() => {
    if (focus) input.focus({ preventScroll: true })
    return tutor.follow(day, {
      chat: (c) => {
        chat = c
        scroll()
      },
      text: (id, text) => {
        const live = chat?.live.find((l) => l.id === id)
        if (live) live.text += text
        else chat?.live.push({ id, text })
        scroll()
      },
      connected: (on) => (connected = on),
    })
  })

  function scroll() {
    if (atEnd) void tick().then(() => list?.scrollTo({ top: list.scrollHeight }))
  }

  async function attempt(work: () => Promise<unknown>) {
    error = ''
    try {
      await work()
      return true
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      return false
    }
  }

  async function send() {
    const asked = question.trim() || (about ? 'Explain this.' : '')
    if (!asked || busy) return
    const quote = about
    sending = true
    atEnd = true
    if (await attempt(() => tutor.ask(day, { question: asked, about: quote }))) {
      question = ''
      // Another part may have been selected meanwhile.
      if (about === quote) about = null
    }
    sending = false
  }

  async function stop() {
    stopping = true
    await attempt(() => tutor.stop(day))
    stopping = false
  }

  function onkeydown(e: KeyboardEvent) {
    // Enter also picks a conversion while typing Japanese.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
    e.preventDefault()
    void send()
  }
</script>

{#snippet quote(q: TutorQuote)}<span class="quote jp" lang="ja" title={q.text}>{q.text}</span>{/snippet}

<aside aria-label="Tutor">
  <header>
    <h3>Tutor</h3>
    <button class="link" onclick={onclose}>Close</button>
  </header>

  <div class="list" bind:this={list} onscroll={() => (atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40)}>
    {#if chat && !chat.messages.length && !busy}
      <p class="muted">Select a part of the story to ask about it, or just type a question.</p>
    {/if}
    <ol role="log">
      {#each chat?.messages ?? [] as m (m.id)}
        <li class={m.from}><span class="hidden">{m.from === 'learner' ? 'You: ' : 'Tutor: '}</span>{#if m.about}{@render quote(m.about)}{/if}{m.text}</li>
      {/each}
    </ol>
    {#each chat?.live ?? [] as l (l.id)}{#if l.text}<p class="tutor">{l.text}</p>{/if}{/each}
    {#if busy && !writing}<p class="muted" role="status">Thinking…</p>{/if}
    {#if chat?.error && !busy}<p class="bad" role="alert">No answer: {chat.error}</p>{/if}
    {#if !connected}<p class="muted" role="status">Connecting…</p>{/if}
  </div>

  <form onsubmit={(e) => { e.preventDefault(); void send() }}>
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    {#if about}
      <div class="about">{@render quote(about)}<button type="button" class="link" onclick={() => (about = null)}>Remove</button></div>
    {/if}
    <textarea bind:this={input} bind:value={question} {onkeydown} rows="2" maxlength={MAX} aria-label="Question" placeholder={about ? 'Explain this.' : 'Ask about the story'}></textarea>
    <div class="actions">
      {#if chat?.busy}
        <button type="button" class="btn small ghost" disabled={stopping} onclick={stop}>Stop</button>
      {:else}
        <button class="btn small" disabled={busy || !(question.trim() || about)}>Ask</button>
      {/if}
    </div>
  </form>
</aside>

<style>
  aside { display: flex; flex-direction: column; background: var(--card); font-size: 0.95rem; min-height: 0; }
  header { display: flex; justify-content: space-between; align-items: center; padding: 10px 16px 4px; }
  h3 { margin: 0; font-size: 1rem; }
  .list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 16px 12px; }
  ol { list-style: none; margin: 0; padding: 0; }
  p { margin: 0; }
  li, .tutor { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 12px; }
  .learner { background: var(--chip); border-radius: 14px; padding: 8px 12px; margin-left: 24px; }
  .quote { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; color: var(--muted); font-size: 0.9em; white-space: normal; overflow-wrap: anywhere; }
  .hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  form { display: grid; gap: 8px; padding: 10px 16px max(12px, env(safe-area-inset-bottom)); border-top: 1px solid var(--line); }
  .about { display: flex; justify-content: space-between; align-items: center; gap: 12px; background: var(--chip); border-radius: 12px; padding: 8px 12px; }
  /* 16px: iPhones zoom in on anything smaller. */
  textarea { font: inherit; font-size: 1rem; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 12px; padding: 8px 12px; resize: none; width: 100%; }
  .actions { display: flex; justify-content: flex-end; }
  .bad { color: var(--bad); overflow-wrap: anywhere; }
</style>
