<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { backLayer } from '../lib/back.svelte'
  import type { CheckResult, Direction, FailedSentence, PracticeSentence, StudyWord } from '../../server/types'
  import { skillId } from '../../server/schedule'
  import Prompt from '../components/Prompt.svelte'
  import StartBar from '../components/StartBar.svelte'
  import Choice from '../practice/Choice.svelte'
  import Conversation from './Conversation.svelte'
  import { recordAnswer } from '../lib/history.svelte'
  import { shuffle } from '../lib/quiz/shuffle'
  import type { QuizItem } from '../lib/quiz/types'
  import { ankiUrl, checkAnswer, generateSentences, loadFailedSentences, overrule, saveAnswer, server, serverReady, syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import { metOf, pointOf, recordMissed } from '../practice/grammar'
  import { parseAnkiFurigana } from '../sources/anki/notes'
  import { findWords, WINDOWS } from '../sources/anki/words'
  import { isKnownAnswer, loadPremade, NEW_WORDS, premadeSentences } from './premade'

  /** `autostart` skips the setup screen (used from Today); `grammar` presets the grammar point, and `count` goes before the number set there. With `both`, every other one is translated into Japanese. */
  let { grammar = '', autostart = false, count = 0, both = false, playing = $bindable(false), onfinish }: { grammar?: string; autostart?: boolean; count?: number; both?: boolean; playing?: boolean; onfinish?: () => void } = $props()

  /** Enough for variety without swamping the prompt. */
  const MAX_WORDS = 40

  const s = settings.sentences
  // svelte-ignore state_referenced_locally
  let topic = $state(grammar)
  let phase = $state<'setup' | 'loading' | 'ask' | 'done'>('setup')
  let error = $state('')
  let empty = $state(false)
  let retrying = $state(false)
  type Question = Omit<FailedSentence, 'previous'> & { previous?: FailedSentence['previous']; fresh?: StudyWord[]; premade?: boolean }
  let questions = $state.raw<Question[]>([])
  let index = $state(0)
  let answer = $state('')
  let checking = $state(false)
  let result = $state<CheckResult | null>(null)
  /** What the AI said isn't counted yet: you may say that you were right, until you move on. */
  let open = $state(false)
  /** Almost right: you get a hint, and can correct your answer before seeing the right one. */
  let fixing = $state(false)
  /** The answer before that, when it was given, and what came of the second. Only the first counts. */
  let first = $state('')
  let firstAt = 0
  let field = $state<HTMLTextAreaElement>()
  let second = $state.raw<CheckResult | null>(null)
  /** Without an AI: the answer is shown and you say whether yours was right. */
  let judging = $state(false)
  let log = $state<{ sentence: PracticeSentence; result: CheckResult }[]>([])
  let ready = $state(false)
  /** Changes when a round starts or is left, so a late reply can't land in the next one. */
  let round = 0

  /** The app shows only the round while there is one. */
  $effect(() => {
    playing = phase !== 'setup'
  })

  // What went wrong was about the settings as they were.
  $effect(() => {
    void [s.window, s.direction, s.source]
    error = ''
  })

  const current = $derived(questions[index])
  const shown = $derived(judging || (!!result && !fixing))
  /** Premade sentences can't be about a grammar point, so one that was asked for is always written. */
  const written = $derived(!!server.ai && (s.source === 'ai' || !!grammar))
  const byAi = $derived(!!server.ai && (!current?.premade || s.alwaysAi))
  const direction = $derived(current?.direction)
  const japanese = $derived(current ? parseAnkiFurigana(current.sentence.ja) : null)

  const asItem = (p: ReturnType<typeof parseAnkiFurigana>, furigana: boolean): QuizItem =>
    ({ id: p.text, prompt: p.text, segments: furigana ? p.segments : undefined, answers: [], script: 'kanji' })

  async function newQuestions(size: number): Promise<Question[]> {
    const grammar = topic.trim() || undefined
    const { direction, window } = s
    const mixed = both
    const useFallback = autostart
    const url = await ankiUrl()
    const asked = (i: number): Direction => (mixed ? (i % 2 ? 'en-ja' : 'ja-en') : direction)
    if (!written) return (await premadeSentences(url, window, size, s.newWords)).map((q, i) => ({ ...q, direction: asked(i), premade: true }))
    let entries = await findWords(url, window)
    // From Today there may be no cards yet this week; anything studied will do.
    if (!entries.length && useFallback) entries = await findWords(url, '-is:new')
    if (!entries.length) throw new Error('No words found for that choice. Pick a wider one.')
    const words = shuffle(entries).slice(0, MAX_WORDS).map(({ id, text, reading, meaning }) => ({ id, text, reading, meaning }))
    const sentences = await generateSentences({ words, count: size, direction, grammar })
    return sentences.map((sentence, i) => ({
      sentence, words: words.filter((w) => sentence.wordIds.includes(w.id)),
      direction: asked(i), grammar,
    }))
  }

  async function failedQuestions(size: number): Promise<Question[]> {
    const [failed, all] = await Promise.all([loadFailedSentences(size), loadPremade().catch(() => [])])
    const premade = new Set(all.map((p) => p.ja))
    return failed.map((q) => ({ ...q, premade: premade.has(q.sentence.ja) }))
  }

  async function start(redo = false) {
    const mine = ++round
    retrying = redo
    checking = judging = false
    phase = 'loading'
    error = ''
    empty = false
    try {
      const size = count || s.count
      const found = await (redo ? failedQuestions(size) : newQuestions(size))
      if (mine !== round) return
      if (!found.length) {
        empty = redo
        phase = 'setup'
        return
      }
      questions = found
      index = 0
      log = []
      clear()
      phase = 'ask'
    } catch (e) {
      if (mine !== round) return
      error = e instanceof Error ? e.message : String(e)
      phase = 'setup'
    }
  }

  function clear() {
    answer = first = ''
    result = second = null
    open = fixing = false
  }

  /** Counts what the AI said, as of when it was answered: a reply may come late, after newer answers. */
  function settle() {
    if (!open || !result) return
    open = false
    const { sentence, words, direction: asked } = current
    log.push({ sentence, result })
    keep(words, asked, result, first, firstAt)
  }

  function keep(words: StudyWord[], asked: Direction, r: CheckResult, given: string, at: number) {
    if (settings.trackProgress) recordMissed(r.missedGrammar ?? [], given, at)
    recordWords(words, asked, r.missedIds, at)
  }

  function recordWords(words: StudyWord[], asked: Direction, missedIds: string[], now = Date.now()) {
    if (!settings.trackProgress) return
    for (const w of words)
      recordAnswer({ id: skillId(w.id, asked === 'ja-en' ? 'meaning' : 'production'), prompt: w.text, reading: w.reading, meaning: w.meaning }, !missedIds.includes(w.id), { now, mode: 'sentences' })
    void syncHistory()
  }

  /** Only finds out whether it's a known answer. If not, that is up to you. */
  async function checkHere() {
    const mine = round
    const { sentence, direction: asked } = current
    checking = true
    error = ''
    const known = isKnownAnswer(sentence, asked, answer, await loadPremade().catch(() => []))
    if (mine !== round) return
    checking = false
    if (known) return mark('correct')
    judging = true
    if (japanese) void speak(japanese.segments)
  }

  async function mark(verdict: 'correct' | 'wrong') {
    if (checking) return
    const mine = round
    const { sentence, words, direction: asked, grammar } = current
    const judged = judging
    checking = true
    error = ''
    try {
      await saveAnswer({ sentence, words, direction: asked, answer: answer.trim(), grammar, verdict })
      // Which word it was that went wrong, nobody knows.
      if (verdict === 'correct') recordWords(words, asked, [])
      if (mine !== round) return
      result = { verdict, feedback: '', missedIds: [] }
      log.push({ sentence, result })
      if (judged) next()
      else if (japanese) void speak(japanese.segments)
    } catch (e) {
      if (mine === round) error = e instanceof Error ? e.message : String(e)
    } finally {
      if (mine === round) checking = false
    }
  }

  async function check() {
    if (!current || checking || shown || !answer.trim()) return
    if (fixing) return tryAgain()
    return byAi ? askAi() : checkHere()
  }

  async function askAi() {
    if (checking) return
    checking = true
    error = ''
    const mine = round
    const { sentence, words, direction: asked, grammar } = current
    // Made while the answer is checked.
    if (japanese && settings.speak) prepare(japanese.segments)
    try {
      const given = answer.trim()
      const at = Date.now()
      // A point first met while the AI was busy wasn't missed in this answer.
      const met = metOf()
      const reply = await checkAnswer({ sentence, words, direction: asked, answer: given, grammar })
      const r = { ...reply, missedGrammar: reply.missedGrammar?.filter((id) => met.includes(id)) }
      if (mine !== round) return keep(words, asked, r, given, at)
      const seen = judging
      judging = false
      result = r
      open = true
      first = given
      firstAt = at
      // Once the right answer was there, it would only have to be copied.
      fixing = !!r.hint && !seen
      if (japanese && !seen && !fixing) void speak(japanese.segments)
      if (fixing) void tick().then(() => field?.focus())
    } catch (e) {
      if (mine === round) error = e instanceof Error ? e.message : String(e)
    } finally {
      if (mine === round) checking = false
    }
  }

  async function tryAgain() {
    if (!changed) return
    checking = true
    error = ''
    const mine = round
    const { sentence, words, direction: asked, grammar } = current
    try {
      const r = await checkAnswer({ sentence, words, direction: asked, answer: answer.trim(), grammar, first })
      if (mine !== round) return
      second = r
      reveal()
    } catch (e) {
      if (mine === round) error = e instanceof Error ? e.message : String(e)
    } finally {
      if (mine === round) checking = false
    }
  }

  function reveal() {
    fixing = false
    if (japanese) void speak(japanese.segments)
  }

  /** The AI was too strict. */
  async function wasRight() {
    const graded = result
    if (checking || !open || graded?.id === undefined) return
    checking = true
    // Leaving meanwhile shouldn't count it as it was: that is up to the reply.
    open = false
    error = ''
    const mine = round
    const { words, direction: asked } = current
    const [given, at] = [first, firstAt]
    const right: CheckResult = { verdict: 'correct', feedback: '', missedIds: [] }
    try {
      await overrule(graded.id)
      if (mine !== round) return keep(words, asked, right, given, at)
      open = true
      result = right
      answer = first
      if (fixing) reveal()
    } catch (e) {
      if (mine !== round) return keep(words, asked, graded, given, at)
      open = true
      error = e instanceof Error ? e.message : String(e)
    } finally {
      if (mine === round) checking = false
    }
  }

  // A late answer shouldn't be read out on another page.
  onDestroy(() => {
    settle()
    round++
    hush()
  })

  function quit() {
    settle()
    hush()
    round++
    checking = judging = false
    error = ''
    phase = 'setup'
    chosen = true
  }

  /** The first round began by itself, so Back leads to where that was asked for and not to the choices here. */
  // svelte-ignore state_referenced_locally
  let chosen = $state(!autostart)
  backLayer(() => chosen && phase !== 'setup', quit)

  function next() {
    settle()
    judging = false
    if (index + 1 < questions.length) {
      index++
      clear()
    } else {
      phase = 'done'
      if (!retrying) onfinish?.()
    }
  }

  function onkeydown(e: KeyboardEvent) {
    // Enter while composing picks an IME candidate.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
    e.preventDefault()
    void check()
  }

  /** Only the answer on the page: after a second try that is another one, which doesn't count anyway. */
  const disputable = $derived(open && result?.id !== undefined && result.verdict !== 'correct' && !second)
  const changed = $derived(answer.trim() !== first)
  /** What is said about the answer on the page. */
  const last = $derived(second ?? result)
  const comesBack = $derived(settings.trackProgress ? metOf(result?.missedGrammar ?? []).map((id) => pointOf(id).name) : [])
  const available = $derived(server.online && !server.loginNeeded)
  const focus = (el: HTMLElement) => el.focus()
  const VERDICT = { correct: 'Correct', close: 'Almost', wrong: 'Not quite' }
  const SOURCES: { id: typeof s.source; label: string }[] = [
    { id: 'ai', label: 'Written by AI' },
    { id: 'premade', label: 'Premade' },
  ]
  const DIRECTIONS: { id: Direction; label: string }[] = [
    { id: 'ja-en', label: 'Japanese → English' },
    { id: 'en-ja', label: 'English → Japanese' },
  ]

  serverReady.then(() => {
    if (round !== 0) return
    ready = true
    if (autostart && available) void start()
  })
</script>

<svelte:window onpagehide={settle} />

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if ready && !available}
  <p class="muted">{server.online ? 'Log in first.' : "Can't reach the trainer's server."}</p>
{:else if phase === 'setup'}
  <div class="lines">
    {#if server.ai && !grammar}<Choice label="Sentences" bind:value={s.source} options={SOURCES} />{/if}
    {#if !both}<Choice label="Direction" bind:value={s.direction} options={DIRECTIONS} />{/if}
    <Choice label="Words from" bind:value={s.window} options={WINDOWS} />
    {#if ready && !written}<Choice label="New words per sentence" bind:value={s.newWords} options={NEW_WORDS} />{/if}
    {#if !count}<Choice label="How many" bind:value={s.count} options={[3, 5, 10].map((n) => ({ id: n, label: String(n) }))} />{/if}
    {#if written}<label class="line"><span class="name">Grammar</span><input bind:value={topic} placeholder="Any, or e.g. て-form, 〜たい" /></label>{/if}
  </div>
  {#if ready && !server.ai}<p class="muted small">AI checking unavailable</p>{/if}
  {#if empty}<p class="muted" role="status">No failed sentences to redo.</p>{/if}
  <StartBar size="{count || s.count} sentences" what={DIRECTIONS.find((d) => d.id === s.direction)?.label} disabled={!ready} onstart={() => start()}>
    <button class="btn ghost" disabled={!ready} onclick={() => start(true)}>Redo failed sentences</button>
  </StartBar>
{:else if phase === 'loading'}
  <div class="top">
    <span class="muted" role="status">{retrying ? 'Loading failed sentences…' : written ? 'Writing sentences from your words…' : 'Loading sentences…'}</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
{:else if phase === 'ask' && japanese}
  <div class="top">
    <span class="muted">{retrying ? 'Redo · ' : ''}{index + 1} / {questions.length}</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
  <div class="card">
    {#if direction === 'ja-en'}
      <p class="sentence" class:vertical={settings.vertical}><Prompt item={asItem(japanese, s.furigana || shown)} /></p>
      <label class="muted small"><input type="checkbox" bind:checked={s.furigana} /> Furigana</label>
    {:else}
      <p class="sentence en">{current.sentence.en}</p>
    {/if}
    {#if current.fresh?.length && !shown}
      {#key index}
        <details class="fresh">
          <summary>{current.fresh.length === 1 ? "1 word you haven't studied" : `${current.fresh.length} words you haven't studied`}</summary>
          <ul>{#each current.fresh as w (w.id)}<li><span class="jp">{w.text}</span>{w.reading === w.text ? '' : ` ${w.reading}`} · {w.meaning}</li>{/each}</ul>
        </details>
      {/key}
    {/if}
    {#key index}
      <textarea rows="2" bind:value={answer} {onkeydown} readonly={shown || checking} bind:this={field} use:focus
        aria-label="Your translation" placeholder={direction === 'ja-en' ? 'In English…' : 'In Japanese (rōmaji is fine)…'}></textarea>
    {/key}
    {#if fixing}
      <div class="result" data-verdict={result?.verdict} role="status">
        <strong>Almost</strong>
        <p>{result?.hint}</p>
      </div>
      <div class="actions">
        {#if disputable}<button class="btn ghost" disabled={checking} onclick={wasRight}>I was right</button>{/if}
        <button class="btn ghost" disabled={checking} onclick={() => { answer = first; reveal() }}>Show answer</button>
        <button class="btn" disabled={checking || !answer.trim() || !changed} onclick={check}>{checking ? 'Checking…' : 'Check again'}</button>
      </div>
    {:else if shown}
      <div class="result" data-verdict={last?.verdict} role="status">
        <strong>{second?.verdict === 'correct' ? 'Right now' : last ? VERDICT[last.verdict] : server.ai ? 'Were you right?' : 'AI checking unavailable'}</strong>
        {#if direction === 'ja-en'}<p>{current.sentence.en}</p>{:else}<p class="answer"><Prompt item={asItem(japanese, true)} /></p>{/if}
        {#if last?.feedback}<p>{last.feedback}</p>{/if}
        {#if second}<p class="muted">First try: {first}{#if second.verdict === 'correct' && result?.feedback}<br />{result.feedback}{/if}</p>{/if}
        {#if comesBack.length}<p class="muted">Comes back in practice: {comesBack.join(', ')}</p>{/if}
        {#if current.words.length || current.fresh?.length}
          <ul>
            {#each [...current.words, ...(current.fresh ?? [])] as w (w.id)}
              <li class:missed={result?.missedIds.includes(w.id)}><span class="jp">{w.text}</span>{w.reading === w.text ? '' : ` ${w.reading}`} · {w.meaning}</li>
            {/each}
          </ul>
        {/if}
        {#if current.previous}
          <div class="previous">
            <p><b>Previous answer ({VERDICT[current.previous.verdict]}):</b> {current.previous.answer}</p>
            {#if current.previous.feedback}<p>{current.previous.feedback}</p>{/if}
          </div>
        {/if}
      </div>
      <div class="actions">
        {#if canSpeak()}<button class="btn ghost" onclick={() => speak(japanese!.segments, { force: true })}>Listen</button>{/if}
        {#if judging}
          {#if server.ai}<button class="btn ghost" disabled={checking} onclick={askAi}>{checking ? 'Checking…' : 'Check with AI'}</button>{/if}
          <button class="btn ghost" disabled={checking} onclick={() => mark('wrong')}>I was wrong</button>
          <button class="btn" disabled={checking} onclick={() => mark('correct')}>I was right</button>
        {:else}
          {#if disputable}<button class="btn ghost" disabled={checking} onclick={wasRight}>I was right</button>{/if}
          <button class="btn" disabled={checking} onclick={next} use:focus>{index + 1 < questions.length ? 'Next' : 'Finish'}</button>
        {/if}
      </div>
    {:else}
      <div class="actions">
        <button class="btn" disabled={checking || !answer.trim()} onclick={check}>{checking ? 'Checking…' : 'Check'}</button>
      </div>
    {/if}
  </div>
{:else if phase === 'done'}
  <h2>{log.filter((l) => l.result.verdict === 'correct').length} of {log.length} correct</h2>
  {#each log.filter((l) => l.result.verdict !== 'correct') as l, i (i)}
    <div class="card review">
      <Prompt item={asItem(parseAnkiFurigana(l.sentence.ja), true)} />
      <p>{l.sentence.en}</p>
      {#if l.result.feedback}<p class="muted">{l.result.feedback}</p>{/if}
    </div>
  {/each}
  <div class="actions left">
    <button class="btn" onclick={() => start()}>More sentences</button>
    <button class="btn ghost" onclick={() => start(true)}>Redo failed sentences</button>
    <button class="btn ghost" onclick={() => (phase = 'setup')}>Back</button>
  </div>
{/if}
{#if ready && (written || (server.ai && s.alwaysAi)) && phase !== 'loading'}<Conversation after={last} />{/if}

<style>
  .small { font-size: 0.85rem; }
  .error { color: var(--bad); font-weight: 600; }
  .card { background: var(--card); border-radius: 20px; padding: 16px; margin-bottom: 14px; }
  textarea {
    font: inherit; width: 100%; padding: 8px 10px; border-radius: 12px; border: 0; background: var(--chip); color: var(--fg);
  }
  textarea { font-size: 1.1rem; margin-top: 14px; resize: vertical; }
  .top { display: flex; justify-content: space-between; margin-bottom: 8px; }
  .sentence { font-size: 1.7rem; line-height: 2; margin: 0 0 6px; }
  .sentence.vertical { max-height: 46dvh; max-width: 100%; margin-left: auto; margin-right: auto; overflow-x: auto; }
  .sentence.en { font-size: 1.3rem; line-height: 1.4; }
  .answer { font-size: 1.3rem; line-height: 2; }
  .result { margin-top: 12px; padding: 12px 16px; border-radius: 14px; background: color-mix(in srgb, var(--verdict, var(--line)) 14%, var(--card)); }
  .result strong { color: var(--verdict, var(--fg)); }
  .result p { margin: 4px 0; }
  .fresh { margin-top: 10px; color: var(--muted); font-size: 0.9rem; }
  .fresh summary { cursor: pointer; }
  .fresh ul { list-style: none; margin: 6px 0 0; padding: 0; }
  .result ul { list-style: none; margin: 8px 0 0; padding: 0; color: var(--muted); font-size: 0.9rem; }
  .result .missed { color: var(--bad); }
  .previous { margin-top: 12px; color: var(--muted); }
  [data-verdict='correct'] { --verdict: var(--ok); }
  [data-verdict='close'] { --verdict: var(--warn); }
  [data-verdict='wrong'] { --verdict: var(--bad); }
  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 14px; }
  .actions.left { justify-content: flex-start; }
  .review p { margin: 6px 0 0; }
</style>
