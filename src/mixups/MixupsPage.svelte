<script lang="ts">
  import { tick } from 'svelte'
  import type { OwnPair, StudyEvent } from '../../server/types'
  import { outbox } from '../lib/outbox.svelte'
  import { ankiUrl, mixupAnswers, server, serverReady, syncHistory } from '../lib/server.svelte'
  import { DUEL_SIZE } from './duel'
  import Duel from './Duel.svelte'
  import MixupMap from './MixupMap.svelte'
  import { changeOwn, own, syncOwn } from './own.svelte'
  import PairForm from './PairForm.svelte'
  import { likelyPairs, ownPairs, pairKey, pickPairs, RIGHT, tally, type Pair } from './pairs'
  import { loadStudied, WordIndex, type Word } from './words'

  let loading = $state(true)
  let serverError = $state('')
  /** Why the pairs you added aren't on the server. */
  let ownError = $state('')
  let ankiError = $state('')
  let answers = $state.raw<StudyEvent[]>([])
  let studied = $state.raw<Word[]>([])
  let failed = $state.raw(new Set<string>())
  let duel = $state.raw<Pair | null>(null)
  let adding = $state(false)
  /** What the last duel or change did to its pair. */
  let news = $state('')
  let newsEl = $state<HTMLElement>()

  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

  const index = $derived(new WordIndex(studied, answers, own.pairs.flatMap((p) => [p.a, p.b])))
  const tallies = $derived(tally(answers, index))
  const guesses = $derived(likelyPairs(studied, failed))
  const mine = $derived(ownPairs(own.pairs, index, tallies))
  const pairs = $derived(pickPairs(tallies, guesses, mine))
  const drawn = $derived(pairs.filter((p) => !p.own?.blocked))
  const groups = $derived([
    { title: 'Pairs you added', about: 'They stay here until you remove them.', pairs: mine },
    { title: 'Your mix-ups', about: 'You answered one for the other.', pairs: pairs.filter((p) => p.kind === 'real' && !p.own) },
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

  async function sendOwn() {
    ownError = ''
    try {
      await syncOwn()
    } catch (e) {
      ownError = message(e)
    }
  }

  async function load() {
    loading = true
    await serverReady
    await Promise.all([loadAnswers(), loadWords(), sendOwn()])
    loading = false
  }
  void load()

  function play(p: Pair) {
    news = ''
    duel = p
    window.scrollTo({ top: 0 })
  }

  const names = (p: Pick<Pair, 'a' | 'b'>) => `${p.a.prompt} / ${p.b.prompt}`

  async function tell(what: string) {
    news = what
    await tick()
    newsEl?.focus()
  }

  function add(a: Word, b: Word, playNow: boolean) {
    const plain = ({ id, prompt, reading, meaning }: Word) => ({ id, prompt, reading, meaning })
    changeOwn({ add: { a: plain(a), b: plain(b) } })
    void sendOwn()
    adding = false
    const pair = mine.find((p) => p.key === pairKey(a, b))
    if (playNow && pair) play(pair)
    else void tell(`${names({ a, b })} is on the map.`)
  }

  function remove(p: Pair, saved: OwnPair[]) {
    for (const pair of saved) changeOwn({ remove: $state.snapshot(pair) as OwnPair })
    void sendOwn()
    void tell(`${names(p)} is no longer one of your pairs.`)
  }

  async function close() {
    const { key } = duel!
    const strength = tallies.get(key)?.strength ?? 0
    const kept = mine.find((p) => p.key === key)
    let what = ''
    if (strength) what = `${names(duel!)}: ${toClear(strength)}.`
    else if (kept) what = `${names(kept)}: ${detail(kept).toLowerCase()}.`
    else if (!pairs.some((p) => p.key === key)) what = `${names(duel!)} is settled and off the map.`
    duel = null
    window.scrollTo({ top: 0 })
    await tell(what)
  }

  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const toClear = (strength: number) => `${count(Math.ceil(strength / RIGHT), 'right duel answer')} to clear`
  function detail(p: Pair): string {
    if (p.own?.blocked) return p.own.blocked
    if (p.kind === 'real') return `Mixed up ${p.mixed === 1 ? 'once' : `${p.mixed} times`} · ${toClear(p.strength)}`
    if (p.own) return p.own.right ? `${p.own.right} right in a row` : 'Not played yet'
    return p.why
  }
  const gloss = (w: Word) => w.meaning ?? w.answers[0]
</script>

{#if duel}
  <div class="narrow"><Duel a={duel.a} b={duel.b} onanswer={(e) => (answers = [...answers, { uid: '', ...e }])} onclose={close} /></div>
{:else}
  {#if serverError}
    <p class="error" role="alert">{serverError} <button class="link" onclick={load}>Retry</button></p>
  {/if}
  {#if ankiError}
    <p class="error" role="alert">Your Anki words are missing here. {ankiError} <button class="link" onclick={load}>Retry</button></p>
  {/if}
  {#if ownError}
    <p class="error" role="alert">The pairs you added are only on this device for now. {ownError} <button class="link" onclick={sendOwn}>Retry</button></p>
  {/if}
  {#if !loading && !server.online}
    <p class="muted">The trainer's server isn't running here, so this only knows the answers given in this browser.</p>
  {/if}
  {#if news}<p class="news" role="status" tabindex="-1" bind:this={newsEl}>{news}</p>{/if}

  {#if loading}
    <p class="muted" role="status">Looking for mix-ups…</p>
  {:else}
    {#if adding}
      <PairForm {studied} added={new Set(mine.map((p) => p.key))} onadd={add} onclose={() => (adding = false)} />
    {:else}
      <p><button class="btn small ghost" onclick={() => { news = ''; adding = true }}>Add a pair</button></p>
    {/if}
    {#if !pairs.length}
      <div class="panel">
        <p><strong>No mix-ups to show.</strong></p>
        <p class="muted">When you answer one word or kana for another in a drill, the two show up here, and you can play them against each other until they stay apart. You can also add two yourself.</p>
      </div>
    {:else}
      <p class="muted">What you mix up with what. Tap a line to play the two against each other: {DUEL_SIZE} quick questions.</p>
      {#if drawn.length}<div class="panel map">
        <MixupMap pairs={drawn} onplay={play} />
        <p class="legend muted">
          {#if drawn.some((p) => p.kind === 'own')}<span><i class="own"></i> added by you</span>{/if}
          {#if drawn.some((p) => p.kind === 'real')}<span><i class="real"></i> mixed up by you, thicker is more often</span>{/if}
          {#if drawn.some((p) => p.kind === 'likely')}<span><i class="likely"></i> only a guess</span>{/if}
        </p>
      </div>{/if}
      {#each groups as g (g.title)}
        <h2>{g.title}</h2>
        <p class="muted about">{g.about}</p>
        <ul>
          {#each g.pairs as p (p.key)}
            <li>
              <button class="pair" class:real={p.kind !== 'likely'} disabled={!!p.own?.blocked} onclick={() => play(p)}>
                <span class="words">
                  {#each [p.a, p.b] as w (w.id)}<span><span class="jp" lang="ja">{w.prompt}</span> {gloss(w)}</span>{/each}
                </span>
                <span class="muted small">{detail(p)}</span>
              </button>
              {#if p.own}{@const { saved } = p.own}<button class="link remove" aria-label="Remove {names(p)}" onclick={() => remove(p, saved)}>Remove</button>{/if}
            </li>
          {/each}
        </ul>
      {/each}
    {/if}
  {/if}
{/if}

<style>
  .small { font-size: 0.85rem; }
  .error { color: var(--bad); font-weight: 600; }
  .news { color: var(--ok); font-weight: 600; outline: none; }
  .panel { background: var(--card); border-radius: 20px; padding: 16px; margin-bottom: 14px; }
  .panel p { margin: 0 0 6px; }
  .panel.map { padding: 6px; }
  .panel .legend { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 6px 8px; font-size: 0.85rem; }
  .legend i { display: inline-block; width: 28px; border-top: 4px solid var(--bad); vertical-align: middle; margin-right: 4px; }
  .legend .own { border-top-color: var(--accent); }
  .legend .likely { border-top: 2px dashed var(--muted); }
  h2 { font-size: 1.1rem; margin: 20px 0 0; }
  .about { margin: 2px 0 10px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 8px; }
  li { display: grid; position: relative; }
  .remove { position: absolute; right: 8px; bottom: 5px; }
  .pair {
    display: flex; flex-direction: column; justify-content: space-between; gap: 6px; min-width: 0; width: 100%; padding: 10px 14px; text-align: left;
    background: var(--card); color: var(--fg); border: 1px dashed var(--muted); border-radius: 16px; font: inherit; cursor: pointer;
  }
  /* Guesses are only outlined. */
  .pair.real { border: 1px solid transparent; }
  .pair:disabled { cursor: default; }
  /* Room for Remove, which lies on top. */
  .pair:has(+ .remove) .small { padding-right: 72px; }
  .pair:hover:enabled { border-color: var(--accent); }
  .words { display: grid; gap: 2px; overflow-wrap: anywhere; }
  .words .jp { font-size: 1.2rem; font-weight: 700; margin-right: 4px; }
</style>
