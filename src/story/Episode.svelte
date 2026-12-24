<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte'
  import { grammarItemId, grammarQuestions } from '../../server/grammar'
  import type { StoryEpisode } from '../../server/types'
  import { history } from '../lib/history.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import { pointOf } from './explain'
  import { markKnown } from './known'
  import Line from './Line.svelte'
  import Page from './Page.svelte'
  import PointCard from './PointCard.svelte'
  import Quiz from './Quiz.svelte'

  /** `fresh`: today's, so its new grammar comes first. `children` go below the text, not next to a question that they'd answer. */
  let { episode, fresh, onfinish, children }: { episode: StoryEpisode; fresh: boolean; onfinish: () => void; children: Snippet } = $props()

  const g = $derived(episode.grammar)
  const introduced = $derived(g.introduced ? pointOf(g.introduced) : undefined)
  const missing = $derived(g.missing ? pointOf(g.missing) : undefined)
  const over = $derived(episode.lines.filter((l) => l.newWords > 1).length)
  const hasNew = $derived(episode.lines.some((l) => l.newWords))

  const QUESTIONS = 5
  const ask = () => grammarQuestions(episode.lines, [g.introduced, ...(g.planned ?? g.practised)].filter((id) => id !== null), QUESTIONS)
  /** Reviews the story left out are asked with an example. There may be nothing to ask. */
  let questions = $state.raw(ask())

  // svelte-ignore state_referenced_locally
  let phase = $state<'intro' | 'read' | 'quiz' | 'done'>(fresh && introduced && !history[grammarItemId(introduced.id)] ? 'intro' : 'read')

  function known() {
    markKnown(introduced!.id)
    go('read')
  }

  /** Line being read aloud in "Listen to it all", or -1. */
  let playing = $state(-1)
  const segments = (i: number) => episode.lines[i].pieces.flatMap((p) => p.segments)

  /** Goes up with every start and stop, so an earlier reading can't touch the state of a later one. */
  let run = 0

  async function playAll() {
    if (playing >= 0) return stop()
    const mine = ++run
    for (let i = 0; i < episode.lines.length; i++) {
      playing = i
      const heard = speak(segments(i), { force: true, speaker: episode.lines[i].speaker })
      const next = episode.lines[i + 1]
      if (next) prepare(segments(i + 1), { speaker: next.speaker })
      // Anything else that speaks, or leaving, ends it.
      const finished = await heard
      if (mine !== run) return
      if (!finished) break
    }
    playing = -1
  }

  function stop() {
    run++
    playing = -1
    hush()
  }
  onDestroy(stop)

  function go(next: typeof phase) {
    stop()
    phase = next
    window.scrollTo({ top: 0 })
    if (next !== 'done') return
    questions = ask()
    onfinish()
  }
</script>

<h2><span class="muted">Episode {episode.number}</span> {episode.title}</h2>

{#if phase === 'intro' && introduced}
  <div class="card">
    <p class="label">New grammar today</p>
    <h3><span class="jp">{introduced.name}</span> <span class="muted">{introduced.short}</span></h3>
    <PointCard point={introduced} />
    <div class="actions">
      <button class="btn" onclick={() => go('read')}>Read the story</button>
      {#if settings.trackProgress}<button class="btn ghost" onclick={known}>I know this already</button>{/if}
    </div>
  </div>
{:else if phase === 'read'}
  <div class="bar" class:playing={playing >= 0}>
    <label class="muted"><input type="checkbox" bind:checked={settings.story.furigana} /> Furigana</label>
    <label class="muted"><input type="checkbox" bind:checked={() => settings.story.view === 'lines', (on) => (settings.story.view = on ? 'lines' : 'page')} /> Line by line</label>
    {#if settings.story.view === 'page'}<label class="muted"><input type="checkbox" bind:checked={settings.vertical} /> Vertical</label>{/if}
    {#if canSpeak()}<button class="link" onclick={playAll}>{playing >= 0 ? 'Stop' : 'Listen to it all'}</button>{/if}
    <span class="muted">Tap a word to see what it does.{#if hasNew}{' '}<span class="dotted">Dotted</span> words are new.{/if}</span>
  </div>
  {#if missing}<p class="muted">Today's new grammar was to be <span class="jp">{missing.name}</span>, but the story ended up without it. It gets another chance next time.</p>{/if}
  {#if over}<p class="muted">{over === 1 ? 'One line has' : `${over} lines have`} more than one new word.</p>{/if}
  {#if settings.story.view === 'page'}
    <Page lines={episode.lines} words={episode.words} {playing} />
  {:else}
    <ol class="card">
      {#each episode.lines as line, i (i)}<Line {line} words={episode.words} reading={playing === i} />{/each}
    </ol>
  {/if}
  <details>
    <summary>Who's who</summary>
    <ul>{#each episode.cast as p (p.name)}<li><span class="jp">{p.name}</span>{#if p.about}: {p.about}{/if}</li>{/each}</ul>
  </details>
  <div class="actions">
    {#if questions.length}
      <button class="btn" onclick={() => go('quiz')}>Grammar questions</button>
    {:else}
      <button class="btn" onclick={() => go('done')}>Finish</button>
    {/if}
  </div>
{:else if phase === 'quiz'}
  <Quiz {questions} ondone={() => go('done')} />
{:else if phase === 'done'}
  <p role="status">{fresh ? 'Done for today. The story goes on tomorrow.' : 'Done.'}</p>
  <button class="btn ghost" onclick={() => go('read')}>Read it again</button>
{/if}
{#if phase === 'read' || phase === 'done'}{@render children()}{/if}

<style>
  h2 { font-size: 1.5rem; margin: 0 0 12px; }
  h3 { font-size: 1.2rem; margin: 0 0 8px; }
  h2 .muted, h3 .muted { font-weight: 400; font-size: 1rem; }
  .card { background: var(--card); border-radius: 20px; padding: 20px; }
  .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin: 0 0 4px; }
  ol { list-style: none; margin: 0 0 14px; padding: 4px 16px; }
  .bar { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 10px; font-size: 0.9rem; }
  /* The page follows the reading, so Stop has to come along. */
  .bar.playing { position: sticky; top: 0; z-index: 1; background: var(--bg); padding: 8px 0; }
  .dotted { text-decoration: underline dotted var(--accent) 2px; text-underline-offset: 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
  details { color: var(--muted); }
  summary { cursor: pointer; padding: 6px 0; }
  ul { margin: 0; padding-left: 20px; }
</style>
