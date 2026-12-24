<script lang="ts">
  import type { Quest } from '../../server/types'
  import Field, { type Planted } from '../garden/Field.svelte'
  import QuestNote from './QuestNote.svelte'

  /** A step of the day with the words it's about. The whole bed is its button, unless that's only `minor`. */
  let { title, text, action, onclick, items = [], done = false, disabled = false, minor = false, quests = [] }: {
    title: string; text: string; action: string; onclick: () => void
    items?: Planted[]; done?: boolean; disabled?: boolean; minor?: boolean; quests?: Quest[]
  } = $props()
</script>

<li class="bed" class:disabled class:minor>
  <div class="head">
    <h2>{title}</h2>
    <p>{text}{#if done}{' '}<span class="ok">Done</span>{/if}<QuestNote {quests} /></p>
    <button {disabled} {onclick} aria-label="{action}: {title}">{action}</button>
  </div>
  <div class="bleed" aria-hidden="true">
    {#if items.length}<Field {items} row />{/if}
  </div>
</li>

<style>
  .bed { position: relative; padding-top: 14px; }
  .head { display: grid; grid-template-columns: auto 1fr auto; align-items: baseline; column-gap: 14px; }
  h2 { font-size: 1.35rem; margin: 0; }
  p { margin: 0; color: var(--muted); }
  .ok { color: var(--ok); font-weight: 700; }
  button { font: inherit; font-weight: 700; color: var(--accent); background: none; border: 0; padding: 8px 0; cursor: pointer; }
  /* Stretched over the bed, plants and all. */
  button::after { content: ''; position: absolute; inset: 0; }
  button:hover { text-decoration: underline; text-underline-offset: 5px; }
  .minor button { font-size: 0.9rem; font-weight: 500; color: var(--muted); }
  .minor button::after { content: none; }
  .disabled button { color: var(--muted); cursor: not-allowed; text-decoration: none; }
  .bleed { min-height: 42px; background: linear-gradient(to top, var(--soil) 42px, transparent 42px); overflow: hidden; }
  @media (max-width: 640px) {
    .head { grid-template-columns: 1fr auto; }
    p { grid-row: 2; grid-column: 1 / -1; font-size: 0.95rem; }
  }
</style>
