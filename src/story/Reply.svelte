<script lang="ts">
  import type { StoryLine, StoryReply } from '../../server/types'
  import { parseFurigana } from '../lib/japanese/furigana'
  import { story } from '../lib/server.svelte'
  import { canSpeak, speak } from '../lib/speech.svelte'
  import Furigana from './Furigana.svelte'

  /** Someone in the story asks you something, and you write back. */
  let { day, ask, replies = $bindable() }: { day: string; ask: StoryLine; replies: StoryReply[] } = $props()

  const MAX = 500
  const VERDICT = { correct: 'Correct', close: 'Almost', wrong: 'Not quite' }

  let text = $state('')
  let busy = $state(false)
  let error = $state('')
  let help = $state(false)
  const segments = $derived(ask.pieces.flatMap((p) => p.segments))

  async function send(e: SubmitEvent) {
    e.preventDefault()
    if (busy || !text.trim()) return
    busy = true
    error = ''
    try {
      replies = (await story.reply(day, text.trim())).replies ?? []
      text = ''
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    busy = false
  }
</script>

<section class="card" aria-label="Write back">
  <p class="label">{ask.speaker} asks you</p>
  <p class="jp ja" lang="ja"><Furigana {segments} /></p>
  <p class="small">
    {#if canSpeak()}<button class="link" onclick={() => speak(segments, { force: true, speaker: ask.speaker })}>Listen</button>{/if}
    <button class="link" aria-expanded={help} onclick={() => (help = !help)}>{help ? 'Hide English' : 'Show English'}</button>
  </p>
  {#if help}<p class="muted">{ask.en}</p>{/if}

  {#each replies as r (r.at)}
    {@const said = parseFurigana(r.answer.ja).segments}
    <div class="reply" data-verdict={r.verdict}>
      <p class="mine">{r.text}</p>
      <p><strong>{VERDICT[r.verdict]}</strong></p>
      {#if r.corrected}<p class="jp ja" lang="ja"><Furigana segments={parseFurigana(r.corrected).segments} /></p>{/if}
      {#if r.feedback}<p>{r.feedback}</p>{/if}
      <p class="label">{ask.speaker}</p>
      <p class="jp ja" lang="ja"><Furigana segments={said} /></p>
      <p class="muted">{r.answer.en}{#if canSpeak()}{' '}<button class="link" onclick={() => speak(said, { force: true, speaker: ask.speaker })}>Listen</button>{/if}</p>
    </div>
  {/each}

  <form onsubmit={send}>
    <textarea rows="2" maxlength={MAX} bind:value={text} readonly={busy} aria-label="Your answer in Japanese" placeholder="Answer in Japanese (rōmaji is fine)…"></textarea>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="btn small" disabled={busy || !text.trim()}>{busy ? 'Reading it…' : 'Send'}</button>
  </form>
</section>

<style>
  .card { background: var(--card); border-radius: 20px; padding: 16px; margin: 14px 0; }
  p { margin: 0 0 6px; }
  .label { font-size: 0.85rem; font-weight: 600; color: var(--muted); }
  .small { display: flex; gap: 16px; }
  .ja { font-size: 1.3rem; line-height: 2; }
  .reply { margin: 12px 0; padding: 12px 16px; border-radius: 14px; background: color-mix(in srgb, var(--verdict) 14%, var(--card)); }
  .reply strong { color: var(--verdict); }
  .mine { white-space: pre-wrap; overflow-wrap: anywhere; }
  .reply .label { margin-top: 10px; }
  [data-verdict='correct'] { --verdict: var(--ok); }
  [data-verdict='close'] { --verdict: var(--warn); }
  [data-verdict='wrong'] { --verdict: var(--bad); }
  textarea { font: inherit; font-size: 1.1rem; width: 100%; padding: 8px 10px; margin: 6px 0; border-radius: 12px; border: 0; background: var(--chip); color: var(--fg); resize: vertical; }
  .error { color: var(--bad); font-weight: 600; }
</style>
