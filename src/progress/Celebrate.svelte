<script lang="ts">
  import { fly } from 'svelte/transition'
  import { backLayer } from '../lib/back.svelte'
  import { progress } from './progress.svelte'

  /** Pops up what was just earned. Stays out of the way of whatever is being answered. */
  const g = $derived(progress.gain)
  const up = $derived(progress.levelUp)
  const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const PIECES = Array.from({ length: 28 }, (_, i) => ({ x: (i * 37) % 100, wait: (i % 7) * 0.12, turn: (i * 53) % 360, color: ['--accent', '--warn', '--kanji', '--katakana', '--hiragana'][i % 5] }))

  let dialog = $state<HTMLDialogElement>()
  backLayer(() => !!up && !!dialog, () => dialog?.close())
  $effect(() => {
    if (dialog && !dialog.open) dialog.showModal()
  })
</script>

<div class="toast" role="status">
  {#if g}
    <div class="card" transition:fly={{ y: calm ? 0 : 24, duration: 250 }}>
      {#if g.xp}<strong class="xp">+{g.xp} XP</strong>{/if}
      {#each g.quests as q (q)}<p>Quest done: {q}</p>{/each}
      {#if g.goal}<p>Daily goal reached</p>{/if}
      {#each g.badges as b (b.id)}<p>New badge: {b.name}</p>{/each}
    </div>
  {/if}
</div>

{#if up && progress.now}
  <dialog bind:this={dialog} onclose={() => (progress.levelUp = null)} onkeydown={(e) => e.stopPropagation()} aria-labelledby="level-up">
    {#if !calm}<div class="confetti" aria-hidden="true">{#each PIECES as p, i (i)}<i style="left:{p.x}%; animation-delay:{p.wait}s; --turn:{p.turn}deg; background:var({p.color})"></i>{/each}</div>{/if}
    <p class="muted">{up.first ? 'You start at' : 'Level up'}</p>
    <h2 id="level-up">Level {up.level}</h2>
    <p class="rank"><span class="jp" lang="ja">{progress.now.rank.ja}</span> {progress.now.rank.en}</p>
    <button class="btn" onclick={() => dialog?.close()}>Close</button>
  </dialog>
{/if}

<style>
  .toast { position: fixed; bottom: max(24px, env(safe-area-inset-bottom)); left: 0; right: 0; z-index: 5; display: flex; justify-content: center; pointer-events: none; }
  .card { background: var(--card); border: 1px solid var(--accent); border-radius: 14px; padding: 10px 20px; text-align: center; box-shadow: 0 6px 24px rgb(0 0 0 / 0.2); max-width: calc(100vw - 32px); }
  .card p { margin: 2px 0 0; font-size: 0.9rem; }
  .xp { font-size: 1.3rem; color: var(--accent); font-variant-numeric: tabular-nums; }
  dialog { width: min(380px, calc(100vw - 32px)); background: var(--card); color: var(--fg); border: 1px solid var(--line); border-radius: 18px; padding: 32px 24px; text-align: center; overflow: hidden; }
  dialog::backdrop { background: rgb(0 0 0 / 0.5); }
  h2 { font-size: 2.6rem; margin: 4px 0; color: var(--accent); }
  p { margin: 0; }
  .rank { font-size: 1.2rem; margin-bottom: 22px; }
  .confetti { position: absolute; inset: 0; pointer-events: none; }
  .confetti i { position: absolute; top: -12px; width: 7px; height: 11px; border-radius: 2px; opacity: 0; animation: fall 2.2s ease-in forwards; }
  @keyframes fall { 0% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(380px) rotate(var(--turn)); } }
</style>
