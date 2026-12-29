<script lang="ts">
  import { logout, server } from '../lib/server.svelte'
  import { settings } from '../lib/settings.svelte'
  import { canSpeak, speech } from '../lib/speech.svelte'
  import { cardsDialog } from '../cards/cards.svelte'
  import ModelPicker from './ModelPicker.svelte'

  /** What applies everywhere, behind one button. */
  let { onvoices, open = $bindable(false) }: {
    onvoices: () => void
    /** Only to be read, by pages with keys of their own. */
    open?: boolean
  } = $props()
  let menu: HTMLElement
</script>

<button class="open" popovertarget="settings-menu">Settings</button>
<div id="settings-menu" popover bind:this={menu} ontoggle={(e) => (open = e.newState === 'open')}>
  <label>Theme
    <select bind:value={settings.theme}>
      <option value="system">Same as device</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </select>
  </label>
  <div>
    <label>Japanese font
      <select bind:value={settings.font}>
        <option value="standard">Standard</option>
        <option value="textbook">Textbook</option>
        <option value="print">Book print</option>
        <option value="rounded">Rounded</option>
      </select>
    </label>
    <!-- Kana that look most different from one font to the next, or most like each other. -->
    <p class="sample jp" lang="ja">レ ソ ン シ ツ さ き ふ り</p>
  </div>
  <label class="check">
    <input type="checkbox" bind:checked={settings.vertical} />
    <span>Vertical text<small>Stories, cards and sentences</small></span>
  </label>
  {#if canSpeak()}
    <label class="check"><input type="checkbox" bind:checked={settings.speak} /><span>Read words aloud<small>{server.voice || speech.hasJapaneseVoice ? 'After answering' : 'No Japanese voice found'}</small></span></label>
  {/if}
  <label class="check"><input type="checkbox" bind:checked={settings.trackProgress} /><span>Track progress</span></label>
  <label class="check"><input type="checkbox" bind:checked={settings.showScriptLabel} /><span>Show script label<small>Hiragana, katakana or kanji</small></span></label>
  {#if server.ai}
    <label class="check"><input type="checkbox" bind:checked={settings.sentences.alwaysAi} /><span>Always do AI checking<small>Premade sentences too</small></span></label>
  {/if}
  {#if open && server.ai}<ModelPicker />{/if}
  {#if server.online && !server.loginNeeded}<button class="btn small ghost" onclick={() => { menu.hidePopover(); cardsDialog.open = true }}>Cards</button>{/if}
  {#if server.voice}<button class="btn small ghost" onclick={() => { menu.hidePopover(); onvoices() }}>Voices</button>{/if}
  {#if server.user}<div class="account muted">
    <span>{server.user}</span>
    <button class="link" onclick={() => logout()}>Log out</button>
    <button class="link" onclick={() => logout({ everywhere: true })}>Log out everywhere</button>
  </div>{/if}
</div>

<style>
  .open { font: inherit; color: var(--muted); background: none; border: 0; padding: 0; min-height: 44px; margin-left: auto; cursor: pointer; }
  .open:hover { color: var(--fg); }
  #settings-menu {
    inset: 60px max(14px, calc((100vw - 1120px) / 2)) auto auto; width: min(320px, calc(100vw - 28px)); margin: 0; padding: 18px;
    background: var(--card); color: var(--fg); border: 0; border-radius: 18px; box-shadow: 0 8px 32px rgb(0 0 0 / 0.24);
    max-height: calc(100dvh - 76px); overflow-y: auto;
  }
  /* Right below the button, wherever a page has it. */
  @supports (position-area: bottom span-left) {
    #settings-menu { position-area: bottom span-left; inset: auto; margin-top: 4px; max-height: calc(100% - 18px); }
  }
  #settings-menu:popover-open { display: grid; gap: 16px; }
  label { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .check { justify-content: flex-start; align-items: flex-start; cursor: pointer; }
  .check input { flex: none; width: 18px; height: 18px; margin: 3px 0 0; }
  .sample { margin-top: 10px; font-size: 1.5rem; }
  small { display: block; color: var(--muted); font-size: 0.85rem; }
  p { margin: 0; }
  .account { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; }
  .account span { flex: 1 0 100%; overflow-wrap: anywhere; }
</style>
