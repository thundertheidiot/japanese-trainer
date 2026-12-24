<script lang="ts">
  import type { StoryLine, StoryPiece, StudyWord } from '../../server/types'
  import { breakDown, notesFor, textOf, type Chunk } from './explain'
  import { dictionary, type Lookup } from './words'

  /** What a word means and what its grammar does, or, without a `chunk`, the same for the whole line in short. */
  let { line, chunk = null, words }: { line: StoryLine; chunk?: Chunk | null; words: StudyWord[] } = $props()

  let lookup = $state.raw<Lookup | null>(null)
  void dictionary().then((l) => (lookup = l), () => (lookup = () => undefined))

  interface Meaning { text: string; reading: string; meaning: string; from: string }

  /** The learner's own cards first, then the dictionary. */
  function meanings(p: StoryPiece): Meaning[] {
    if (p.kind === 'name') return [{ text: textOf(p), reading: '', meaning: 'a name', from: '' }]
    const mine = words.filter((w) => p.cards.includes(w.id))
    if (mine.length) return mine.map((w) => ({ ...w, from: p.kind === 'new' ? 'New: coming up in your deck' : '' }))
    const entry = lookup?.(p.base, p.reading)
    const meaning = entry?.meaning ?? (lookup ? 'not in the dictionary' : '…')
    return [{ text: p.base, reading: entry?.reading ?? p.reading, meaning, from: 'New: not in your cards yet' }]
  }
</script>

{#if chunk}
  {#each chunk.pieces.filter((p) => p.kind !== 'grammar') as p (p.from)}
    {#each meanings(p) as m, i (i)}
      <p><span class="jp word">{m.text}</span> {#if m.reading && m.reading !== m.text}<span class="jp">{m.reading}</span>{/if} · {m.meaning}
        {#if m.from}<span class="muted block">{m.from}</span>{/if}</p>
    {/each}
  {/each}
  {#each notesFor(line, chunk) as n, i (i)}
    <p><strong class="jp">{n.name}</strong> {n.short}{#if n.explain}<span class="muted block">{n.explain}</span>{/if}</p>
  {/each}
{:else}
  <dl>
    {#each breakDown(line) as r, i (i)}
      <div>
        <dt class="jp">{r.text}</dt>
        {#if 'word' in r}
          {@const m = meanings(r.word)}
          <dd>{m.map((x) => x.meaning).join(' / ')}{#if r.word.kind !== 'name' && m[0].text !== r.text}{' '}<span class="muted jp">({m[0].text})</span>{/if}</dd>
        {:else}
          <dd class="muted">{#if r.note}{#if r.note.explain}<span class="jp">{r.note.name}</span>{': '}{/if}{r.note.short}{:else}ending{/if}</dd>
        {/if}
      </div>
    {/each}
  </dl>
{/if}

<style>
  p { margin: 0 0 8px; }
  p:last-child { margin: 0; }
  .word { font-weight: 600; font-size: 1.1rem; }
  .muted { color: var(--muted); }
  .block { display: block; font-size: 0.9rem; }
  dl { margin: 0; }
  dl div { display: grid; grid-template-columns: minmax(4.5em, auto) minmax(0, 1fr); gap: 12px; padding: 3px 0; }
  dt { font-size: 1.05rem; }
  dd { margin: 0; }
</style>
