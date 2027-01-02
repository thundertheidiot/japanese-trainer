<script lang="ts">
  import { onDestroy } from 'svelte'
  import { backLayer } from '../lib/back.svelte'
  import StartBar from '../components/StartBar.svelte'
  import Choice from '../practice/Choice.svelte'
  import Fold from '../practice/Fold.svelte'
  import Prompt from '../components/Prompt.svelte'
  import { recordAnswer, statusOf } from '../lib/history.svelte'
  import { alignFurigana } from '../lib/japanese/furigana'
  import { compileReading } from '../lib/japanese/romaji'
  import { queueRound } from '../lib/outbox.svelte'
  import { isWord } from '../lib/quiz/produce'
  import type { QuizItem } from '../lib/quiz/types'
  import { syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import { known, knowWords } from '../mixups/studied.svelte'
  import { isKnown } from '../story/known'
  import { formsDue, producedId as itemId, producedStat as stat } from '../practice/grammar'
  import { FOCUS, FORMS, openForms, Plan, pointOf, reason, spoken, type Question } from './forms'
  import { inOwnKanji, kanjiSlip, slipOf } from './slips'
  import { conjugate } from './verbs'

  /** `autostart` skips the setup screen and asks what is due (used from Today), and `count` goes before the number set there. */
  let { autostart = false, count = 0, playing = $bindable(false), onfinish }: { autostart?: boolean; count?: number; playing?: boolean; onfinish?: () => void } = $props()

  const s = settings.forms
  /** About what is due, until you leave the round for the choices here. The day's session has no choices. */
  // svelte-ignore state_referenced_locally
  let forToday = $state(autostart)
  const size = $derived((forToday && count) || s.count)

  let phase = $state<'setup' | 'loading' | 'ask' | 'done'>('setup')
  let plan: Plan
  let index = $state(0)
  let question = $state.raw<Question | null>(null)
  let input = $state('')
  /** What was typed, once it was checked. */
  let given = $state<string | null>(null)
  let right = $state(false)
  /** Why it isn't counted either way, and you can type again. */
  let again = $state('')
  /** What was done wrong, if it's a known mistake. */
  let slip = $state<string | null>(null)
  let correct = $state(0)
  let missed = $state.raw<{ q: Question; given: string; slip: string | null }[]>([])
  let startedAt = 0
  let moves = 0

  /** The app shows only the round while there is one. */
  $effect(() => {
    playing = phase !== 'setup'
  })

  const answer = $derived(question && conjugate(question.verb, question.form.make))
  const chosen = () => FOCUS.find((f) => f.id === s.focus)?.forms ?? openForms(stat, isKnown)
  /** What the last round was about: it may all be right by now, and the day's session has nothing else to offer. */
  let before = $state.raw<string[]>([])
  function due(): string[] {
    if (!forToday) return []
    const now = formsDue()
    return now.length ? now : before
  }
  const ahead = $derived(due().length ? due() : chosen())
  const names = $derived(FORMS.filter((f) => ahead.includes(f.id)).map((f) => f.name))

  function item(text: string, reading: string): QuizItem {
    const c = compileReading(reading)
    return { id: text, prompt: text, segments: alignFurigana(text, reading), answers: [c?.canonical ?? reading], pattern: c?.pattern, script: 'kanji' }
  }

  async function start() {
    const mine = ++moves
    phase = 'loading'
    // Without Anki, the most common verbs do.
    await knowWords()
    if (mine !== moves) return
    const words = new Set(known.words.map((w) => w.prompt))
    const weight = (id: string) => {
      const h = stat(id)
      return !h ? 2 : h.due <= Date.now() ? 3 : h.box < 2 ? 1.5 : 1
    }
    const now = (before = due())
    plan = new Plan(now.length ? now : chosen(), (v) => words.has(v.dict), weight, Math.random, now.length > 0)
    index = -1
    correct = 0
    missed = []
    startedAt = Date.now()
    next()
  }

  function next() {
    hush()
    if (index + 1 >= size) return finish()
    index++
    question = plan.next()
    input = ''
    given = slip = null
    again = ''
    phase = 'ask'
    if (settings.speak) prepare(conjugate(question.verb, question.form.make).segments)
  }

  function submit() {
    if (!question || !answer || given !== null) return
    const typed = input.trim()
    const ok = isWord(item(answer.text, answer.reading), typed)
    const said = spoken(question.verb, question.form)
    if (!ok && said && isWord(item(said.text, said.reading), typed)) {
      again = `${said.text} is often said, but the full form is meant here.`
      input = ''
      return
    }
    if (!ok && isWord(item(answer.text, answer.reading), inOwnKanji(question.verb, typed))) {
      again = kanjiSlip(question.verb, typed)
      input = ''
      return
    }
    again = ''
    given = typed
    right = ok
    if (ok) correct++
    else {
      slip = typed ? slipOf(question.verb, question.form, typed) : null
      missed = [...missed, { q: question, given: typed, slip }]
      plan.missed(question)
    }
    if (settings.trackProgress) {
      const { id } = question.form
      recordAnswer({ id: itemId(id), prompt: pointOf(id).name, meaning: pointOf(id).short }, ok, { mode: 'conjugate', wrong: ok || !typed ? [] : [`${question.verb.dict}: ${typed}`] })
    }
    void speak(answer.segments)
  }

  function finish() {
    phase = 'done'
    if (settings.trackProgress) {
      const now = Date.now()
      queueRound({ at: now, mode: 'conjugate', source: 'forms', items: size, correct, seconds: Math.round((now - startedAt) / 100) / 10 })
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
    // Enter while composing picks an IME candidate.
    if (e.key !== 'Enter' || e.isComposing || e.repeat) return
    e.preventDefault()
    if (given === null) submit()
    else next()
  }

  /** Enter starts another round from the summary. In the day's session it goes on to the next step instead, see SessionBar. */
  function onsummarykey(e: KeyboardEvent) {
    // The Enter that finished the round still gets here, already handled.
    if (phase !== 'done' || count || e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    // On a button, Enter presses that button. Somebody may be typing in the dictionary next to it.
    if ((e.target as HTMLElement).closest?.('button, a, input, textarea, select, summary')) return
    e.preventDefault()
    void start()
  }

  onDestroy(() => {
    moves++
    hush()
    if (phase === 'ask') void syncHistory()
  })

  const focus = (el: HTMLElement) => el.focus()

  // svelte-ignore state_referenced_locally
  if (autostart) void start()
</script>

<svelte:window onkeydown={onsummarykey} />

{#if phase === 'setup'}
  <div class="lines">
    {#if !forToday}
      <Choice label="Forms" bind:value={s.focus} options={FOCUS} />
      <Choice label="How many" bind:value={s.count} options={[10, 20, 40].map((n) => ({ id: n, label: String(n) }))} />
    {/if}
    <Fold label="In this round" jp={names.length < 5} summary={names.length < 5 ? names.join('、') : `${names.length} forms`}>
      <ul class="points">
        {#each FORMS.filter((f) => ahead.includes(f.id)) as f (f.id)}
          {@const status = statusOf(itemId(f.id))}
          <li><details>
            <summary><span class="jp name">{f.name}</span> <span class="muted">{pointOf(f.id).short}</span> <span class="status" data-status={status}>{status}</span></summary>
            <p>{pointOf(f.id).explain}</p>
          </details></li>
        {/each}
      </ul>
    </Fold>
  </div>
  <StartBar size="{size} questions" what={forToday ? 'Due today' : FOCUS.find((f) => f.id === s.focus)?.label} onstart={start} />
{:else if phase === 'loading'}
  <div class="top">
    <span role="status">Looking up your words…</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
{:else if phase === 'ask' && question && answer}
  <div class="top">
    <span>{index + 1} / {size}</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
  <div class="card">
    <p class="verb"><Prompt item={item(question.verb.dict, question.verb.reading)} /></p>
    <p class="muted">{question.verb.meaning}</p>
    <p class="form"><span class="jp" lang="ja">{question.form.name}</span> <span class="muted">{pointOf(question.form.id).short}</span></p>
    {#key index}
      <input
        class="answer" class:bad={given !== null && !right} bind:value={input} readonly={given !== null} {onkeydown} use:focus
        placeholder="in Japanese" aria-label="The form in Japanese: rōmaji, kana or kanji" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"
      />
    {/key}
    <div role="status">
      {#if again}<p class="muted">{again}</p>{/if}
      {#if given !== null}
        <div class="result" class:ok={right}>
          <strong>{right ? 'Right' : 'Not quite'}</strong>
          <p class="right"><Prompt item={item(answer.text, answer.reading)} /></p>
          {#if slip}<p>{slip}</p>{/if}
          {#if !right}<p>{reason(question.verb, question.form)}</p>{/if}
        </div>
      {/if}
    </div>
    <!-- Pressing one leaves the focus where it is, so a phone keeps its keyboard open. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="actions" onmousedown={(e) => e.preventDefault()}>
      {#if given !== null}
        {#if canSpeak()}<button class="btn ghost" onclick={() => speak(answer!.segments, { force: true })}>Listen</button>{/if}
        <button class="btn" onclick={next}>{index + 1 < size ? 'Next' : 'Finish'}</button>
      {:else}
        <button class="btn" class:ghost={!input.trim()} onclick={submit}>{input.trim() ? 'Check' : "I don't know"}</button>
      {/if}
    </div>
  </div>
{:else if phase === 'done'}
  <h2 tabindex="-1" use:focus>{correct} of {size} right</h2>
  {#each missed as { q, given, slip }, i (i)}
    {@const a = conjugate(q.verb, q.form.make)}
    <div class="card missed">
      <p><span class="jp" lang="ja">{q.verb.dict}</span> → <span class="jp name" lang="ja">{a.text}</span> <span class="muted">{a.reading === a.text ? '' : a.reading}</span></p>
      {#if given}<p class="muted">You wrote {given}{slip ? `. ${slip}` : ''}</p>{/if}
      <p>{reason(q.verb, q.form)}</p>
    </div>
  {/each}
  <div class="actions left">
    <button class="btn" onclick={start}>Another round</button>
    <button class="btn ghost" onclick={quit}>Back</button>
  </div>
{/if}

<style>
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
  .card { background: var(--card); border-radius: 20px; padding: 16px; }
  .card p { margin: 4px 0; }
  .verb { font-size: 2rem; line-height: 1.8; }
  .form { font-size: 1.2rem; }
  .form .jp { font-weight: 600; color: var(--accent); }
  .card .form { margin-top: 14px; }
  .answer {
    font: inherit; font-family: var(--font-ui), var(--font-jp); font-size: 1.2rem; width: 100%; margin: 6px 0; padding: 10px 12px; border-radius: 12px; border: 0;
    background: var(--chip); color: var(--fg);
  }
  .answer.bad { color: var(--bad); }
  .result { margin-top: 10px; padding: 12px 16px; border-radius: 16px; background: color-mix(in srgb, var(--bad) 14%, var(--card)); }
  .result.ok { background: color-mix(in srgb, var(--ok) 14%, var(--card)); }
  .result strong { color: var(--bad); }
  .result.ok strong { color: var(--ok); }
  .right { font-size: 1.5rem; line-height: 1.9; }
  .missed { margin-bottom: 12px; padding: 14px 16px; }
  .actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
  .actions.left { justify-content: flex-start; }
</style>
