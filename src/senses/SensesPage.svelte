<script lang="ts">
  import { onDestroy } from 'svelte'
  import StartBar from '../components/StartBar.svelte'
  import { backLayer } from '../lib/back.svelte'
  import { history, recordAnswer, statusOf } from '../lib/history.svelte'
  import { queueRound } from '../lib/outbox.svelte'
  import { sharedState } from '../lib/persisted.svelte'
  import { syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import SentenceText from '../mixups/SentenceText.svelte'
  import { known, knowWords } from '../mixups/studied.svelte'
  import { isKana } from '../mixups/words'
  import Choice from '../practice/Choice.svelte'
  import Fold from '../practice/Fold.svelte'
  import { studiedWords } from '../sentences/premade'
  import { chosen, itemId, keyOf, loadSenses, Round, type Question, type Sense, type SenseWord } from './senses'

  let { playing = $bindable(false) }: { playing?: boolean } = $props()

  const s = settings.senses
  /** How often each sentence was asked. */
  const picks = sharedState<Record<string, number>>('japanese:senses:v1', {})

  let phase = $state<'setup' | 'loading' | 'ask' | 'done'>('setup')
  let all = $state.raw<SenseWord[]>([])
  let error = $state('')
  let round: Round
  let questions = $state.raw<Question[]>([])
  let index = $state(0)
  let picked = $state.raw<Sense | null>(null)
  let missed = $state.raw<{ q: Question; picked: Sense }[]>([])
  let startedAt = 0
  /** Changes when a round starts or is left, so that words looked up late don't start one. */
  let moves = 0

  /** The app shows only the round while there is one. */
  $effect(() => {
    playing = phase !== 'setup'
  })

  const studied = $derived(studiedWords(known.words.filter((w) => !isKana(w)).map((w) => ({ text: w.prompt, reading: w.reading ?? w.prompt }))))
  const onCards = $derived(all.some((w) => studied.has(keyOf(w))))
  const from = $derived([...(onCards ? [{ id: 'mine', label: 'On my cards' }] : []), { id: 'all', label: 'All' }, ...all.map((w) => ({ id: keyOf(w), label: w.word }))])
  const picking = $derived(from.some((f) => f.id === s.from) ? s.from : 'all')
  const words = $derived(chosen(all, picking, studied))
  /** One word may have fewer sentences than were asked for. */
  const size = $derived(Math.min(s.count, words.reduce((n, w) => n + w.senses.reduce((m, x) => m + x.sentences.length, 0), 0)))

  const loaded = loadSenses().then((w) => void (all = w), () => void (error = "Can't load the sentences."))
  const ready = Promise.all([loaded, knowWords()])

  const q = $derived(questions[index])
  const right = $derived(!!picked && picked === q?.sense)
  const segments = (x: Question) => x.sentence.parts.flatMap((p) => p.segments)

  async function start() {
    const mine = ++moves
    phase = 'loading'
    await ready
    if (mine !== moves) return
    if (!all.length) return void (phase = 'setup')
    round = new Round(words, size, (id) => history[id], (ja) => picks.state[ja] ?? 0)
    index = -1
    missed = []
    startedAt = Date.now()
    next()
  }

  function next() {
    hush()
    questions = round.questions
    if (index + 1 >= questions.length) return finish()
    index++
    picked = null
    phase = 'ask'
    if (settings.speak) prepare(segments(questions[index]))
  }

  function pick(sense: Sense) {
    if (phase !== 'ask' || picked) return
    picked = sense
    const { word, sense: meant, ja } = q
    const ok = sense === meant
    picks.update(() => (picks.state[ja] = (picks.state[ja] ?? 0) + 1))
    if (!ok) {
      missed = [...missed, { q, picked: sense }]
      round.missed(index)
    }
    if (settings.trackProgress) recordAnswer({ id: itemId(word, meant), prompt: word.word, reading: word.reading === word.word ? undefined : word.reading, meaning: meant.en }, ok, { mode: 'sense', wrong: ok ? [] : [sense.en] })
    void speak(segments(q))
  }

  function finish() {
    phase = 'done'
    if (!settings.trackProgress) return
    const now = Date.now()
    queueRound({ at: now, mode: 'sense', source: 'senses', items: questions.length, correct: questions.length - missed.length, seconds: Math.round((now - startedAt) / 100) / 10 })
    void syncHistory()
  }

  function quit() {
    moves++
    hush()
    void syncHistory()
    phase = 'setup'
  }

  backLayer(() => phase !== 'setup', quit)

  function onkeydown(e: KeyboardEvent) {
    if (phase !== 'ask' || picked || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    // Somebody may be typing in the dictionary next to it.
    if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return
    const sense = /^[1-9]$/.test(e.key) && q.word.senses[Number(e.key) - 1]
    if (!sense) return
    e.preventDefault()
    pick(sense)
  }

  onDestroy(() => {
    moves++
    hush()
    if (phase === 'ask') void syncHistory()
  })

  const focus = (el: HTMLElement) => el.focus()
</script>

<svelte:window {onkeydown} />

{#if phase === 'setup'}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="lines">
    <Choice label="Words" bind:value={() => picking, (v) => (s.from = v)} options={from} />
    <Choice label="How many" bind:value={s.count} options={[10, 20, 40].map((n) => ({ id: n, label: String(n) }))} />
    <Fold label="Meanings" jp={words.length < 5} summary={words.length < 5 ? words.map((w) => w.word).join('、') : `${words.length} words`}>
      <ul class="words">
        {#each words as w (keyOf(w))}
          <li><details>
            <summary><span class="jp name" lang="ja">{w.word}</span> <span class="muted">{w.senses.map((x) => x.en).join(' · ')}</span></summary>
            <dl>
              {#each w.senses as x (x.id)}
                {@const status = statusOf(itemId(w, x))}
                <dt>{x.en} <span class="status" data-status={status}>{status}</span></dt>
                <dd>{x.why}</dd>
              {/each}
            </dl>
          </details></li>
        {/each}
      </ul>
    </Fold>
  </div>
  <StartBar size={size ? `${size} sentences` : ''} what={from.find((f) => f.id === picking)?.label} disabled={!size} onstart={start} />
{:else if phase === 'loading'}
  <div class="top">
    <span role="status">Looking up your words…</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
{:else if phase === 'ask' && q}
  <div class="top">
    <span>{index + 1} / {questions.length}</span>
    <label><input type="checkbox" bind:checked={s.furigana} /> Furigana</label>
    <button class="link" onclick={quit}>Quit</button>
  </div>
  {#key q}
    <div class="question" tabindex="-1" use:focus>
      <p class="ask">What does <span class="jp" lang="ja">{q.word.word}</span> mean here?</p>
      <p class="sentence" class:vertical={settings.vertical}><SentenceText sentence={q.sentence} furigana={s.furigana || !!picked} /></p>
    </div>
    <div class="options">
      {#each q.word.senses as x, i (x.id)}
        <button class="option" class:ok={picked && x === q.sense} class:bad={picked === x && !right} disabled={!!picked} onclick={() => pick(x)}>
          <kbd aria-hidden="true">{i + 1}</kbd>{x.en}
        </button>
      {/each}
    </div>
  {/key}
  <div role="status">
    {#if picked}
      <div class="result" class:ok={right}>
        <strong>{right ? 'Right' : 'Not quite'}</strong>
        <p class="en">{q.sentence.en}</p>
        <p>{q.sense.why}</p>
      </div>
    {/if}
  </div>
  {#if picked}
    <div class="actions">
      {#if canSpeak()}<button class="btn ghost" onclick={() => speak(segments(q), { force: true })}>Listen</button>{/if}
      <button class="btn" onclick={next} use:focus>{index + 1 < questions.length ? 'Next' : 'Finish'}</button>
    </div>
  {/if}
{:else if phase === 'done'}
  <h2 tabindex="-1" use:focus>{questions.length - missed.length} of {questions.length} right</h2>
  {#each missed as { q, picked }, i (i)}
    <div class="missed">
      <p class="again"><SentenceText sentence={q.sentence} /></p>
      <p>{q.sentence.en}</p>
      <p><b><span class="jp" lang="ja">{q.word.word}</span>: {q.sense.en}</b></p>
      <p>{q.sense.why}</p>
      <p class="muted">You picked “{picked.en}”</p>
    </div>
  {/each}
  <div class="actions left">
    <button class="btn" onclick={start}>Another round</button>
    <button class="btn ghost" onclick={() => (phase = 'setup')}>Back</button>
  </div>
{/if}

<style>
  .error { color: var(--bad); font-weight: 600; }
  h2 { font-size: 1.05rem; margin: 28px 0 8px; outline: none; }
  .words { list-style: none; margin: 0; padding: 0; }
  .words li + li { border-top: 1px solid var(--line); }
  .words summary { cursor: pointer; padding: 11px 0; }
  .name { margin-right: 6px; font-weight: 600; }
  dl { margin: 0; padding: 0 0 12px; }
  dt { display: flex; align-items: baseline; gap: 10px; font-weight: 600; }
  dd { margin: 0 0 8px; }
  .status { margin-left: auto; font-size: 0.8rem; font-weight: 400; color: var(--muted); }
  .status[data-status='due'] { color: var(--accent); }
  .status[data-status='known'] { color: var(--ok); }
  .top { display: flex; justify-content: space-between; align-items: center; color: var(--muted); margin-bottom: 8px; }
  .top label { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; cursor: pointer; }
  .question { background: var(--card); border-radius: 20px; padding: 16px; min-height: 150px; text-align: center; outline: none; display: flex; flex-direction: column; justify-content: center; }
  .question p { margin: 0; }
  .question .ask { color: var(--muted); margin-bottom: 8px; }
  .sentence { font-size: 1.6rem; line-height: 2; }
  .sentence.vertical { max-height: 46dvh; max-width: 100%; align-self: center; overflow-x: auto; text-align: start; }
  .options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 10px; margin-top: 12px; }
  .option {
    position: relative; min-height: 64px; min-width: 0; padding: 12px 34px; border-radius: 16px; border: 0;
    background: var(--soil); color: var(--fg); font: inherit; font-size: 1.05rem; line-height: 1.35; cursor: pointer; overflow-wrap: anywhere;
  }
  .option:hover:enabled { background: var(--soil-dark); }
  .option:disabled { cursor: default; }
  .option.ok { background: color-mix(in srgb, var(--ok) 38%, var(--card)); }
  .option.bad { background: color-mix(in srgb, var(--bad) 38%, var(--card)); }
  kbd { position: absolute; top: 8px; left: 14px; font: inherit; font-size: 0.85rem; }
  .result { margin-top: 12px; padding: 12px 16px; border-radius: 16px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); }
  .result.ok { background: color-mix(in srgb, var(--ok) 14%, var(--card)); }
  .result p { margin: 4px 0; }
  .result strong { color: var(--bad); }
  .result.ok strong { color: var(--ok); }
  .en { font-size: 1.15rem; }
  .missed { margin-bottom: 12px; padding: 14px 16px; background: var(--card); border-radius: 20px; }
  .missed p { margin: 4px 0; }
  .again { font-size: 1.3rem; line-height: 1.9; }
  .actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
  .actions.left { justify-content: flex-start; }
  @media (max-width: 819.98px) { .option { min-height: 52px; } .question { min-height: 120px; } }
</style>
