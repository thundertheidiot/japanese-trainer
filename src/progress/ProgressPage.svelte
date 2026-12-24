<script lang="ts">
  import type { Plant as PlantInfo } from '../../server/types'
  import type { Skill } from '../../server/schedule'
  import Plant from './Plant.svelte'
  import { progress, refreshProgress, setGoal } from './progress.svelte'

  /** The garden, the last two weeks and the badges. */
  let { onclose, onwater }: { onclose: () => void; onwater: (plants: PlantInfo[], skill: Skill) => Promise<void> } = $props()

  const STAGES = ['seed', 'sprout', 'leafy', 'in bud', 'in bloom']
  const GOALS = [{ xp: 100, label: 'Relaxed' }, { xp: 200, label: 'Steady' }, { xp: 400, label: 'Grinding' }]
  const NEEDS: { skill: Skill; label: string }[] = [{ skill: 'meaning', label: 'Meaning' }, { skill: 'reading', label: 'Reading' }, { skill: 'listening', label: 'By ear' }]
  /** Drawing thousands of plants takes a while, and nobody looks at them all. */
  const PAGE = 120

  const p = $derived(progress.now)
  const thirsty = $derived(p?.garden.filter((g) => g.thirsty.length) ?? [])
  const sorted = $derived([...(p?.garden ?? [])].sort((a, b) => Number(!!b.thirsty.length) - Number(!!a.thirsty.length) || b.stage - a.stage))
  const most = $derived(Math.max(p?.today.goal ?? 1, ...(p?.days.map((d) => d.xp) ?? [])))
  let limit = $state(PAGE)
  let picked = $state<string | null>(null)
  const plant = $derived(p?.garden.find((g) => g.id === picked))
  let error = $state('')
  let busy = $state(false)

  void refreshProgress()

  async function attempt(work: () => Promise<void>) {
    busy = true
    error = ''
    try {
      await work()
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
    }
    busy = false
  }
  const weekday = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'narrow' })
</script>

<div class="top"><button class="link" onclick={onclose}>← Back</button></div>
{#if error}<p class="bad" role="alert">{error}</p>{/if}
{#if p}
  <h1>Level {p.level} <span class="muted"><span class="jp" lang="ja">{p.rank.ja}</span> {p.rank.en} · {p.xp.toLocaleString()} XP</span></h1>

  <section>
    <h2>Garden</h2>
    <p class="muted">Every word is a plant. It grows as you learn to read it, understand it and hear it, and gets thirsty when it's time to see it again.</p>
    {#if thirsty.length}
      <p>{thirsty.length} thirsty {thirsty.length === 1 ? 'plant' : 'plants'}. Water them by practising what is due:</p>
      <div class="water">
        {#each NEEDS as n (n.skill)}
          {@const due = thirsty.filter((g) => g.thirsty.includes(n.skill))}
          {#if due.length}<button class="btn small" disabled={busy} onclick={() => attempt(() => onwater(due, n.skill))}>{n.label} <span class="count">{due.length}</span></button>{/if}
        {/each}
      </div>
    {:else if p.garden.length}
      <p>Nothing is thirsty. Come back tomorrow, or plant something new.</p>
    {:else}
      <p>Nothing planted yet. Words you practise anywhere here grow in this garden.</p>
    {/if}
    <p class="about" role="status">
      {#if plant}<span class="jp" lang="ja">{plant.prompt}{plant.reading ? ` ${plant.reading}` : ''}</span>{plant.meaning ? ` · ${plant.meaning}` : ''} · {STAGES[plant.stage]}{plant.thirsty.length ? ` · thirsty: ${plant.thirsty.join(', ')}` : ''}{/if}
    </p>
    <div class="garden">
      {#each sorted.slice(0, limit) as g (g.id)}
        <button class:on={picked === g.id} onclick={() => (picked = picked === g.id ? null : g.id)} aria-label="{g.prompt}, {STAGES[g.stage]}{g.thirsty.length ? ', thirsty' : ''}">
          <Plant stage={g.stage} thirsty={!!g.thirsty.length} />
          <span class="jp" lang="ja">{g.prompt}</span>
        </button>
      {/each}
    </div>
    {#if sorted.length > limit}<button class="link" onclick={() => (limit += PAGE)}>Show more ({sorted.length - limit})</button>{/if}
  </section>

  <section>
    <h2>Last two weeks</h2>
    <div class="days" role="img" aria-label={p.days.map((d) => `${d.day}: ${d.xp} XP`).join(', ')}>
      {#each p.days as d (d.day)}
        <div title="{d.day}: {d.xp} XP"><span class="col" class:hit={d.xp >= p.today.goal} style:height="{Math.max(d.xp ? 4 : 1, (d.xp / most) * 84)}px"></span><span class="muted small">{weekday(d.day)}</span></div>
      {/each}
    </div>
    <div class="goals" role="group" aria-label="Daily goal">
      <span class="muted">Daily goal</span>
      {#each GOALS as g (g.xp)}
        <button class="chip" aria-pressed={p.today.goal === g.xp} disabled={busy} onclick={() => attempt(() => setGoal(g.xp))}>{g.label} <span class="small">{g.xp} XP</span></button>
      {/each}
    </div>
  </section>

  <section>
    <h2>Badges <span class="muted small">{p.badges.filter((b) => b.earned).length} of {p.badges.length}</span></h2>
    <ul>
      {#each p.badges as b (b.id)}
        <li class:earned={b.earned}>
          <strong>{b.name}</strong>
          <span class="muted small">{b.about}</span>
          {#if b.earned}<span class="small got">Earned {new Date(`${b.earned}T12:00`).toLocaleDateString()}</span>
          {:else}<span class="bar" title="{b.done} of {b.goal}"><span style:width="{(b.done / b.goal) * 100}%"></span></span>{/if}
        </li>
      {/each}
    </ul>
  </section>

  <details>
    <summary>How XP works</summary>
    <p class="muted">Each word pays once a day, more for the harder drills: 1 for speed typing, 3 for recalling a meaning, 4 for listening and grammar. The big rewards are for remembering something after a longer wait than before, up to 28 when it becomes known. An Anki card you get right is 3, a finished story 20, a quest 25, and all three quests 50 more. A day counts for the streak from 20 XP; every seventh day in a row earns an <span class="jp" lang="ja">お守り</span>, a charm that saves one missed day.</p>
  </details>
{:else}
  <p class="muted" role="status">Counting…</p>
{/if}

<style>
  .top { margin-bottom: 8px; }
  h1 { font-size: 1.6rem; margin: 0 0 14px; }
  h1 .muted { font-size: 1rem; font-weight: 400; }
  h2 { font-size: 1.1rem; margin: 0 0 6px; }
  section { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; margin-bottom: 14px; }
  .muted { color: var(--muted); }
  .small { font-size: 0.8rem; font-weight: 400; }
  .bad { color: var(--bad); }
  p { margin: 0 0 12px; }
  .about { min-height: 1.5em; margin: 12px 0 6px; }
  .water { display: flex; flex-wrap: wrap; gap: 8px; }
  .count { opacity: 0.75; font-variant-numeric: tabular-nums; }
  .garden { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; }
  .garden button {
    font: inherit; color: inherit; background: none; border: 1px solid transparent; border-radius: 10px; padding: 4px 4px 6px; cursor: pointer; min-width: 0;
    content-visibility: auto; contain-intrinsic-size: 64px 90px;
  }
  .garden button:hover, .garden button.on { background: var(--chip); border-color: var(--line); }
  .garden span { display: block; font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .days { display: grid; grid-template-columns: repeat(14, 1fr); gap: 4px; align-items: end; height: 110px; margin-bottom: 14px; }
  .days div { display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .col { width: 100%; max-width: 28px; border-radius: 4px 4px 0 0; background: var(--warn); }
  .col.hit { background: var(--ok); }
  .goals { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .chip { font: inherit; padding: 7px 12px; border-radius: 9px; border: 1px solid var(--line); background: var(--chip); color: var(--fg); cursor: pointer; }
  .chip[aria-pressed='true'] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
  li { display: grid; gap: 4px; align-content: start; border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; }
  li:not(.earned) strong { color: var(--muted); }
  li.earned { border-color: var(--warn); }
  .got { color: var(--ok); }
  .bar { height: 6px; border-radius: 3px; background: var(--chip); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--accent); }
  summary { cursor: pointer; color: var(--muted); padding: 6px 0; }
</style>
