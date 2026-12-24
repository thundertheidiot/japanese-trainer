<script lang="ts">
  import { tick } from 'svelte'
  import type { StudyEvent } from '../../server/types'
  import { outbox } from '../lib/outbox.svelte'
  import { ankiUrl, mixupAnswers, server, serverReady, syncHistory } from '../lib/server.svelte'
  import { DUEL_SIZE } from './duel'
  import Duel from './Duel.svelte'
  import MixupMap from './MixupMap.svelte'
  import { likelyPairs, pickPairs, RIGHT, tally, type Pair } from './pairs'
  import { loadStudied, WordIndex, type Word } from './words'

  let loading = $state(true)
  let serverError = $state('')
  let ankiError = $state('')
  let answers = $state.raw<StudyEvent[]>([])
  let studied = $state.raw<Word[]>([])
  let failed = $state.raw(new Set<string>())
  let duel = $state.raw<Pair | null>(null)
  /** What the last duel did to its pair. */
  let news = $state('')
  let newsEl = $state<HTMLElement>()

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

  const tallies = $derived(tally(answers, new WordIndex(studied, answers)))
  const guesses = $derived(likelyPairs(studied, failed))
  const pairs = $derived(pickPairs(tallies, guesses))
  const groups = $derived([
    { title: 'Your mix-ups', about: 'You answered one for the other.', pairs: pairs.filter((p) => p.kind === 'real') },
    { title: 'Likely mix-ups', about: 'Only guesses: words that are alike, and at least one of them failed in Anki in the last 30 days.', pairs: pairs.filter((p) => p.kind === 'likely') },
  ].filter((g) => g.pairs.length))

  async function loadAnswers() {
    serverError = ''
    await syncHistory()
    let sent: StudyEvent[] = []
    try {
      if (server.online) sent = await mixupAnswers()
    } catch (e) {
      serverError = message(e)
    }
    // Without a server, or when it can't be reached, this browser still has its own answers.
    const have = new Set(sent.map((e) => e.uid))
    answers = [...sent, ...$state.snapshot(outbox.events).filter((e) => !have.has(e.uid))]
  }

  async function loadWords() {
    ankiError = ''
    try {
      ;({ words: studied, failed } = await loadStudied(await ankiUrl()))
    } catch (e) {
      ankiError = message(e)
    }
  }

  async function load() {
    loading = true
    await serverReady
    await Promise.all([loadAnswers(), loadWords()])
    loading = false
  }
  void load()

  function play(p: Pair) {
    news = ''
    duel = p
    window.scrollTo({ top: 0 })
  }

  async function close() {
    const { key, a, b } = duel!
    const strength = tallies.get(key)?.strength ?? 0
    const names = `${a.prompt} / ${b.prompt}`
    if (strength) news = `${names}: ${toClear(strength)}.`
    else if (!pairs.some((p) => p.key === key)) news = `${names} is settled and off the map.`
    duel = null
    window.scrollTo({ top: 0 })
    await tick()
    newsEl?.focus()
  }

  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const toClear = (strength: number) => `${count(Math.ceil(strength / RIGHT), 'right duel answer')} to clear`
  const detail = (p: Pair) => (p.kind === 'real' ? `Mixed up ${p.mixed === 1 ? 'once' : `${p.mixed} times`} · ${toClear(p.strength)}` : p.why)
  const gloss = (w: Word) => w.meaning ?? w.answers[0]
</script>

{#if duel}
  <Duel a={duel.a} b={duel.b} onanswer={(e) => (answers = [...answers, { uid: '', ...e }])} onclose={close} />
{:else}
  {#if serverError}
    <p class="error" role="alert">{serverError} <button class="link" onclick={load}>Retry</button></p>
  {/if}
  {#if ankiError}
    <p class="error" role="alert">Your Anki words are missing here. {ankiError} <button class="link" onclick={load}>Retry</button></p>
  {/if}
  {#if !loading && !server.online}
    <p class="muted">The trainer's server isn't running here, so this only knows the answers given in this browser.</p>
  {/if}
  {#if news}<p class="news" role="status" tabindex="-1" bind:this={newsEl}>{news}</p>{/if}

  {#if loading}
    <p class="muted" role="status">Looking for mix-ups…</p>
  {:else if !pairs.length}
    <div class="panel">
      <p><strong>No mix-ups to show.</strong></p>
      <p class="muted">When you answer one word or kana for another in a drill, the two show up here, and you can play them against each other until they stay apart.</p>
    </div>
  {:else}
    <p class="muted">What you mix up with what. Tap a line to play the two against each other: {DUEL_SIZE} quick questions.</p>
    <div class="panel map">
      <MixupMap {pairs} onplay={play} />
      <p class="legend muted">
        {#if groups.some((g) => g.pairs[0].kind === 'real')}<span><i class="real"></i> mixed up by you, thicker is more often</span>{/if}
        {#if groups.some((g) => g.pairs[0].kind === 'likely')}<span><i class="likely"></i> only a guess</span>{/if}
      </p>
    </div>
    {#each groups as g (g.title)}
      <h2>{g.title}</h2>
      <p class="muted about">{g.about}</p>
      <ul>
        {#each g.pairs as p (p.key)}
          <li>
            <button class="pair" class:real={p.kind === 'real'} onclick={() => play(p)}>
              <span class="words">
                {#each [p.a, p.b] as w (w.id)}<span><span class="jp" lang="ja">{w.prompt}</span> {gloss(w)}</span>{/each}
              </span>
              <span class="muted small">{detail(p)}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/each}
  {/if}
{/if}

<style>
  .muted { color: var(--muted); }
  .small { font-size: 0.85rem; }
  .error { color: var(--bad); font-weight: 600; }
  .news { color: var(--ok); font-weight: 600; outline: none; }
  .panel { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; margin-bottom: 14px; }
  .panel p { margin: 0 0 6px; }
  .panel.map { padding: 6px; }
  .panel .legend { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 6px 8px; font-size: 0.85rem; }
  .legend i { display: inline-block; width: 28px; border-top: 4px solid var(--bad); vertical-align: middle; margin-right: 4px; }
  .legend .likely { border-top: 2px dashed var(--muted); }
  h2 { font-size: 1.1rem; margin: 20px 0 0; }
  .about { margin: 2px 0 10px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 8px; }
  li { display: grid; }
  .pair {
    display: flex; flex-direction: column; justify-content: space-between; gap: 6px; min-width: 0; width: 100%; padding: 10px 14px; text-align: left;
    background: var(--card); color: var(--fg); border: 1px dashed var(--muted); border-radius: 12px; font: inherit; cursor: pointer;
  }
  .pair.real { border: 1px solid var(--line); border-left: 4px solid var(--bad); }
  .pair:hover { border-color: var(--accent); }
  .words { display: grid; gap: 2px; overflow-wrap: anywhere; }
  .words .jp { font-size: 1.2rem; font-weight: 700; margin-right: 4px; }
</style>
