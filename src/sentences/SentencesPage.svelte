<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { CheckResult, Direction, PracticeSentence, StudyWord } from '../../server/types'
  import { skillId } from '../../server/schedule'
  import Prompt from '../components/Prompt.svelte'
  import Conversation from './Conversation.svelte'
  import { recordAnswer } from '../lib/history.svelte'
  import { shuffle } from '../lib/quiz/shuffle'
  import type { QuizItem } from '../lib/quiz/types'
  import { ankiUrl, checkAnswer, generateSentences, server, serverReady, syncHistory } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, hush, prepare, speak } from '../lib/speech.svelte'
  import { parseAnkiFurigana } from '../sources/anki/notes'
  import { findWords, WINDOWS } from '../sources/anki/words'

  /** `autostart` skips the setup screen (used from Today); `grammar` presets the grammar point, and `count` goes before the number set there. With `both`, every other one is translated into Japanese. */
  let { grammar = '', autostart = false, count = 0, both = false, onfinish }: { grammar?: string; autostart?: boolean; count?: number; both?: boolean; onfinish?: () => void } = $props()

  /** Enough for variety without swamping the prompt. */
  const MAX_WORDS = 40

  const s = settings.sentences
  // svelte-ignore state_referenced_locally
  let topic = $state(grammar)
  let phase = $state<'setup' | 'loading' | 'ask' | 'done'>('setup')
  let error = $state('')
  let words: StudyWord[] = []
  let sentences = $state<PracticeSentence[]>([])
  let index = $state(0)
  let answer = $state('')
  let checking = $state(false)
  let result = $state<CheckResult | null>(null)
  let log = $state<{ sentence: PracticeSentence; result: CheckResult }[]>([])
  let ready = $state(false)
  /** Changes when a round starts or is left, so a late reply can't land in the next one. */
  let round = 0

  const current = $derived(sentences[index])
  const direction = $derived<Direction>(both ? (index % 2 ? 'en-ja' : 'ja-en') : s.direction)
  const japanese = $derived(current ? parseAnkiFurigana(current.ja) : null)
  const used = $derived(words.filter((w) => current?.wordIds.includes(w.id)))

  const asItem = (p: ReturnType<typeof parseAnkiFurigana>, furigana: boolean): QuizItem =>
    ({ id: p.text, prompt: p.text, segments: furigana ? p.segments : undefined, answers: [], script: 'kanji' })

  async function start() {
    round++
    checking = false
    phase = 'loading'
    error = ''
    try {
      const url = await ankiUrl()
      let entries = await findWords(url, s.window)
      // From Today there may be no cards yet this week; anything studied will do.
      if (!entries.length && autostart) entries = await findWords(url, '-is:new')
      if (!entries.length) throw new Error('No words found for that choice. Pick a wider one.')
      words = shuffle(entries).slice(0, MAX_WORDS).map(({ id, text, reading, meaning }) => ({ id, text, reading, meaning }))
      sentences = await generateSentences({ words, count: count || s.count, direction: s.direction, grammar: topic.trim() || undefined })
      index = 0
      log = []
      answer = ''
      result = null
      phase = 'ask'
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      phase = 'setup'
    }
  }

  async function check() {
    if (checking || result || !answer.trim()) return
    checking = true
    error = ''
    const mine = round
    const sentence = $state.snapshot(current)
    const words = used
    // What was asked, even if the choice changes in another tab meanwhile.
    const asked = direction
    // Made while the answer is checked.
    if (japanese && settings.speak) prepare(japanese.segments)
    try {
      const r = await checkAnswer({ sentence, words, direction: asked, answer: answer.trim(), grammar: topic.trim() || undefined })
      if (settings.trackProgress) {
        for (const w of words)
          recordAnswer({ id: skillId(w.id, asked === 'ja-en' ? 'meaning' : 'production'), prompt: w.text, reading: w.reading, meaning: w.meaning }, !r.missedIds.includes(w.id), { mode: 'sentences' })
        void syncHistory()
      }
      if (mine !== round) return
      result = r
      log.push({ sentence, result: r })
      if (japanese) void speak(japanese.segments)
    } catch (e) {
      if (mine === round) error = e instanceof Error ? e.message : String(e)
    } finally {
      if (mine === round) checking = false
    }
  }

  // A late answer shouldn't be read out on another page.
  onDestroy(() => {
    round++
    hush()
  })

  function quit() {
    hush()
    round++
    checking = false
    phase = 'setup'
  }

  function next() {
    if (index + 1 < sentences.length) {
      index++
      answer = ''
      result = null
    } else {
      phase = 'done'
      onfinish?.()
    }
  }

  function onkeydown(e: KeyboardEvent) {
    // Enter while composing picks an IME candidate.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
    e.preventDefault()
    void check()
  }

  const focus = (el: HTMLElement) => el.focus()
  const VERDICT = { correct: 'Correct', close: 'Almost', wrong: 'Not quite' }
  const DIRECTIONS: { id: Direction; label: string }[] = [
    { id: 'ja-en', label: 'Japanese → English' },
    { id: 'en-ja', label: 'English → Japanese' },
  ]

  serverReady.then(() => {
    ready = true
    if (autostart && server.ai) void start()
  })
</script>

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if ready && !server.ai}
  <p class="muted">
    {server.online ? 'The server has no AI model set up.' : 'This needs the trainer\'s server, which isn\'t running here.'}
    See “Server” in docs/guide.md.
  </p>
{:else if phase === 'setup'}
  <p class="muted">New sentences made from your own Anki words. Translate them and get corrected; words you miss come back in later drills.</p>
  <div class="options">
    <label><span class="label">Words from</span>
      <select bind:value={s.window}>{#each WINDOWS as w (w.id)}<option value={w.id}>{w.label}</option>{/each}</select>
    </label>
    {#if !both}<label><span class="label">Direction</span>
      <select bind:value={s.direction}>{#each DIRECTIONS as d (d.id)}<option value={d.id}>{d.label}</option>{/each}</select>
    </label>{/if}
    {#if !count}<label><span class="label">Sentences</span>
      <select bind:value={s.count}>{#each [3, 5, 10] as n (n)}<option value={n}>{n}</option>{/each}</select>
    </label>{/if}
    <label class="wide"><span class="label">Grammar point (optional)</span>
      <input bind:value={topic} placeholder="e.g. て-form, 〜たい" />
    </label>
  </div>
  <button class="btn" disabled={!ready} onclick={start}>Start</button>
{:else if phase === 'loading'}
  <p class="muted" role="status">Writing sentences from your words…</p>
{:else if phase === 'ask' && japanese}
  <div class="top">
    <span class="muted">{index + 1} / {sentences.length}</span>
    <button class="link" onclick={quit}>Quit</button>
  </div>
  <div class="card">
    {#if direction === 'ja-en'}
      <p class="sentence" class:vertical={settings.vertical}><Prompt item={asItem(japanese, s.furigana || !!result)} /></p>
      <label class="muted small"><input type="checkbox" bind:checked={s.furigana} /> Furigana</label>
    {:else}
      <p class="sentence en">{current.en}</p>
    {/if}
    {#key index}
      <textarea rows="2" bind:value={answer} {onkeydown} readonly={!!result} use:focus
        aria-label="Your translation" placeholder={direction === 'ja-en' ? 'In English…' : 'In Japanese (rōmaji is fine)…'}></textarea>
    {/key}
    {#if result}
      <div class="result" data-verdict={result.verdict} role="status">
        <strong>{VERDICT[result.verdict]}</strong>
        {#if direction === 'ja-en'}<p>{current.en}</p>{:else}<p class="answer"><Prompt item={asItem(japanese, true)} /></p>{/if}
        {#if result.feedback}<p>{result.feedback}</p>{/if}
        <ul>
          {#each used as w (w.id)}
            <li class:missed={result.missedIds.includes(w.id)}><span class="jp">{w.text}</span> {w.reading} · {w.meaning}</li>
          {/each}
        </ul>
      </div>
      <div class="actions">
        {#if canSpeak()}<button class="btn ghost" onclick={() => speak(japanese!.segments, { force: true })}>Listen</button>{/if}
        <button class="btn" onclick={next} use:focus>{index + 1 < sentences.length ? 'Next' : 'Finish'}</button>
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
    <button class="btn" onclick={start}>More sentences</button>
    <button class="btn ghost" onclick={() => (phase = 'setup')}>Change options</button>
  </div>
{/if}
{#if ready && server.ai && phase !== 'loading'}<Conversation after={result} />{/if}

<style>
  .small { font-size: 0.85rem; }
  .error { color: var(--bad); font-weight: 600; }
  .card { background: var(--card); border-radius: 20px; padding: 16px; margin-bottom: 14px; }
  .wide { flex: 1 1 14em; }
  select, input:not([type='checkbox']), textarea {
    font: inherit; width: 100%; padding: 8px 10px; border-radius: 12px; border: 0; background: var(--chip); color: var(--fg);
  }
  textarea { font-size: 1.1rem; margin-top: 14px; resize: vertical; }
  .top { display: flex; justify-content: space-between; margin-bottom: 8px; }
  .sentence { font-size: 1.7rem; line-height: 2; margin: 0 0 6px; }
  .sentence.vertical { max-height: 46dvh; max-width: 100%; margin-left: auto; margin-right: auto; overflow-x: auto; }
  .sentence.en { font-size: 1.3rem; line-height: 1.4; }
  .answer { font-size: 1.3rem; line-height: 2; }
  .result { margin-top: 12px; padding: 12px 16px; border-radius: 14px; background: color-mix(in srgb, var(--verdict) 14%, var(--card)); }
  .result strong { color: var(--verdict); }
  .result p { margin: 4px 0; }
  .result ul { list-style: none; margin: 8px 0 0; padding: 0; color: var(--muted); font-size: 0.9rem; }
  .result .missed { color: var(--bad); }
  [data-verdict='correct'] { --verdict: var(--ok); }
  [data-verdict='close'] { --verdict: var(--warn); }
  [data-verdict='wrong'] { --verdict: var(--bad); }
  .actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
  .actions.left { justify-content: flex-start; }
  .review p { margin: 6px 0 0; }
</style>
