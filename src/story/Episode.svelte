<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte'
  import { grammarItemId, grammarQuestions } from '../../server/grammar'
  import { MediaQuery } from 'svelte/reactivity'
  import type { StoryEpisode, TutorQuote } from '../../server/types'
  import { backLayer } from '../lib/back.svelte'
  import { history } from '../lib/history.svelte'
  import { queueRound } from '../lib/outbox.svelte'
  import { server, syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import { joinLookups } from '../lib/lookups.svelte'
  import { pointOf, type Chunk } from './explain'
  import { markKnown } from './known'
  import Line from './Line.svelte'
  import LookedUp from './LookedUp.svelte'
  import { logLookup } from './lookups'
  import Page from './Page.svelte'
  import PlotQuiz from './PlotQuiz.svelte'
  import PointCard from './PointCard.svelte'
  import { selected } from './quote'
  import Quiz from './Quiz.svelte'
  import Reply from './Reply.svelte'
  import Tutor from './Tutor.svelte'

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
  const plot = $derived(episode.questions ?? [])
  // svelte-ignore state_referenced_locally
  let replies = $state.raw(episode.replies ?? [])

  // svelte-ignore state_referenced_locally
  let phase = $state<'intro' | 'listen' | 'read' | 'plot' | 'quiz' | 'done'>(fresh && introduced && !history[grammarItemId(introduced.id)] ? 'intro' : 'read')

  async function onreveal(c: Chunk) {
    if (!settings.trackProgress) return
    await logLookup(episode.day, c, episode.words)
    void syncHistory()
  }

  function known() {
    markKnown(introduced!.id)
    go('read')
  }

  /** The tutor is beside the text when there is room, else over the bottom of the page. */
  const wide = new MediaQuery('min-width: 1000px')
  let asking = $state(false)
  /** What the next question is about. */
  let about = $state.raw<TutorQuote | null>(null)
  /** What is selected while the tutor is closed. */
  let picked = $state.raw<TutorQuote | null>(null)
  let text = $state<HTMLElement>()
  let unpick: ReturnType<typeof setTimeout> | undefined

  function onselectionchange() {
    if (!server.tutor || phase !== 'read') return
    const quote = selected(episode.lines, text)
    if (!quote) {
      // Tapping the button may end the selection before it counts as a tap.
      clearTimeout(unpick)
      unpick = setTimeout(() => (picked = null), 300)
      return
    }
    clearTimeout(unpick)
    if (asking) about = quote
    else picked = quote
  }
  onDestroy(() => clearTimeout(unpick))

  function openTutor() {
    about = picked ?? about
    picked = null
    asking = true
  }

  /** Line being read aloud in "Listen to it all", or -1. */
  let playing = $state(-1)
  const segments = (i: number) => episode.lines[i].pieces.flatMap((p) => p.segments)

  /** Goes up with every start and stop, so an earlier reading can't touch the state of a later one. */
  let run = 0

  /** The line that listening without the text is at; past the last one when all was heard. */
  let heardTo = $state(0)
  let slow = $state(false)
  const atLine = $derived(Math.min(heardTo, episode.lines.length - 1))

  async function playAll(from = 0) {
    if (playing >= 0) return stop()
    const slowly = slow && phase === 'listen'
    const mine = ++run
    for (let i = from; i < episode.lines.length; i++) {
      playing = heardTo = i
      const heard = speak(segments(i), { force: true, speaker: episode.lines[i].speaker, slow: slowly })
      const next = episode.lines[i + 1]
      if (next) prepare(segments(i + 1), { speaker: next.speaker, slow: slowly })
      // Anything else that speaks, or leaving, ends it.
      const finished = await heard
      if (mine !== run) return
      if (!finished) break
      heardTo = i + 1
    }
    playing = -1
  }

  /** Goes back this many lines and on from there; 0 is the one being heard. */
  function back(lines: number) {
    const from = Math.max(0, atLine - lines)
    stop()
    void playAll(from)
  }

  function stop() {
    run++
    playing = -1
    hush()
  }
  onDestroy(stop)

  function understood(right: number) {
    if (questions.length) return go('quiz')
    // The grammar questions would say that the episode was read.
    if (settings.trackProgress) {
      queueRound({ at: Date.now(), mode: 'story', source: 'story', items: plot.length, correct: right, seconds: 0 })
      void syncHistory()
    }
    go('done')
  }

  /** What was opened on top of the text. */
  backLayer(() => phase === 'listen' || phase === 'plot' || phase === 'quiz', () => go('read'))
  backLayer(() => asking && phase === 'read', () => (asking = false))

  function go(next: typeof phase) {
    stop()
    phase = next
    if (next === 'listen') heardTo = 0
    window.scrollTo({ top: 0 })
    if (next !== 'done') return
    questions = ask()
    if (settings.trackProgress) {
      joinLookups(episode.day)
      void syncHistory()
    }
    onfinish()
  }
</script>

<svelte:document {onselectionchange} />

<div class:beside={asking && phase === 'read'}>
<h2><span class="muted">Episode {episode.number}</span> {episode.title}</h2>
{#if episode.scene && (phase === 'intro' || phase === 'listen' || phase === 'read')}<p>{episode.scene}</p>{/if}

{#if phase === 'intro' && introduced}
  <div class="card">
    <p class="label">New grammar today</p>
    <h3><span class="jp">{introduced.name}</span> <span class="muted">{introduced.short}</span></h3>
    <PointCard point={introduced} />
    <div class="actions">
      <button class="btn" onclick={() => go('read')}>Read the story</button>
      {#if canSpeak()}<button class="btn ghost" onclick={() => go('listen')}>Listen first</button>{/if}
      {#if settings.trackProgress}<button class="btn ghost" onclick={known}>I know this</button>{/if}
    </div>
  </div>
{:else if phase === 'listen'}
  <div class="card">
    <p class="muted" role="status">
      {#if heardTo >= episode.lines.length}Finished
      {:else}Line {atLine + 1} of {episode.lines.length}{#if episode.lines[atLine].speaker}, <span class="jp">{episode.lines[atLine].speaker}</span>{/if}{/if}
    </p>
    <progress max={episode.lines.length} value={heardTo} aria-label="How much you've heard"></progress>
    <div class="actions">
      <button class="btn" onclick={() => playAll(heardTo >= episode.lines.length ? 0 : heardTo)}>{playing >= 0 ? 'Stop' : heardTo >= episode.lines.length ? 'Listen again' : heardTo ? 'Go on' : 'Play'}</button>
      <button class="btn ghost" disabled={!heardTo && playing < 0} onclick={() => back(0)}>Repeat line</button>
      <button class="btn ghost" disabled={!heardTo} onclick={() => back(1)}>Back one line</button>
    </div>
    <p><label class="muted"><input type="checkbox" bind:checked={slow} /> Slower</label></p>
    <button class="btn" class:ghost={heardTo < episode.lines.length} onclick={() => go('read')}>Read the text</button>
  </div>
{:else if phase === 'read'}
  <div class="bar" class:playing={playing >= 0}>
    <label class="muted"><input type="checkbox" bind:checked={settings.story.furigana} /> Furigana</label>
    <label class="muted"><input type="checkbox" bind:checked={() => settings.story.view === 'lines', (on) => (settings.story.view = on ? 'lines' : 'page')} /> Line by line</label>
    {#if settings.story.view === 'page'}<label class="muted"><input type="checkbox" bind:checked={settings.vertical} /> Vertical</label>{/if}
    {#if server.tutor && !asking}<button class="link" onclick={openTutor}>Ask the tutor</button>{/if}
    {#if canSpeak()}<button class="link" onclick={() => playAll()}>{playing >= 0 ? 'Stop' : 'Listen'}</button>{/if}
    {#if canSpeak() && playing < 0}<button class="link" onclick={() => go('listen')}>Listen without the text</button>{/if}
    {#if hasNew}<span class="muted"><span class="dotted">Dotted</span> words are new</span>{/if}
  </div>
  {#if missing}<p class="muted">The new grammar, <span class="jp">{missing.name}</span>, didn't make it into this episode.</p>{/if}
  {#if over}<p class="muted">{over === 1 ? 'One line has' : `${over} lines have`} more than one new word.</p>{/if}
  <div bind:this={text}>
    {#if settings.story.view === 'page'}
      <Page lines={episode.lines} words={episode.words} {playing} covered={!!picked || (asking && !wide.current)} onlook={() => wide.current || (asking = false)} {onreveal} />
    {:else}
      <ol class="card">
        {#each episode.lines as line, i (i)}<Line {line} index={i} words={episode.words} reading={playing === i} {onreveal} />{/each}
      </ol>
    {/if}
  </div>
  {#if asking}<div class="tutor"><Tutor day={episode.day} bind:about focus={wide.current} onclose={() => (asking = false)} /></div>{/if}
  {#if picked && !asking}
    <!-- At the bottom, as phones show a menu of their own next to a selection. -->
    <button class="btn ask" onpointerdown={(e) => e.preventDefault()} onclick={openTutor}>Ask about this</button>
  {/if}
  <details>
    <summary>Who's who</summary>
    <ul>{#each episode.cast as p (p.name)}<li><span class="jp">{p.name}</span>{#if p.about}: {p.about}{/if}</li>{/each}</ul>
  </details>
  <div class="actions">
    {#if plot.length || questions.length}
      <button class="btn" onclick={() => go(plot.length ? 'plot' : 'quiz')}>Questions</button>
    {:else}
      <button class="btn" onclick={() => go('done')}>Finish</button>
    {/if}
  </div>
{:else if phase === 'plot'}
  <PlotQuiz questions={plot} lines={episode.lines} ondone={understood} />
{:else if phase === 'quiz'}
  <Quiz {questions} ondone={() => go('done')} />
{:else if phase === 'done'}
  <p role="status">{fresh ? 'Done for today.' : 'Done.'}</p>
  <LookedUp day={episode.day} />
  {#if episode.ask && server.ai}<Reply day={episode.day} ask={episode.ask} bind:replies />{/if}
  <button class="btn ghost" onclick={() => go('read')}>Read it again</button>
{/if}
{#if phase === 'read' || phase === 'done'}{@render children()}{/if}
</div>

<style>
  h2 { font-size: 1.5rem; margin: 0 0 12px; }
  h3 { font-size: 1.2rem; margin: 0 0 8px; }
  h2 .muted, h3 .muted { font-weight: 400; font-size: 1rem; }
  .card { background: var(--card); border-radius: 20px; padding: 20px; }
  progress { width: 100%; accent-color: var(--accent); }
  .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin: 0 0 4px; }
  ol { list-style: none; margin: 0 0 14px; padding: 4px 16px; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-bottom: 10px; font-size: 0.9rem; }
  /* The page follows the reading, so Stop has to come along. */
  .bar.playing { position: sticky; top: 0; z-index: 1; background: var(--bg); padding: 8px 0; }
  .dotted { text-decoration: underline dotted var(--accent) 2px; text-underline-offset: 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
  .ask { position: fixed; z-index: 4; left: 50%; translate: -50%; bottom: max(20px, env(safe-area-inset-bottom)); box-shadow: 0 4px 20px rgb(0 0 0 / 0.24); }
  .tutor { position: fixed; z-index: 3; display: grid; grid-template-rows: minmax(0, 1fr); overflow: hidden; background: var(--card); }
  @media (min-width: 1000px) {
    /*
     * The text is at most 56rem wide (40em in Page.svelte). The tutor comes right after it, reaching into the side margin
     * when the window has one, so the text only gets narrower in small windows.
     */
    .beside {
      --gap: 40px;
      --tutor: clamp(340px, 30vw, 440px);
      --edge: max(20px, calc(100vw - var(--pad) - 56rem - var(--gap) - var(--tutor)));
      padding-right: max(0px, calc(var(--edge) + var(--tutor) + var(--gap) - var(--pad)));
    }
    /* As tall as the chat, up to the window's height. */
    .tutor { right: var(--edge); top: 72px; max-height: calc(100dvh - 88px); width: var(--tutor); border: 1px solid var(--line); border-radius: 20px; }
  }
  @media (max-width: 999.98px) {
    .tutor { left: 0; right: 0; bottom: 0; height: 55dvh; border-top: 1px solid var(--line); box-shadow: 0 -6px 24px rgb(0 0 0 / 0.14); }
    /* So the last lines can be scrolled out from under it. */
    .beside { padding-bottom: 57dvh; }
  }
  details { color: var(--muted); }
  summary { cursor: pointer; padding: 6px 0; }
  ul { margin: 0; padding-left: 20px; }
</style>
