<script lang="ts">
  import type { StoryLine, StoryPiece, StudyWord } from '../../server/types'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, speak } from '../lib/speech.svelte'
  import { breakDown, chunks, notesFor, textOf, type Chunk } from './explain'
  import Furigana from './Furigana.svelte'
  import { dictionary, type Lookup } from './words'

  /** `reading`: it's being read aloud as part of the whole story. */
  let { line, words, reading = false }: { line: StoryLine; words: StudyWord[]; reading?: boolean } = $props()

  const say = (slow = false) => speak(line.pieces.flatMap((p) => p.segments), { force: true, speaker: line.speaker, slow })
  /** Follows the story down the page. */
  let el: HTMLElement
  $effect(() => {
    if (reading) el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  })

  const parts = $derived(chunks(line))
  const tappable = $derived(parts.filter((c) => !c.mark))
  /** Each word with the punctuation that has to stay on its line. */
  const kept = $derived.by(() => {
    const out: { before: string; chunk: Chunk | null; after: string }[] = []
    let before = ''
    for (const c of parts) {
      const text = textOf(c.pieces[0])
      if (!c.mark) out.push({ before, chunk: c, after: '' })
      else if (!/^\p{Ps}/u.test(text) && out.length) out.at(-1)!.after += text
      if (c.mark && (/^\p{Ps}/u.test(text) || !out.length)) before += text
      else before = ''
    }
    if (before) out.push({ before, chunk: null, after: '' })
    return out
  })
  // Raw: a proxy would never equal the chunk it stands for, so a second tap wouldn't close it.
  let open = $state.raw<Chunk | null>(null)
  /** The one button per line that Tab stops at; the arrow keys move it. */
  let current = $state(0)
  let english = $state(false)
  let pieces = $state(false)
  let row: HTMLElement
  let lookup = $state.raw<Lookup | null>(null)

  $effect(() => {
    if ((open || pieces) && !lookup) void dictionary().then((l) => (lookup = l), () => (lookup = () => undefined))
  })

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

  const isNew = (p: StoryPiece) => p.kind === 'new'

  function onkeydown(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (e.key === 'Escape') open = null
    if (!step) return
    e.preventDefault()
    current = Math.min(tappable.length - 1, Math.max(0, current + step))
    row.querySelectorAll('button')[current].focus()
  }

  function toggle(c: Chunk) {
    current = tappable.indexOf(c)
    open = open === c ? null : c
  }
</script>

<li class:reading bind:this={el}>
  {#if line.speaker}<span class="speaker jp">{line.speaker}</span>{/if}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <p class="ja jp" bind:this={row} {onkeydown} role="group" aria-label={line.speaker || 'Narrator'} class:furigana={settings.story.furigana}>
    {#each kept as { before, chunk: c, after }, i (i)}<span class="keep"
        >{before}{#if c}<button tabindex={tappable[current] === c ? 0 : -1} aria-expanded={open === c} onclick={() => toggle(c)}
            >{#each c.pieces as p (p.from)}<span class:new={isNew(p)}><Furigana segments={p.segments} show={settings.story.furigana} /></span>{/each}</button
          >{/if}{after}</span
      >{/each}
  </p>

  {#if open}
    {@const notes = notesFor(line, open)}
    <div class="about" role="status">
      {#each open.pieces.filter((p) => p.kind !== 'grammar') as p (p.from)}
        {#each meanings(p) as m, i (i)}
          <p><span class="jp word">{m.text}</span> {#if m.reading && m.reading !== m.text}<span class="jp">{m.reading}</span>{/if} · {m.meaning}
            {#if m.from}<span class="muted block">{m.from}</span>{/if}</p>
        {/each}
      {/each}
      {#each notes as n, i (i)}
        <p class="note"><strong class="jp">{n.name}</strong> {n.short}{#if n.explain}<span class="muted block">{n.explain}</span>{/if}</p>
      {/each}
    </div>
  {/if}

  {#if english}<p class="en">{line.en}</p>{/if}

  {#if pieces}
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

  <div class="tools">
    {#if canSpeak()}<button class="link" onclick={() => say()}>Listen</button> <button class="link" onclick={() => say(true)}>Slower</button>{/if}
    <button class="link" aria-expanded={english} onclick={() => (english = !english)}>English</button>
    <button class="link" aria-expanded={pieces} onclick={() => (pieces = !pieces)}>Break it down</button>
  </div>
</li>

<style>
  li { padding: 12px 0 8px; border-bottom: 1px solid var(--line); }
  li:last-child { border-bottom: 0; }
  li.reading { box-shadow: -10px 0 0 -7px var(--accent); }
  p { margin: 0; }
  .speaker { font-size: 0.85rem; font-weight: 600; color: var(--muted); }
  .ja { font-size: 1.4rem; line-height: 1.7; }
  .ja.furigana { line-height: 2.1; }
  .ja button {
    display: inline; font: inherit; color: inherit; background: none; border: 0; border-radius: 6px; padding: 2px 1px; margin: 0; cursor: pointer;
  }
  .ja button:hover, .ja button[aria-expanded='true'] { background: var(--chip); }
  .new { text-decoration: underline dotted var(--accent) 2px; text-underline-offset: 5px; }
  .keep { white-space: nowrap; }
  .about, dl { background: var(--chip); border-radius: 10px; padding: 10px 12px; margin: 6px 0; font-size: 0.95rem; }
  .about p + p { margin-top: 8px; }
  .word { font-weight: 600; font-size: 1.1rem; }
  .muted { color: var(--muted); }
  .block { display: block; font-size: 0.9rem; }
  .en { margin: 4px 0; }
  dl div { display: grid; grid-template-columns: minmax(4.5em, auto) minmax(0, 1fr); gap: 12px; padding: 3px 0; }
  dt { font-size: 1.05rem; }
  dd { margin: 0; }
  .tools { display: flex; gap: 14px; }
  .tools .link { padding: 6px 0; }
</style>
