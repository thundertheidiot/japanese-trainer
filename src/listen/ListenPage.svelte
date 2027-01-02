<script lang="ts">
  import { onDestroy } from 'svelte'
  import { backLayer } from '../lib/back.svelte'
  import { skillId } from '../../server/schedule'
  import type { CheckResult, StudyWord } from '../../server/types'
  import AnswerDiff from '../components/AnswerDiff.svelte'
  import MistakeNote from '../components/MistakeNote.svelte'
  import Prompt from '../components/Prompt.svelte'
  import StartBar from '../components/StartBar.svelte'
  import Choice from '../practice/Choice.svelte'
  import { requestPermission } from '../lib/anki'
  import { history, recordAnswer } from '../lib/history.svelte'
  import { queueRound } from '../lib/outbox.svelte'
  import { isCorrect } from '../lib/quiz/answer'
  import { kanaToRomaji } from '../lib/japanese/romaji'
  import { gradeMeaning } from '../lib/quiz/meaning'
  import { makeAhead } from '../voice/voice.svelte'
  import { isKnownAnswer, loadPremade, NEW_WORDS } from '../sentences/premade'
  import { ankiUrl, checkAnswer, server, serverReady, syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { WINDOWS } from '../sources/anki/words'
  import { toQuizItem } from '../sources/vocab/items'
  import { findClips, findSpoken, hasVoice, listenId, listenSource, pickClips, type Clip } from './clips'
  import { Player, SLOW } from './player.svelte'

  /** `autostart` skips the setup screen (used from Today), and `count` is how many to play instead of the number set there. */
  let { autostart = false, count = 0, playing = $bindable(false), onfinish }: { autostart?: boolean; count?: number; playing?: boolean; onfinish?: () => void } = $props()

  interface Outcome {
    clip: Clip
    typed: string
    verdict: CheckResult['verdict']
    /** What counts for the schedule. */
    right: boolean
    feedback?: string
    /** Words of a premade sentence that weren't understood; left out when nobody knows which. */
    missedIds?: string[]
    /** Written down as heard, not translated. */
    dictated: boolean
    /** Graded without an AI, which may be too strict. */
    local?: boolean
  }

  const s = settings.listen
  const player = new Player()
  let phase = $state<'setup' | 'loading' | 'ask' | 'done'>('setup')
  let error = $state('')
  let ready = $state(false)
  let clips = $state.raw<Clip[]>([])
  let index = $state(0)
  /** Whether the current recording has arrived. */
  let loaded = $state(false)
  let missing = $state(0)
  let answer = $state('')
  let checking = $state(false)
  /** The answer is shown and you say yourself whether you had it. */
  let judging = $state(false)
  let outcome = $state.raw<Outcome | null>(null)
  let log = $state.raw<Outcome[]>([])
  /** How this round is answered; the settings may change in another tab. */
  let asked = $state({ what: s.what, answer: s.answer })
  const source = $derived(listenSource())
  /** What is listened to with the settings as they are. */
  const what = $derived(source === 'premade' ? 'sentence' : s.what)
  let startedAt = 0
  /** From Today there may be no cards yet this week; then anything studied will do, until you choose yourself. */
  // svelte-ignore state_referenced_locally
  let fallback = autostart
  /** Changes when a round starts or is left, so late replies can't land in the next one. */
  let round = 0

  /** The app shows only the round while there is one. */
  $effect(() => {
    playing = phase !== 'setup'
  })

  // What went wrong was about the settings as they were.
  $effect(() => {
    void [s.source, s.window, s.what, s.answer]
    error = ''
  })

  const clip = $derived(clips[index])
  const shown = $derived(judging || !!outcome)
  const itemOf = (c: Clip) => toQuizItem(c.entry, { showFurigana: true })!
  /** What was typed is romaji in one, English in the other. */
  const modeId = (o?: Outcome) => (o?.dictated ?? asked.answer === 'heard' ? 'dictation' : 'listen')
  /** The card's word, or the ones a premade sentence counts for. */
  const wordsOf = (c: Clip): StudyWord[] => ('spoken' in c ? c.words : c.word ? [{ id: c.word.id, text: c.word.text, reading: c.word.reading, meaning: c.word.meaning }] : [])
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

  async function start() {
    const mine = ++round
    player.clear()
    phase = 'loading'
    error = ''
    try {
      const url = await ankiUrl()
      asked = { what, answer: s.answer }
      const found = await (source === 'premade' ? spoken(url) : fromCards(url))
      if (mine !== round) return
      clips = found
      log = []
      missing = 0
      if (!(await open(0)) || mine !== round) return
      startedAt = Date.now()
    } catch (e) {
      if (mine !== round) return
      error = message(e)
      phase = 'setup'
    }
  }

  async function spoken(url: string): Promise<Clip[]> {
    const found = await findSpoken(url, s.window, count || s.count, history)
    if (server.voice) void makeAhead(found.map((c) => c.spoken))
    return found
  }

  async function fromCards(url: string): Promise<Clip[]> {
    await requestPermission(url)
    let found = await findClips(url, s.window, asked)
    if (!found.clips.length && fallback) found = await findClips(url, '-is:new', asked)
    if (!found.notes) throw new Error('No cards found for that choice. Pick a wider one.')
    if (!found.clips.length) throw new Error(`None of these cards have a recording of the ${asked.what} to ask about.`)
    return pickClips(found.clips, count || s.count, history)
  }

  /** Shows question `i` and plays it. Recordings Anki doesn't have are left out. */
  async function open(i: number): Promise<boolean> {
    const mine = round
    player.stop()
    index = i
    answer = ''
    outcome = null
    judging = loaded = false
    error = ''
    try {
      while (i < clips.length && !(await player.load(clips[i]))) {
        if (mine !== round) return false
        clips = clips.toSpliced(i, 1)
        missing++
      }
    } catch (e) {
      if (mine !== round) return false
      // The first one failing means they all will.
      if (phase === 'loading') throw e
      error = message(e)
      return false
    }
    if (mine !== round) return false
    if (!clips.length && !log.length) {
      error = missing ? 'The files of these recordings are missing. Export the deck from Anki with its media and add it again.' : 'None of these recordings can be played here.'
      phase = 'setup'
      return false
    }
    if (i >= clips.length) {
      finish()
      return false
    }
    loaded = true
    phase = 'ask'
    void player.play(clips[i])
    if (clips[i + 1]) player.load(clips[i + 1], true).catch(() => {})
    return true
  }

  function replay(rate = 1) {
    if (loaded) void player.play(clip, rate)
    else if (error) void open(index)
  }

  function record(o: Outcome) {
    if (!settings.trackProgress) return
    if ('spoken' in o.clip) {
      // Right counts for every word. Wrong only when it's known which ones it was.
      if (!o.right && !o.missedIds?.length) return
      for (const w of o.clip.words)
        recordAnswer({ id: skillId(w.id, 'listening'), prompt: w.text, reading: w.reading, meaning: w.meaning }, !(!o.right && o.missedIds?.includes(w.id)), { mode: modeId(o) })
      return
    }
    const { text, reading, meaning } = o.clip.entry
    recordAnswer({ id: listenId(o.clip), prompt: text, reading, meaning }, o.right, { mode: modeId(o), wrong: !o.right && o.typed ? [o.typed] : [] })
  }

  /** Counts the answer. Waits until you move on, because you may say you were right after all. */
  function settle() {
    if (!outcome || log.includes(outcome)) return
    log = [...log, outcome]
    record(outcome)
  }

  async function submit() {
    const typed = answer.trim()
    if (!loaded || checking || shown || !typed) return
    if (asked.answer === 'heard') return grade(typed, isCorrect(itemOf(clip), kanaToRomaji(typed)))
    if (asked.what === 'word') return grade(typed, gradeMeaning(clip.entry.meaning, typed) !== 'wrong')
    const mine = round
    const current = clip
    const { entry } = current
    if ('spoken' in current && !(server.ai && settings.sentences.alwaysAi)) {
      checking = true
      const known = isKnownAnswer(current.sentence, 'ja-en', typed, await loadPremade().catch(() => []))
      if (mine !== round) return
      checking = false
      if (known) return grade(typed, true)
    }
    if (!server.ai) return void (judging = true)
    checking = true
    try {
      const words = wordsOf(current)
      const r = await checkAnswer({
        sentence: 'spoken' in current ? current.sentence : { ja: (entry.segments ?? [{ text: entry.text, ruby: '' }]).map((x) => (x.ruby ? `${x.text}[${x.ruby}]` : x.text)).join(''), en: entry.meaning, wordIds: words.map((w) => w.id) },
        words,
        direction: 'ja-en', answer: typed, heard: true,
      })
      // "Almost" is good enough if the card's own word was understood.
      const right = r.verdict === 'correct' || (r.verdict === 'close' && !r.missedIds.length)
      const o = { clip: current, typed, verdict: r.verdict, right, feedback: r.feedback, missedIds: r.missedIds, dictated: false }
      if (mine === round) outcome = o
      else {
        record(o)
        void syncHistory()
      }
    } catch (e) {
      if (mine !== round) return
      error = `${message(e)} Compare your answer yourself.`
      judging = true
    } finally {
      if (mine === round) checking = false
    }
  }

  function grade(typed: string, right: boolean) {
    outcome = { clip, typed, verdict: right ? 'correct' : 'wrong', right, local: true, dictated: asked.answer === 'heard' }
  }

  function judge(right: boolean) {
    outcome = { clip, typed: answer.trim(), verdict: right ? 'correct' : 'wrong', right, dictated: asked.answer === 'heard' }
    next()
  }

  function overrule() {
    if (!outcome) return
    outcome = { ...outcome, verdict: 'correct', right: true }
    next()
  }

  function next() {
    settle()
    void open(index + 1)
  }

  /** Goes on without counting a recording this browser can't play. */
  function skip() {
    clips = clips.toSpliced(index, 1)
    void open(index)
  }

  function finish() {
    player.stop()
    phase = 'done'
    if (settings.trackProgress && log.length) {
      const now = Date.now()
      queueRound({ at: now, mode: modeId(), source: 'listen', items: log.length, correct: log.filter((o) => o.right).length, seconds: Math.round((now - startedAt) / 100) / 10 })
      void syncHistory()
    }
    onfinish?.()
  }

  function leave() {
    settle()
    round++
    checking = false
    player.clear()
    if (log.length) void syncHistory()
  }
  onDestroy(leave)

  function quit() {
    leave()
    fallback = false
    error = ''
    phase = 'setup'
    chosen = true
  }

  /** The first round began by itself, so Back leads to where that was asked for and not to the choices here. */
  // svelte-ignore state_referenced_locally
  let chosen = $state(!autostart)
  backLayer(() => chosen && phase !== 'setup', quit)

  function onkeydown(e: KeyboardEvent) {
    // Enter while composing picks an IME candidate.
    if (phase !== 'ask' || e.key !== 'Enter' || e.isComposing) return
    if (e.shiftKey || e.altKey) {
      e.preventDefault()
      if (!e.repeat) replay(e.altKey ? SLOW : 1)
    } else if (e.repeat) {
      // Holding Enter to send an answer shouldn't also press Next.
      e.preventDefault()
    } else if (e.target instanceof HTMLTextAreaElement) {
      e.preventDefault()
      void submit()
    }
  }

  const focus = (el: HTMLElement) => el.focus()
  const heading = (o: Outcome) => (o.typed ? { correct: 'Correct', close: 'Almost', wrong: 'Not quite' }[o.verdict] : 'The answer')

  serverReady.then(() => {
    ready = true
    if (autostart) void start()
  })
</script>

<svelte:window {onkeydown} onpagehide={settle} />

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if phase === 'setup'}
  <div class="lines">
    {#if hasVoice()}<Choice label="Recordings" bind:value={s.source} options={[{ id: 'premade', label: 'Premade sentences' }, { id: 'anki', label: 'My Anki cards' }]} />{/if}
    {#if source === 'anki'}<Choice label="Listen to" bind:value={s.what} options={[{ id: 'sentence', label: 'Sentences' }, { id: 'word', label: 'Words' }]} />{/if}
    <Choice label="Type" bind:value={s.answer} options={[{ id: 'meaning', label: 'What it means' }, { id: 'heard', label: 'What you heard' }]} />
    <Choice label={source === 'premade' ? 'Words from' : 'Cards'} bind:value={s.window} options={WINDOWS} />
    {#if source === 'premade'}<Choice label="New words per sentence" bind:value={settings.sentences.newWords} options={NEW_WORDS} />{/if}
    {#if !count}<Choice label="How many" bind:value={s.count} options={[5, 10, 20].map((n) => ({ id: n, label: String(n) }))} />{/if}
  </div>
  {#if ready && !server.ai && what === 'sentence' && s.answer === 'meaning'}
    <p class="muted small">AI checking unavailable</p>
  {/if}
  <StartBar size="{count || s.count} {source === 'premade' ? 'sentences' : 'recordings'}" what="{what === 'word' ? 'Words' : 'Sentences'}, {s.answer === 'heard' ? 'what you heard' : 'what it means'}" disabled={!ready} onstart={start} />
{:else if phase === 'loading'}
  <div class="top">
    <span class="muted" role="status">Getting the recordings…</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
{:else if phase === 'ask' && clip}
  <div class="top">
    <span class="muted">{index + 1} / {clips.length}</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
  <div class="card">
    <div class="sound">
      <button class="btn play" class:playing={player.playing} disabled={!loaded && !error} onclick={() => replay()}>
        <span aria-hidden="true">▶</span> {!loaded ? (error ? 'Try again' : 'Loading…') : player.problem === 'blocked' ? 'Play' : 'Play again'}
      </button>
      <button class="btn ghost" disabled={!loaded} onclick={() => replay(SLOW)}>Slower</button>
    </div>
    {#if player.problem}
      <p class="warn" role="alert">
        {player.problem === 'blocked' ? 'Press Play to start.' : "Your browser can't play this recording."}
        {#if player.problem === 'broken' && !shown}<button class="link" onclick={skip}>Skip it</button>{/if}
      </p>
    {:else if error && !loaded}
      <p class="warn"><button class="link" onclick={skip}>Skip it</button></p>
    {/if}
    {#key clip}
      <textarea class:jp={asked.answer === 'heard'} rows={asked.what === 'word' ? 1 : 2} bind:value={answer} readonly={shown || checking} use:focus
        aria-label={asked.answer === 'heard' ? 'What you heard' : 'What it means'} autocomplete="off" autocapitalize="off" spellcheck="false"
        placeholder={asked.answer === 'heard' ? 'What you heard, in rōmaji or kana…' : 'What it means, in English…'}></textarea>
    {/key}
    {#if shown}
      <div class="result" data-verdict={outcome?.verdict} role="status">
        <strong>{outcome ? heading(outcome) : 'Did you have it?'}</strong>
        <p class="said"><Prompt item={itemOf(clip)} /></p>
        {#if clip.entry.meaning}<p>{clip.entry.meaning}</p>{/if}
        {#if asked.what === 'sentence'}
          {#each [...wordsOf(clip), ...('spoken' in clip ? clip.fresh : [])] as w (w.id)}
            <p class="muted small" class:missed={outcome && !outcome.right && outcome.missedIds?.includes(w.id)}><span class="jp">{w.text}{w.reading === w.text ? '' : ` ${w.reading}`}</span> · {w.meaning}</p>
          {/each}
        {/if}
        {#if outcome?.feedback}<p>{outcome.feedback}</p>{/if}
        {#if asked.answer === 'heard' && outcome?.typed && !outcome.right}
          <div class="diff"><AnswerDiff item={itemOf(clip)} typed={kanaToRomaji(outcome.typed)} /></div>
        {/if}
        {#if outcome?.typed && !outcome.right && (outcome.dictated || asked.what === 'word')}<MistakeNote item={itemOf(clip)} typed={outcome.typed} english={!outcome.dictated} />{/if}
      </div>
    {/if}
    <div class="actions">
      {#if judging && !outcome}
        <button class="btn ghost" onclick={() => judge(false)}>Missed it</button>
        <button class="btn" onclick={() => judge(true)} use:focus>I had it</button>
      {:else if outcome}
        {#if outcome.local && !outcome.right && outcome.typed && !log.includes(outcome)}<button class="btn ghost" onclick={overrule}>I was right</button>{/if}
        <button class="btn" onclick={next} use:focus>{index + 1 < clips.length ? 'Next' : 'Finish'}</button>
      {:else}
        <button class="btn ghost" disabled={checking || !loaded} onclick={() => grade('', false)}>I don't know</button>
        <button class="btn" disabled={checking || !loaded || !answer.trim()} onclick={submit}>{checking ? 'Checking…' : 'Check'}</button>
      {/if}
    </div>
  </div>
  <p class="muted small keys">Shift+Enter plays it again, Alt+Enter slower.</p>
{:else if phase === 'done'}
  <h2>{log.filter((o) => o.right).length} of {log.length} right</h2>
  {#if missing}<p class="muted">{missing === 1 ? '1 recording' : `${missing} recordings`} left out: no file.</p>{/if}
  {#each log.filter((o) => o.verdict !== 'correct') as o (o.clip.entry.id)}
    <div class="card review">
      <div>
        <Prompt item={itemOf(o.clip)} />
        <p>{o.clip.entry.meaning}</p>
        {#if o.typed}<p class="muted">You wrote: <span class:jp={asked.answer === 'heard'}>{o.typed}</span></p>{/if}
        {#if o.feedback}<p class="muted">{o.feedback}</p>{/if}
      </div>
      <button class="btn small ghost" aria-label="Play {o.clip.entry.text}" onclick={() => player.play(o.clip)}>▶</button>
    </div>
  {/each}
  <div class="actions left">
    <button class="btn" onclick={start}>Again</button>
    <button class="btn ghost" onclick={quit}>Back</button>
  </div>
{/if}

<style>
  .small:not(.btn) { font-size: 0.85rem; }
  .error { color: var(--bad); font-weight: 600; }
  .card { background: var(--card); border-radius: 20px; padding: 16px; margin-bottom: 14px; }
  textarea {
    font-size: inherit; line-height: inherit; width: 100%; padding: 8px 10px; border-radius: 12px; border: 0; background: var(--chip); color: var(--fg);
  }
  textarea:not(.jp) { font-family: inherit; }
  textarea { font-size: 1.1rem; margin-top: 16px; resize: vertical; }
  .top { display: flex; justify-content: space-between; margin-bottom: 8px; }
  .sound { display: flex; flex-wrap: wrap; gap: 10px; }
  .play { flex: 1 1 8em; min-height: 76px; font-size: 1.2rem; }
  .play.playing { outline: 3px solid color-mix(in srgb, var(--accent) 35%, transparent); outline-offset: 2px; }
  .warn { margin: 12px 0 0; }
  .result { margin-top: 14px; padding: 12px 16px; border-radius: 14px; background: color-mix(in srgb, var(--verdict, var(--line)) 14%, var(--card)); }
  .result strong { color: var(--verdict, var(--fg)); }
  .result p { margin: 4px 0; }
  .result .said { font-size: 1.5rem; line-height: 2; }
  .result .missed { color: var(--bad); font-weight: 600; }
  .diff { margin-top: 10px; }
  [data-verdict='correct'] { --verdict: var(--ok); }
  [data-verdict='close'] { --verdict: var(--warn); }
  [data-verdict='wrong'] { --verdict: var(--bad); }
  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 14px; }
  .actions.left { justify-content: flex-start; }
  .review { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .review p { margin: 6px 0 0; }
  .review .btn { flex: none; min-height: 40px; }
  /* Phones have no Shift+Enter. */
  @media (pointer: coarse) { .keys { display: none; } }
</style>
