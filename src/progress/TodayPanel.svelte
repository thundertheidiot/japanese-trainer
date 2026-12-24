<script lang="ts">
  import type { Quest } from '../../server/types'
  import { progress } from './progress.svelte'

  /** Level, the day's goal, the streak and the quests, on top of Today. */
  let { ongo, onmore }: { ongo: (to: Quest['go']) => void; onmore: () => void } = $props()

  const p = $derived(progress.now)
  const thirsty = $derived(p?.garden.filter((g) => g.thirsty.length).length ?? 0)
  const toGoal = $derived(p ? Math.max(0, p.today.goal - p.today.xp) : 0)
</script>

{#if p}
  <section aria-label="Your progress">
    <button class="level" onclick={onmore} aria-label="Level {p.level}, {p.rank.en}. {p.size - p.into} XP to the next. Show garden and badges.">
      <span class="number">{p.level}</span>
      <span class="who"><span class="jp" lang="ja">{p.rank.ja}</span> <span class="muted">{p.rank.en}</span></span>
      <span class="bar"><span style:width="{(p.into / p.size) * 100}%"></span></span>
      <span class="muted small">{p.size - p.into} XP to level {p.level + 1}</span>
    </button>
    <div class="facts">
      <div>
        <span class="bar goal" class:full={!toGoal}><span style:width="{Math.min(100, (p.today.xp / p.today.goal) * 100)}%"></span></span>
        <span class="small">{toGoal ? `${p.today.xp} of ${p.today.goal} XP today` : `Goal reached: ${p.today.xp} XP today`}</span>
      </div>
      <p class="small">
        <strong>{p.streak.days}</strong> {p.streak.days === 1 ? 'day' : 'days'} in a row{#if p.streak.days && !p.streak.safe}<span class="warn">, not safe yet today</span>{/if}{#if p.streak.charms}{' '}
          <span class="muted">· <span class="jp" lang="ja">お守り</span> {p.streak.charms} (saves a missed day)</span>{/if}
      </p>
    </div>
    <ul>
      {#each p.quests as q (q.id)}
        <li class:done={q.done >= q.goal}>
          <span class="what">{q.text}</span>
          <span class="muted small">{q.done >= q.goal ? `✓ +${q.xp} XP` : q.goal > 1 ? `${q.done} / ${q.goal}` : `+${q.xp} XP`}</span>
          {#if q.done < q.goal}<button class="link" aria-label="Go: {q.text}" onclick={() => ongo(q.go)}>Go</button>{/if}
        </li>
      {/each}
    </ul>
    <button class="link more" onclick={onmore}>Garden and badges{#if thirsty}{' '}· {thirsty} thirsty{/if}</button>
  </section>
{/if}

<style>
  section { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px 28px; }
  .level { font: inherit; color: inherit; background: none; border: 0; padding: 0; text-align: left; cursor: pointer; display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; align-items: center; }
  .number {
    grid-row: 1 / 4; display: grid; place-items: center; width: 56px; height: 56px; border-radius: 50%;
    background: var(--accent); color: var(--accent-fg); font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums;
  }
  .who { font-weight: 600; }
  .who .muted { font-weight: 400; }
  .bar { display: block; height: 8px; border-radius: 4px; background: var(--chip); overflow: hidden; }
  .bar > span { display: block; height: 100%; border-radius: 4px; background: var(--accent); transition: width 0.6s; }
  .goal > span { background: var(--warn); }
  .goal.full > span { background: var(--ok); }
  .facts { display: grid; align-content: center; gap: 6px; }
  .facts p { margin: 0; }
  .small { font-size: 0.85rem; }
  .muted { color: var(--muted); }
  .warn { color: var(--bad); }
  ul { grid-column: 1 / -1; list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line); }
  li { display: flex; align-items: baseline; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--line); }
  li .what { flex: 1; }
  li.done .what { color: var(--muted); }
  li.done .small { color: var(--ok); }
  .more { grid-column: 1 / -1; justify-self: start; padding: 4px 0; }
  @media (max-width: 560px) { section { grid-template-columns: minmax(0, 1fr); } }
  @media (prefers-reduced-motion: reduce) { .bar > span { transition: none; } }
</style>
