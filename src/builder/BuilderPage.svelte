<script lang="ts">
  import { onDestroy } from 'svelte'
  import { backLayer } from '../lib/back.svelte'
  import StartBar from '../components/StartBar.svelte'
  import Choice from '../practice/Choice.svelte'
  import Fold from '../practice/Fold.svelte'
  import { recordAnswer, statusOf } from '../lib/history.svelte'
  import { queueRound } from '../lib/outbox.svelte'
  import { shuffle } from '../lib/quiz/shuffle'
  import { syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import { isKana } from '../mixups/words'
  import { known, knowWords } from '../mixups/studied.svelte'
  import { particlesDue, pointOf, producedId as itemId, producedStat as stat } from '../practice/grammar'
  import Board, { type Tile } from './Board.svelte'
  import { check, type Check } from './check'
  import { JOBS, type Job, type JobId } from './jobs'
  import { answerOf, type Piece, type Sentence } from './make'
  import { FOCUS, openPoints, ORDER, Plan } from './plan'

  /** `autostart` skips the setup screen and asks what is due (used from Today), and `count` goes before the number set there. */
  let { autostart = false, count = 0, playing = $bindable(false), onfinish }: { autostart?: boolean; count?: number; playing?: boolean; onfinish?: () => void } = $props()

  const s = settings.builder
  /** About what is due, until you leave the round for the choices here. The day's session has no choices. */
  // svelte-ignore state_referenced_locally
  let forToday = $state(autostart)
  const size = $derived((forToday && count) || s.count)

  let phase = $state<'setup' | 'loading' | 'ask' | 'done'>('setup')
  let plan: Plan
  let index = $state(0)
  let sentence = $state.raw<Sentence | null>(null)
  let pieces = $state.raw<Piece[]>([])
  let tiles = $state.raw<Tile[]>([])
  let caret = $state(0)
  let result = $state.raw<Check | null>(null)
  /** Words changed since the last check: what was said about them may no longer hold. */
  let touched = $state.raw<string[]>([])
  let tries = $state(0)
  let gaveUp = $state(false)
  let firstTry = $state(0)
  /** Every rule that went wrong, with the sentence it went wrong in. */
  let missed = $state.raw<{ point: string; sentence: Sentence }[]>([])
  /** Rules explained before their first sentence. */
  let introduced: string[] = []
  let news = $state.raw<Job[]>([])
  let startedAt = 0
  let moves = 0

  /** The app shows only the round while there is one. */
  $effect(() => {
    playing = phase !== 'setup'
  })

  const solved = $derived(!!result?.ok || gaveUp)
  const answer = $derived(sentence && answerOf(sentence))
  const complete = $derived(pieces.length > 0 && tiles.filter((t) => 'word' in t).length === pieces.length)
  const problems = $derived(result?.phrases.filter((p) => p.state !== 'right' && !touched.includes(p.phrase.piece.id)) ?? [])
  const reordered = $derived.by(() => {
    const mine = tiles.flatMap((t) => ('word' in t ? [t.word] : []))
    return !!sentence?.phrases.some((p, i) => p.piece.id !== mine[i])
  })
  const marks = $derived(Object.fromEntries(solved ? [] : problems.map((p) => [p.phrase.piece.id, p.state])))
  /** What the last round was about: it may all be right by now, and the day's session has nothing else to offer. */
  let before = $state.raw<string[]>([])
  function due(): string[] {
    if (!forToday) return []
    const now = particlesDue()
    return now.length ? now : before
  }
  const ahead = $derived(due().length ? due() : (FOCUS.find((f) => f.id === s.focus)?.points ?? openPoints(stat)))
  const names = $derived(ORDER.filter((p) => ahead.includes(p)).map((p) => pointOf(p).name))

  async function start() {
    const mine = ++moves
    phase = 'loading'
    // Without Anki every word just comes with its meaning.
    await knowWords()
    if (mine !== moves) return
    const words = new Set(known.words.filter((w) => !isKana(w)).flatMap((w) => [w.prompt, w.reading ?? w.prompt]))
    const now = (before = due())
    plan = new Plan(now.length ? now : s.focus, stat, (w) => words.has(w))
    index = -1
    firstTry = 0
    missed = []
    introduced = []
    startedAt = Date.now()
    next()
  }

  function next() {
    hush()
    if (index + 1 >= size) return finish()
    index++
    const made = plan.next()
    sentence = made
    pieces = shuffle([...made.phrases.map((p) => p.piece), made.end])
    tiles = []
    caret = 0
    result = null
    touched = []
    tries = 0
    gaveUp = false
    const jobs = made.phrases.map((p) => JOBS[p.job]).filter((j) => !stat(j.point) && !introduced.includes(j.point))
    news = [...new Map(jobs.map((j) => [j.point, j])).values()]
    introduced.push(...news.map((j) => j.point))
    phase = 'ask'
    if (settings.speak) prepare(answerOf(made).segments)
  }

  function submit() {
    if (!sentence || !complete || solved) return
    const r = check(sentence, tiles)
    result = r
    touched = []
    if (tries++ === 0) {
      if (r.ok) firstTry++
      learn(sentence, r)
    }
    if (r.ok) return sayIt()
    // Behind the first word with a wrong particle, so that one tap puts another there.
    const wrong = r.phrases.find((p) => p.state !== 'right')
    if (wrong) caret = tiles.findIndex((t) => 'word' in t && t.word === wrong.phrase.piece.id) + 1
  }

  /** Only the first try shows what you know. A point used twice counts once, and as wrong if either was. */
  function learn(of: Sentence, r: Check) {
    plan.learn(r)
    const points = new Map<string, string[]>()
    for (const p of r.phrases) {
      const wrong = p.state === 'wrong'
      const point = wrong ? JOBS[p.phrase.job].point : p.state === 'right' ? p.point : undefined
      if (!point) continue
      const had = points.get(point) ?? []
      points.set(point, wrong ? [...had, `${p.phrase.piece.text}${p.given || ' '}${of.end.text}`] : had)
      if (wrong) missed = [...missed, { point, sentence: of }]
    }
    if (!settings.trackProgress) return
    for (const [point, wrong] of points) recordAnswer({ id: itemId(point), prompt: pointOf(point).name, meaning: pointOf(point).short }, !wrong.length, { mode: 'build', wrong })
  }

  function sayIt() {
    if (answer) void speak(answer.segments)
  }

  function showAnswer() {
    gaveUp = true
    sayIt()
  }

  function finish() {
    phase = 'done'
    if (settings.trackProgress) {
      const now = Date.now()
      queueRound({ at: now, mode: 'build', source: 'builder', items: size, correct: firstTry, seconds: Math.round((now - startedAt) / 100) / 10 })
      void syncHistory()
    }
    if (forToday) onfinish?.()
  }

  function quit() {
    moves++
    hush()
    void syncHistory()
    if (!count) forToday = false
    phase = 'setup'
  }

  // A round that began by itself leads back to where that was asked for, and not to the choices here.
  backLayer(() => !forToday && phase !== 'setup', quit)

  function onkeydown(e: KeyboardEvent) {
    // On a button, Enter presses that button.
    if (phase !== 'ask' || e.key !== 'Enter' || e.repeat || (e.target as HTMLElement).closest?.('button, input, select, summary')) return
    e.preventDefault()
    if (solved) next()
    else submit()
  }

  onDestroy(() => {
    moves++
    hush()
    if (phase === 'ask') void syncHistory()
  })

  const focus = (el: HTMLElement) => el.focus()
  /** What was put there instead, if it has a job of its own. */
  const usual = (particle: string) => (Object.keys(JOBS) as JobId[]).map((j) => JOBS[j]).filter((j) => j.particle === particle).map((j) => j.asks)
  /** One line for each rule that went wrong, most often first. */
  const lessons = $derived(
    [...new Set(missed.map((m) => m.point))]
      .map((point) => ({ point: pointOf(point), sentence: missed.find((m) => m.point === point)!.sentence, times: missed.filter((m) => m.point === point).length }))
      .sort((a, b) => b.times - a.times),
  )

  // svelte-ignore state_referenced_locally
  if (autostart) void start()
</script>

<svelte:window {onkeydown} />

{#snippet japanese(of: Sentence)}
  <span class="jp">{#each answerOf(of).segments as x, i (i)}{#if x.ruby}<ruby>{x.text}<rt>{x.ruby}</rt></ruby>{:else}{x.text}{/if}{/each}</span>
{/snippet}

{#if phase === 'setup'}
  <div class="lines">
    {#if !forToday}
      <Choice label="Particles" bind:value={s.focus} options={FOCUS} />
      <Choice label="How many" bind:value={s.count} options={[5, 10, 20].map((n) => ({ id: n, label: String(n) }))} />
    {/if}
    <Fold label="In this round" jp={names.length < 5} summary={names.length < 5 ? names.join('、') : `${names.length} uses`}>
      <ul class="points">
        {#each ORDER.filter((p) => ahead.includes(p)) as id (id)}
          {@const p = pointOf(id)}
          {@const status = statusOf(itemId(id))}
          <li><details>
            <summary><span class="jp name">{p.name}</span> <span class="muted">{p.short}</span> <span class="status" data-status={status}>{status}</span></summary>
            <p>{p.explain}</p>
          </details></li>
        {/each}
      </ul>
    </Fold>
  </div>
  <StartBar size="{size} sentences" what={forToday ? 'Due today' : FOCUS.find((f) => f.id === s.focus)?.label} onstart={start} />
{:else if phase === 'loading'}
  <div class="top">
    <span role="status">Looking up your words…</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
{:else if phase === 'ask' && sentence}
  <div class="top">
    <span>{index + 1} / {size}</span>
    <label><input type="checkbox" bind:checked={s.furigana} /> Furigana</label>
    <button class="link" onclick={quit}>Quit</button>
  </div>
  {#if news.length && !solved}
    <div class="new">
      {#each news as j (j.point)}<p><strong>New</strong> {j.why}</p>{/each}
    </div>
  {/if}
  {#key index}
    <p class="en" tabindex="-1" use:focus>{sentence.en}</p>
    <Board {pieces} bind:tiles bind:caret {marks} locked={solved} furigana={s.furigana} onedit={(word) => { if (word) touched = [...touched, word] }} />
  {/key}

  <div role="status">
    {#if solved}
      <div class="result" class:ok={!gaveUp}>
        <strong>{gaveUp ? 'It goes like this' : tries === 1 ? 'Right' : 'Right now'}</strong>
        <p class="answer">{@render japanese(sentence)}</p>
        {#if !gaveUp && reordered}<p class="muted small">This is the usual order. Yours works too.</p>{/if}
        <ul>
          {#each sentence.phrases as p (p.piece.id)}
            {@const job = JOBS[p.job]}
            {@const given = result?.phrases.find((x) => x.phrase === p)}
            <li><span class="jp word">{p.piece.text}<b>{job.particle}</b></span> <span>{job.why} {p.why ?? ''} {#if !gaveUp && given?.note}<em>{given.note}</em>{/if}</span></li>
          {/each}
        </ul>
      </div>
    {:else if result && (problems.length || result.order)}
      <div class="result" {@attach (el) => el.scrollIntoView?.({ block: 'nearest' })}>
        <strong>{problems.some((p) => p.state === 'wrong') || result.order ? 'Not quite' : 'Nearly'}</strong>
        {#if result.order}<p>{result.order}</p>{/if}
        {#each problems as p (p.phrase.piece.id)}
          {#if p.state === 'maybe'}
            <p><span class="jp word">{p.phrase.piece.text}{p.given}</span> {p.note}</p>
          {:else}
            <p>
              <span class="jp word">{p.phrase.piece.text}{p.given}</span>
              Here <span class="jp">{p.phrase.piece.text}</span> is {JOBS[p.phrase.job].asks}.
              {#if p.given && usual(p.given).length}<span class="jp">{p.given}</span> would be for {usual(p.given).join(', or ')}.{/if}
            </p>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
  <div class="actions">
    {#if solved}
      {#if canSpeak()}<button class="btn ghost" onclick={() => speak(answer!.segments, { force: true })}>Listen</button>{/if}
      <button class="btn" onclick={next} use:focus>{index + 1 < size ? 'Next' : 'Finish'}</button>
    {:else}
      {#if tries}<button class="btn ghost" onclick={showAnswer}>Show answer</button>{/if}
      <button class="btn" disabled={!complete} onclick={submit}>Check</button>
    {/if}
  </div>
  {#if !solved}<p class="muted small keys">1 to 0 and -: particles. Arrows: move. Backspace: remove. Enter: check.</p>{/if}
{:else if phase === 'done'}
  <h2 tabindex="-1" use:focus>{firstTry} of {size} right the first time</h2>
  {#if lessons.length}
    <p class="muted">Missed</p>
    {#each lessons as l (l.point.id)}
      <div class="card">
        <p><span class="jp name">{l.point.name}</span> <span class="muted">{l.point.short}{l.times > 1 ? `, missed ${l.times} times` : ''}</span></p>
        <p>{l.point.explain}</p>
        <p class="answer">{@render japanese(l.sentence)}</p>
        <p class="muted">{l.sentence.en}</p>
      </div>
    {/each}
  {/if}
  <div class="actions left">
    <button class="btn" onclick={start}>More sentences</button>
    <button class="btn ghost" onclick={quit}>Back</button>
  </div>
{/if}

<style>
  .small { font-size: 0.85rem; }
  h2 { font-size: 1.05rem; margin: 28px 0 8px; outline: none; }
  .points { list-style: none; margin: 0; padding: 0; }
  .points li + li { border-top: 1px solid var(--line); }
  .points summary { cursor: pointer; padding: 11px 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
  .points p { margin: 0; padding: 0 0 12px; }
  .name { font-weight: 600; }
  .status { margin-left: auto; font-size: 0.8rem; color: var(--muted); }
  .status[data-status='due'] { color: var(--accent); }
  .status[data-status='known'] { color: var(--ok); }
  .top { display: flex; justify-content: space-between; align-items: center; color: var(--muted); margin-bottom: 8px; }
  .top label { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; cursor: pointer; }
  .new { padding: 10px 16px; border-radius: 16px; background: color-mix(in srgb, var(--accent) 12%, var(--card)); }
  .new p { margin: 2px 0; }
  .new strong { color: var(--accent); }
  .en { font-size: 1.3rem; line-height: 1.4; margin: 14px 0; outline: none; }
  .result { margin-top: 14px; padding: 12px 16px; border-radius: 16px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); }
  .result.ok { background: color-mix(in srgb, var(--ok) 14%, var(--card)); }
  .result strong { color: var(--bad); }
  .result.ok strong { color: var(--ok); }
  .result p { margin: 4px 0; }
  .result ul { list-style: none; margin: 8px 0 0; padding: 0; font-size: 0.92rem; }
  .result li { display: grid; grid-template-columns: minmax(5.5em, auto) 1fr; gap: 10px; padding: 3px 0; }
  .word { font-weight: 600; }
  .word b { color: var(--accent); }
  em { font-style: normal; color: var(--muted); }
  .answer { font-size: 1.4rem; line-height: 2; }
  rt { font-size: max(0.45em, 11px); font-weight: 400; color: var(--muted); }
  .card { background: var(--card); border-radius: 20px; padding: 14px 16px; margin-bottom: 12px; }
  .card p { margin: 4px 0; }
  .actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
  .actions.left { justify-content: flex-start; }
</style>
