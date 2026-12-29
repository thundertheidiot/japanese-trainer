<script lang="ts">
  import { onDestroy } from 'svelte'
  import { skillId, SKILLS, type Skill } from '../../server/schedule'
  import type { StudyEvent } from '../../server/types'
  import Prompt from '../components/Prompt.svelte'
  import type { VocabEntry } from '../data/vocab/types'
  import Plant from '../garden/Plant.svelte'
  import { stageById } from '../garden/plants'
  import { canLookUp, lookUp } from '../jisho/jisho.svelte'
  import { history, statusOf } from '../lib/history.svelte'
  import { isLength, nameSlip } from '../lib/quiz/slip'
  import { backLayer } from '../lib/back.svelte'
  import { ankiUrl } from '../lib/server.svelte'
  import { canSpeak, hush, speak, speakItem } from '../lib/speech.svelte'
  import { Player } from '../listen/player.svelte'
  import { wrongAnswers } from '../mixups/answers.svelte'
  import Duel from '../mixups/Duel.svelte'
  import { playable } from '../mixups/duel'
  import { own } from '../mixups/own.svelte'
  import { tally } from '../mixups/pairs'
  import SentenceText from '../mixups/SentenceText.svelte'
  import { isKana, loadStudied, WordIndex, type Word } from '../mixups/words'
  import { progress } from '../progress/progress.svelte'
  import { toQuizItem } from '../sources/vocab/items'
  import { loadSentences, loadVocab } from '../sources/vocab/load'
  import { stuckWords } from '../today/today'
  import { answersNear, examplesFor, kanjiIn, kanjiOf, mixedUpWith, wrongFor } from './about'

  /** Everything about one word: how well you know it, what you take it for, its kanji, and sentences with it. */
  let { id, onclose, onlength, onmove }: { id: string; onclose: () => void; onlength: () => void; onmove: () => void } = $props()

  const DAY = 24 * 60 * 60 * 1000
  const NAMES: Record<Skill, string> = { reading: 'Reading', meaning: 'Meaning', listening: 'By ear', production: 'From English' }
  /** Common kanji are in dozens of words. */
  const SHOWN = 12

  /** Words opened from this page, to go back through. */
  let trail = $state<string[]>([])
  const at = $derived(trail.at(-1) ?? id)

  let loading = $state(true)
  let error = $state('')
  let answers = $state.raw<StudyEvent[]>([])
  let studied = $state.raw<Word[]>([])
  let stuck = $state.raw(new Set<string>())
  let sentences = $state.raw<VocabEntry[] | null>(null)
  let duel = $state.raw<Word | null>(null)

  const plant = $derived(progress.now?.garden.find((g) => g.id === at))
  const index = $derived(new WordIndex(studied, answers, [...own.pairs.flatMap((p) => [p.a, p.b]), ...(plant ? [{ id: plant.id, prompt: plant.prompt, reading: plant.reading ?? undefined, meaning: plant.meaning ?? undefined }] : [])]))
  /** Dictionary words, for one practiced so long ago that only its progress was kept. */
  let dictionary = $state.raw<VocabEntry[]>([])
  const word = $derived(index.get(at) ?? fromDictionary(at))
  const stage = $derived(plant?.stage ?? stageById(at))
  const skills = $derived(word && isKana(word) ? (['reading'] as Skill[]) : SKILLS)
  const mixed = $derived(word ? mixedUpWith(word, tally(answersNear(word, answers, (i) => index.get(i)), index).values()) : [])
  const wrong = $derived(word ? wrongFor(word, answers, (i) => index.get(i)) : [])
  const kanji = $derived(word ? kanjiOf(word, studied) : [])
  const known = $derived(new Set(studied.flatMap((w) => kanjiIn(w.prompt))))
  const examples = $derived(word && !isKana(word) && sentences ? examplesFor(word, sentences, known) : [])

  async function load() {
    loading = true
    error = ''
    const url = await ankiUrl()
    const cards = loadStudied(url).then((s) => void (studied = s.words), (e) => void (error = `Your cards are missing here. ${e instanceof Error ? e.message : e}`))
    const mistakes = wrongAnswers().then((r) => {
      answers = r.answers
      error ||= r.error
    })
    // Extras: the page is of use without them.
    void stuckWords(url).then((w) => (stuck = new Set(w.map((e) => e.id))), () => {})
    void loadSentences().then((s) => (sentences = s), () => (sentences = []))
    await Promise.all([cards, mistakes, loadVocab().then((d) => void (dictionary = d), () => {})])
    loading = false
  }
  void load()

  function fromDictionary(id: string): Word | undefined {
    const entry = dictionary.find((e) => e.id === id)
    return (entry && toQuizItem(entry, { showFurigana: true })) ?? undefined
  }

  const player = new Player()
  onDestroy(() => {
    player.clear()
    hush()
  })

  /** The card's own recording, else a voice. */
  async function play(file: string | undefined, instead: () => void) {
    const noteId = Number(/^anki:(\d+)$/.exec(word?.id ?? '')?.[1])
    const mine = at
    player.stop()
    hush()
    const recorded = !!file && !!noteId && (await player.load({ noteId, file }).catch(() => false))
    if (mine !== at) return
    if (!recorded) return instead()
    await player.play({ noteId, file: file! })
    if (player.problem) instead()
  }

  function go(to: string | null) {
    onmove()
    player.stop()
    hush()
    if (to) trail = [...trail, to]
    else if (trail.length) trail = trail.slice(0, -1)
    else return onclose()
    window.scrollTo({ top: 0 })
  }

  backLayer(() => 1 + trail.length + Number(!!duel), () => (duel ? (duel = null) : go(null)))

  function status(skill: Skill): string {
    const s = history[skillId(at, skill)]
    if (!s) return 'Not started'
    const now = Date.now()
    if (statusOf(skillId(at, skill), now) === 'due') return 'Due now'
    const days = Math.ceil((s.due - now) / DAY)
    return `${statusOf(skillId(at, skill), now) === 'known' ? 'Known' : 'Learning'}, again in ${days} ${days === 1 ? 'day' : 'days'}`
  }
  function score(skill: Skill): string {
    const s = history[skillId(at, skill)]
    return s ? `${s.seen - s.misses} of ${s.seen} right` : ''
  }

  const times = (n: number) => (n === 1 ? 'once' : `${n} times`)
  const heading = (el: HTMLElement) => el.focus()
</script>

{#snippet other(w: Word)}
  <button class="word" onclick={() => go(w.id)}><span class="jp" lang="ja">{w.prompt}</span> <span class="muted">{w.reading ?? ''}</span> <span>{isKana(w) ? w.answers[0] : w.meaning}</span></button>
{/snippet}

{#if duel && word}
  <div class="narrow"><Duel a={word} b={duel} back="Back to the word" onanswer={(e) => (answers = [...answers, { uid: '', ...e }])} onclose={() => (duel = null)} /></div>
{:else}
  <button class="link back" onclick={() => go(null)}>← Back</button>
  {#if error}<p class="error-box" role="alert">{error} <button class="link" onclick={load}>Retry</button></p>{/if}
  {#if word}
    {#key at}
      <div class="head">
        <div class="plant"><Plant {stage} name={word.prompt} thirsty={!!plant?.thirsty.length} /></div>
        <div>
          <h1 tabindex="-1" {@attach heading}><Prompt item={word} /></h1>
          <p class="meaning">{isKana(word) ? word.answers.join(', ') : word.meaning}</p>
          <p class="muted">{isKana(word) ? '' : word.answers[0]}{#if stuck.has(word.id)}{' '}<span class="stuck">Keeps failing in Anki</span>{/if}</p>
          {#if word.audio?.word || canSpeak()}<button class="btn small ghost" onclick={() => play(word.audio?.word, () => speakItem(word, true))}>Listen</button>{/if}
          {#if canLookUp() && !isKana(word)}<button class="btn small ghost" onclick={() => lookUp(word.prompt)}>Jisho</button>{/if}
        </div>
      </div>
    {/key}

    <section>
      <h2>Progress</h2>
      <dl>
        {#each skills as s (s)}<div><dt>{NAMES[s]}</dt><dd>{status(s)}</dd><dd class="muted">{score(s)}</dd></div>{/each}
      </dl>
    </section>

    {#if mixed.length}
      <section>
        <h2>Mixed up with</h2>
        <ul>
          {#each mixed as m (m.other.id)}
            <li>
              {@render other(m.other)}
              <span class="muted small">{times(m.mixed)}{m.strength ? '' : ', told apart since'}</span>
              {#if playable(word, m.other)}<button class="btn small ghost" onclick={() => { onmove(); duel = m.other; window.scrollTo({ top: 0 }) }}>Tell them apart</button>{/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if wrong.length}
      <section>
        <h2>Wrong answers</h2>
        <ul>
          {#each wrong as w (`${w.skill} ${w.typed}`)}
            <li><span>“{w.typed}”</span> <span class="muted small">{NAMES[w.skill]}, {times(w.times)}{w.slips.length ? `. ${nameSlip(w.slips)}` : ''}</span></li>
          {/each}
        </ul>
        {#if wrong.some((w) => isLength(w.slips))}<button class="btn small ghost" onclick={onlength}>Practice long vowels and っ</button>{/if}
      </section>
    {/if}

    {#if kanji.length}
      <section>
        <h2>Kanji</h2>
        {#each kanji as k (k.kanji)}
          <div class="kanji">
            <p class="big jp" lang="ja">{#if k.reading}<ruby>{k.kanji}<rt>{k.reading}</rt></ruby>{:else}{k.kanji}{/if}</p>
            {#if k.others.length}
              <ul>
                {#each k.others.slice(0, SHOWN) as w (w.id)}<li>{@render other(w)}</li>{/each}
                {#if k.others.length > SHOWN}<li class="muted small">and {k.others.length - SHOWN} more</li>{/if}
              </ul>
            {:else if !loading && !error}<p class="muted">No other words with it.</p>{/if}
          </div>
        {/each}
      </section>
    {/if}

    {#if !isKana(word)}
      <section>
        <h2>Sentences</h2>
        {#if word.sentence}
          {@const s = word.sentence}
          <div class="sentence">
            <p class="ja"><SentenceText sentence={s} /></p>
            <p class="muted">{s.en}</p>
            {#if word.audio?.sentence || canSpeak()}<button class="link" aria-label="Listen to the sentence" onclick={() => play(word.audio?.sentence, () => speak(s.parts.flatMap((p) => p.segments), { force: true }))}>Listen</button>{/if}
          </div>
        {/if}
        {#each examples as s (s.id)}
          <div class="sentence">
            <p class="ja"><Prompt item={toQuizItem(s, { showFurigana: true })!} /></p>
            <p class="muted">{s.meaning}</p>
            {#if canSpeak()}<button class="link" aria-label="Listen to the sentence" onclick={() => { player.stop(); void speak(s.segments ?? s.text, { force: true }) }}>Listen</button>{/if}
          </div>
        {/each}
        {#if !sentences}<p class="muted" role="status">Looking for sentences…</p>
        {:else if !examples.length && !word.sentence && !loading}<p class="muted">None.</p>{/if}
      </section>
    {/if}
  {:else if loading}<p class="muted" role="status">Looking it up…</p>
  {:else}<p>This word can't be found any more.</p>{/if}
{/if}

<style>
  .back { min-height: 44px; }
  .head { display: flex; align-items: flex-end; gap: 20px; margin-bottom: 20px; }
  .plant { flex: none; width: 96px; padding-bottom: 14px; background: linear-gradient(to top, var(--soil) 14px, transparent 14px); }
  h1 { font-size: clamp(2.2rem, 9vw, 3.6rem); font-weight: 500; line-height: 1.7; margin: 0; outline: none; overflow-wrap: anywhere; }
  h2 { font-size: 1.35rem; margin: 0 0 8px; }
  section { margin: 0 0 28px; }
  p { margin: 0 0 6px; }
  .meaning { font-size: 1.2rem; font-weight: 700; }
  .stuck { color: var(--bad); font-weight: 700; margin-left: 10px; }
  .small:not(.btn) { font-size: 0.88rem; }
  dl { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px 24px; }
  dt { font-weight: 700; }
  dd { margin: 0; }
  ul { list-style: none; margin: 0 0 8px; padding: 0; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; min-height: 44px; }
  .word { min-height: 44px; padding: 0; font: inherit; text-align: left; color: inherit; background: none; border: 0; cursor: pointer; overflow-wrap: anywhere; }
  .word:hover .jp { text-decoration: underline; text-underline-offset: 5px; }
  .word .jp { font-size: 1.25rem; font-weight: 700; color: var(--accent); }
  .kanji { display: flex; gap: 20px; align-items: flex-start; padding: 10px 0; }
  .kanji + .kanji, .sentence + .sentence { border-top: 1px solid var(--line); }
  .kanji ul { margin: 0; min-width: 0; }
  .kanji > p.muted { align-self: center; margin: 0; }
  .big { flex: none; min-width: 72px; margin: 0; font-size: 2.6rem; line-height: 1.5; text-align: center; }
  rt { font-size: max(0.35em, 11px); font-weight: 400; color: var(--muted); }
  .sentence { padding: 10px 0; }
  .ja { font-size: 1.3rem; line-height: 1.9; }
</style>
