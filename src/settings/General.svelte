<script lang="ts">
  import { server } from '../lib/server.svelte'
  import { settings, type FontChoice, type ThemeChoice } from '../lib/settings.svelte'
  import { canSpeak, speech } from '../lib/speech.svelte'

  const THEMES: { id: ThemeChoice; name: string }[] = [
    { id: 'system', name: 'Same as device' },
    { id: 'light', name: 'Light' },
    { id: 'dark', name: 'Dark' },
  ]
  /** The families are those of app.css. */
  const FONTS: { id: FontChoice; name: string; family: string }[] = [
    { id: 'standard', name: 'Standard', family: 'Noto Sans JP' },
    { id: 'textbook', name: 'Textbook', family: 'Klee One' },
    { id: 'print', name: 'Book print', family: 'Noto Serif JP' },
    { id: 'rounded', name: 'Rounded', family: 'Zen Maru Gothic' },
  ]
  /** Kana that look most different from one font to the next, or most like each other. */
  const SAMPLE = [...'レソンシツ'].map((kana) => ({ kana, script: 'katakana' })).concat([...'さきふり'].map((kana) => ({ kana, script: 'hiragana' })))
</script>

<h2 tabindex="-1">Appearance</h2>
<div class="theme" role="radiogroup" aria-labelledby="theme-name">
  <span class="muted" id="theme-name">Theme</span>
  <div class="chips">
    {#each THEMES as t (t.id)}<label class="chip"><input type="radio" name="theme" value={t.id} bind:group={settings.theme} />{t.name}</label>{/each}
  </div>
</div>
<div role="radiogroup" aria-labelledby="font-name">
  <p class="muted" id="font-name">Japanese font</p>
  {#each FONTS as f (f.id)}
    <label class="font">
      <span class="name">{f.name}</span>
      <span class="sample" lang="ja" aria-hidden="true" style:font-family="'{f.family}', sans-serif">
        {#each SAMPLE as s (s.kana)}<span data-script={s.script}>{s.kana}</span>{/each}
      </span>
      <input type="radio" name="font" value={f.id} bind:group={settings.font} />
    </label>
  {/each}
</div>
<label class="check"><span>Vertical text<small>Stories, cards and sentences</small></span><input type="checkbox" bind:checked={settings.vertical} /></label>

<h2>Practice</h2>
{#if canSpeak()}
  <label class="check"><span>Read words aloud<small>{server.voice || speech.hasJapaneseVoice ? 'After answering' : 'No Japanese voice found'}</small></span><input type="checkbox" bind:checked={settings.speak} /></label>
{/if}
<label class="check"><span>Track progress</span><input type="checkbox" bind:checked={settings.trackProgress} /></label>
<label class="check"><span>Show script label<small>Hiragana, katakana or kanji</small></span><input type="checkbox" bind:checked={settings.showScriptLabel} /></label>

<style>
  .theme { display: grid; grid-template-columns: 9em minmax(0, 1fr); gap: 14px; align-items: center; min-height: 54px; padding: 8px 0; border-bottom: 1px solid var(--line); }
  .chip { min-height: 44px; }
  #font-name { margin: 16px 0 0; }
  .font { display: grid; grid-template-columns: 9em minmax(0, 1fr) auto; gap: 14px; align-items: center; min-height: 54px; padding: 8px 0; border-bottom: 1px solid var(--line); cursor: pointer; }
  .font input { width: 19px; height: 19px; margin: 0; }
  .font:has(:checked) .name { color: var(--accent); font-weight: 700; }
  /* In columns, so that the same kana are right above each other. */
  .sample { display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); max-width: 14em; font-size: clamp(1.45rem, 2.2vw, 1.8rem); line-height: 1.55; text-align: center; }
  .sample span { color: var(--script-color); }
  @container (width < 510px) {
    .theme { display: block; padding-bottom: 12px; }
    .theme .chips { margin-top: 6px; }
    .font { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 8px; }
    .sample { grid-area: 2 / 1; font-size: clamp(1.18rem, 6.6cqi, 1.55rem); }
    .font input { grid-area: 1 / 2 / 3 / 3; }
  }
  /* Large text on a small screen: katakana above hiragana. */
  @container (width < 14rem) { .sample { grid-template-columns: repeat(5, minmax(0, 1fr)); } }
  @media (max-width: 360px) { .chip { padding-inline: 10px; } }
</style>
