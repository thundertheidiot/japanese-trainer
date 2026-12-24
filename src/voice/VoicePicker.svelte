<script lang="ts">
  import { onMount } from 'svelte'
  import type { VoiceTone } from '../../server/types'
  import { DEFAULT_VOICES, TONES, voiceOf } from '../../server/voice-cast'
  import { hush, speak } from '../lib/speech.svelte'
  import { NAMES, STYLES } from './names'
  import { changeVoice, credits, loadVoice, saveVoice, voice } from './voice.svelte'

  /** Which voice reads what, and how. */
  let { onclose }: { onclose: () => void } = $props()

  const SAMPLE = [{ text: 'こんにちは。' }, { text: '今日', ruby: 'きょう' }, { text: 'はいい' }, { text: '天気', ruby: 'てんき' }, { text: 'ですね。' }]
  const TONE_LABELS: { key: keyof VoiceTone; label: string; low: string; high: string }[] = [
    { key: 'speed', label: 'Speed', low: 'slow', high: 'fast' },
    { key: 'pitch', label: 'Pitch', low: 'deep', high: 'high' },
    { key: 'intonation', label: 'Intonation', low: 'flat', high: 'lively' },
    { key: 'pause', label: 'Pauses', low: 'short', high: 'long' },
  ]

  let dialog: HTMLDialogElement
  /** Row being tried out. */
  let trying = $state('')
  onMount(() => {
    dialog.showModal()
    void loadVoice(true)
    return () => {
      hush()
      void saveVoice()
    }
  })

  const s = $derived(voice.info?.settings)
  const rows = $derived(
    s && voice.info
      ? [
          { id: 'main', label: 'Drills and sentences', style: s.main, set: (v: number) => changeVoice({ main: v }) },
          { id: 'narrator', label: 'Story: narrator', style: s.narrator, set: (v: number) => changeVoice({ narrator: v }) },
          ...voice.info.cast.map((name) => ({
            id: `cast-${name}`, label: `Story: ${name}`, style: voiceOf(name, s), set: (v: number) => changeVoice({ cast: { [name]: v } }),
          })),
        ]
      : [],
  )
  const normal = $derived(!!s && TONE_LABELS.every(({ key }) => s[key] === TONES[key].normal))
  const both = (ja: string, en: string | undefined) => (en ? `${ja} (${en})` : ja)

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

  function pick(row: (typeof rows)[number], style: number) {
    row.set(style)
    trying = ''
    void preview({ ...row, style })
  }
</script>

<!-- Keys pressed in here aren't meant for the page behind it. -->
<dialog bind:this={dialog} {onclose} onkeydown={(e) => e.stopPropagation()} aria-labelledby="voice-title" onclick={(e) => e.target === dialog && dialog.close()}>
  <div class="inner">
    <header>
      <h2 id="voice-title">Voices</h2>
      <button class="link" onclick={() => dialog.close()}>Close</button>
    </header>
    {#if voice.error}<p class="bad" role="alert">{voice.error} The browser's own voice is used meanwhile. <button class="link" onclick={() => loadVoice(true)}>Try again</button></p>{/if}
    {#if voice.unsaved}<p class="bad" role="alert">{voice.unsaved}</p>{/if}
    {#if voice.info && s}
      {#each rows as row (row.id)}
        <div class="row">
          <label for="voice-{row.id}">{row.label}</label>
          <select id="voice-{row.id}" value={row.style} onchange={(e) => pick(row, Number(e.currentTarget.value))}>
            {#each voice.info.voices as v (v.name)}
              <optgroup label={both(v.name, NAMES[v.name])}>
                {#each v.styles as x (x.id)}<option value={x.id}>{v.name} · {both(x.name, STYLES[x.name])}</option>{/each}
              </optgroup>
            {/each}
          </select>
          <button class="btn small ghost" onclick={() => preview(row)} aria-label="{trying === row.id ? 'Stop' : 'Hear'} the voice for {row.label}">{trying === row.id ? 'Stop' : 'Hear'}</button>
        </div>
      {/each}

      <h3>How they speak</h3>
      {#each TONE_LABELS as t (t.key)}
        <div class="tone">
          <label for="tone-{t.key}">{t.label}</label>
          <span class="muted" aria-hidden="true">{t.low}</span>
          <input id="tone-{t.key}" type="range" min={TONES[t.key].min} max={TONES[t.key].max} step={t.key === 'pitch' ? 0.01 : 0.05} value={s[t.key]}
            oninput={(e) => changeVoice({ [t.key]: Number(e.currentTarget.value) })} onchange={() => preview({ id: 'tone', style: s.main })} />
          <span class="muted" aria-hidden="true">{t.high}</span>
        </div>
      {/each}
      <button class="link" disabled={normal} onclick={() => changeVoice({ speed: 1, pitch: 0, intonation: 1, pause: 1 })}>Back to normal</button>
      {#if s.main !== DEFAULT_VOICES.main || s.narrator !== DEFAULT_VOICES.narrator || Object.keys(s.cast).length}
        · <button class="link" onclick={() => changeVoice({ main: DEFAULT_VOICES.main, narrator: DEFAULT_VOICES.narrator, cast: null })}>Original voices</button>
      {/if}
      <p class="muted small">The same on all your devices. A voice you haven't used yet takes a moment to start. {credits().join(', ')}</p>
    {:else if !voice.error}
      <p class="muted" role="status">Asking VOICEVOX…</p>
    {/if}
  </div>
</dialog>

<style>
  dialog { width: min(560px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; background: var(--card); color: var(--fg); border: 1px solid var(--line); border-radius: 14px; }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  .inner { padding: 18px; font-family: var(--font-ui), var(--font-jp); }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  h2 { font-size: 1.2rem; margin: 0; }
  h3 { font-size: 1rem; margin: 20px 0 8px; }
  .row { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; align-items: center; margin-bottom: 12px; }
  .row label { grid-column: 1 / -1; font-size: 0.9rem; color: var(--muted); }
  select { font: inherit; min-width: 0; width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--chip); color: var(--fg); }
  .row .btn { min-width: 72px; }
  .tone { display: grid; grid-template-columns: 6em 3em 1fr 3em; gap: 8px; align-items: center; min-height: 40px; }
  .tone input { width: 100%; min-width: 0; }
  .tone .muted:last-child { text-align: left; }
  .tone span { font-size: 0.8rem; text-align: right; }
  .muted { color: var(--muted); }
  @media (max-width: 480px) {
    .tone { grid-template-columns: 5.5em 1fr; }
    .tone span { display: none; }
  }
  .small { font-size: 0.85rem; margin: 14px 0 0; }
  .bad { color: var(--bad); }
  .link:disabled { opacity: 0.4; cursor: default; }
</style>
