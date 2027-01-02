<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { VoiceTone } from '../../server/types'
  import { DEFAULT_VOICES, TONES, voiceOf } from '../../server/voice-cast'
  import Fold from '../practice/Fold.svelte'
  import { hush, speak } from '../lib/speech.svelte'
  import { NAMES, STYLES } from '../voice/names'
  import { changeVoice, credits, discardVoice, loadVoice, saveVoice, voice } from '../voice/voice.svelte'
  import { beforeLeaving, track } from './page.svelte'

  /** Which voice reads what, and how. */
  let { active }: {
    /** Whether it's the section on screen. */
    active: boolean
  } = $props()

  const SAMPLE = [{ text: 'こんにちは。' }, { text: '今日', ruby: 'きょう' }, { text: 'はいい' }, { text: '天気', ruby: 'てんき' }, { text: 'ですね。' }]
  const TONE_LABELS: { key: keyof VoiceTone; label: string; low: string; high: string }[] = [
    { key: 'speed', label: 'Speed', low: 'slow', high: 'fast' },
    { key: 'pitch', label: 'Pitch', low: 'deep', high: 'high' },
    { key: 'intonation', label: 'Intonation', low: 'flat', high: 'lively' },
    { key: 'pause', label: 'Pauses', low: 'short', high: 'long' },
  ]

  /** Row being tried out. */
  let trying = $state('')
  onMount(() => {
    void loadVoice(true)
    const forget = beforeLeaving({ flush: save, discard: discardVoice })
    return () => {
      forget()
      done()
    }
  })
  $effect(() => {
    if (!active) untrack(done)
  })

  const save = () => track('voices', saveVoice())

  function done() {
    run++
    if (trying) hush()
    trying = ''
    save()
  }

  const s = $derived(voice.info?.settings)
  type Row = { id: string; label: string; style: number; set: (style: number) => void }
  const cast = $derived<Row[]>(s ? voice.info!.cast.map((name) => ({ id: `cast-${name}`, label: name, style: voiceOf(name, s), set: (v) => changeVoice({ cast: { [name]: v } }) })) : [])
  const normal = $derived(!!s && TONE_LABELS.every(({ key }) => s[key] === TONES[key].normal))
  const both = (ja: string, en: string | undefined) => (en ? `${ja} (${en})` : ja)

  /** Puts a voice in the pool or takes it out; the last one stays. */
  function choose(style: number, chosen: boolean) {
    changeVoice({ pool: chosen ? [...s!.pool, style] : s!.pool.filter((v) => v !== style) })
    hush()
    trying = ''
    if (chosen) void preview({ id: 'pool', style })
  }

  let run = 0

  async function preview(row: { id: string; style: number }) {
    const mine = ++run
    if (trying === row.id) {
      trying = ''
      return hush()
    }
    trying = row.id
    await speak(SAMPLE, { force: true, style: row.style })
    if (mine === run) trying = ''
  }

  function pick(row: Row, style: number) {
    row.set(style)
    trying = ''
    void preview({ ...row, style })
  }
</script>

{#snippet who(row: Row)}
  <div class="row">
    <label for="voice-{row.id}" lang={row.id.startsWith('cast-') ? 'ja' : undefined}>{row.label}</label>
    <select id="voice-{row.id}" value={row.style} onchange={(e) => pick(row, Number(e.currentTarget.value))}>
      {#each voice.info!.voices as v (v.name)}
        <optgroup label={both(v.name, NAMES[v.name])}>
          {#each v.styles as x (x.id)}<option value={x.id}>{v.name} · {both(x.name, STYLES[x.name])}</option>{/each}
        </optgroup>
      {/each}
    </select>
    <button class="btn small ghost" onclick={() => preview(row)} aria-label="{trying === row.id ? 'Stop' : 'Hear'} the voice for {row.label}">{trying === row.id ? 'Stop' : 'Hear'}</button>
  </div>
{/snippet}

<h2 tabindex="-1">Voices</h2>
{#if voice.error}<p class="bad" role="alert">{voice.error} Using the browser's voice. <button class="link" onclick={() => loadVoice(true)}>Try again</button></p>{/if}
{#if voice.unsaved}<p class="bad" role="alert">{voice.unsaved}</p>{/if}
{#if voice.info && s}
  <label class="check"><span>Random voice<small>Drills and sentences</small></span><input type="checkbox" checked={s.random} onchange={(e) => changeVoice({ random: e.currentTarget.checked })} /></label>
  {#if s.random}
    <Fold label="Pick from" summary="{s.pool.length} {s.pool.length === 1 ? 'voice' : 'voices'}">
      {#each voice.info.voices as v (v.name)}
        <div class="character" role="group" aria-label={both(v.name, NAMES[v.name])}>
          <span>{both(v.name, NAMES[v.name])}</span>
          <div class="chips">
            {#each v.styles as x (x.id)}
              {@const on = s.pool.includes(x.id)}
              {@const last = on && s.pool.length === 1}
              <label class="chip" class:on class:disabled={last}><input type="checkbox" checked={on} disabled={last} onchange={(e) => choose(x.id, e.currentTarget.checked)} />{both(x.name, STYLES[x.name])}</label>
            {/each}
          </div>
        </div>
      {/each}
    </Fold>
  {:else}
    {@render who({ id: 'main', label: 'Drills and sentences', style: s.main, set: (v) => changeVoice({ main: v }) })}
  {/if}
  {@render who({ id: 'narrator', label: 'Story narrator', style: s.narrator, set: (v) => changeVoice({ narrator: v }) })}

  <h3>How they speak</h3>
  {#each TONE_LABELS as t (t.key)}
    <div class="tone">
      <label for="tone-{t.key}">{t.label}</label>
      <span class="muted" aria-hidden="true">{t.low}</span>
      <input id="tone-{t.key}" type="range" min={TONES[t.key].min} max={TONES[t.key].max} step={t.key === 'pitch' ? 0.01 : 0.05} value={s[t.key]}
        oninput={(e) => changeVoice({ [t.key]: Number(e.currentTarget.value) })} onchange={() => preview({ id: 'tone', style: s.random ? s.pool[0] : s.main })} />
      <span class="muted" aria-hidden="true">{t.high}</span>
    </div>
  {/each}
  <button class="link" disabled={normal} onclick={() => changeVoice({ speed: 1, pitch: 0, intonation: 1, pause: 1 })}>Back to normal</button>

  {#if cast.length}
    <h3>Story characters</h3>
    {#each cast as row (row.id)}{@render who(row)}{/each}
  {/if}
  {#if s.random || s.main !== DEFAULT_VOICES.main || s.narrator !== DEFAULT_VOICES.narrator || Object.keys(s.cast).length}
    <button class="link" onclick={() => changeVoice({ main: DEFAULT_VOICES.main, random: false, narrator: DEFAULT_VOICES.narrator, cast: null })}>Original voices</button>
  {/if}
  <p class="muted credits">{credits().join(', ')}</p>
{:else if !voice.error}
  <p class="muted" role="status">Asking VOICEVOX…</p>
{/if}

<style>
  .row { display: grid; grid-template-columns: 11em minmax(0, 1fr) auto; gap: 4px 10px; align-items: center; padding: 6px 0; }
  .row select { width: 100%; min-width: 0; }
  .row .btn { min-width: 76px; }
  .character { display: grid; grid-template-columns: 11em minmax(0, 1fr); gap: 4px 10px; align-items: center; padding: 6px 0; }
  .chip { min-height: 44px; }
  .tone { display: grid; grid-template-columns: 11em 3.5em minmax(0, 1fr) 3.5em; gap: 10px; align-items: center; min-height: 44px; }
  .tone input { width: 100%; min-width: 0; min-height: 44px; margin: 0; }
  .tone span { font-size: 0.92rem; text-align: right; }
  .tone span:last-child { text-align: left; }
  .credits { font-size: 0.85rem; }
  @container (width < 580px) {
    .row { grid-template-columns: minmax(0, 1fr) auto; padding: 8px 0; }
    .row label { grid-column: 1 / -1; color: var(--muted); font-size: 0.92rem; }
    .character { grid-template-columns: minmax(0, 1fr); padding: 8px 0; }
    .tone { grid-template-columns: 6em minmax(0, 1fr); }
    .tone span { display: none; }
  }
</style>
