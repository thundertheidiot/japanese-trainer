<script lang="ts">
  import type { Plant as PlantInfo } from '../../server/types'
  import type { Skill } from '../../server/schedule'
  import { tick } from 'svelte'
  import Field from '../garden/Field.svelte'
  import WordPage from '../word/WordPage.svelte'
  import { progress, refreshProgress, setGoal } from './progress.svelte'

  /** The garden, the last two weeks and the badges. */
  let { onclose, onwater, onlength, onmove }: {
    /** Another word or the list was opened, so a drill still being picked is no longer wanted. */
    onmove: () => void
    onclose: () => void; onwater: (plants: PlantInfo[], skill: Skill) => Promise<void>; onlength: () => Promise<void> } = $props()

  const STAGES = ['seed', 'sprout', 'leaves', 'bud', 'flower']
  const GOALS = [{ xp: 100, label: 'Relaxed' }, { xp: 200, label: 'Steady' }, { xp: 400, label: 'Grinding' }]
  const NEEDS: { skill: Skill; label: string }[] = [{ skill: 'meaning', label: 'Meaning' }, { skill: 'reading', label: 'Reading' }, { skill: 'listening', label: 'By ear' }, { skill: 'production', label: 'From English' }]
  /** Drawing thousands of plants takes a while, and nobody looks at them all. */
  const PAGE = 120

  const p = $derived(progress.now)
  const thirsty = $derived(p?.garden.filter((g) => g.thirsty.length) ?? [])
  const sorted = $derived([...(p?.garden ?? [])].sort((a, b) => Number(!!b.thirsty.length) - Number(!!a.thirsty.length) || b.stage - a.stage))
  const most = $derived(Math.max(p?.today.goal ?? 1, ...(p?.days.map((d) => d.xp) ?? [])))
  let limit = $state(PAGE)
  /** The word whose page is open, and how far down the list it was tapped. */
  let open = $state<string | null>(null)
  let scrolled = 0

  function show(id: string) {
    onmove()
    scrolled = window.scrollY
    open = id
    window.scrollTo({ top: 0 })
  }
  async function back() {
    onmove()
    open = null
    await tick()
    window.scrollTo({ top: scrolled })
  }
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
  const planted = $derived(sorted.slice(0, limit).map((g) => ({ id: g.id, prompt: g.prompt, stage: g.stage, thirsty: !!g.thirsty.length, title: `${g.meaning ?? ''} (${STAGES[g.stage]}${g.thirsty.length ? ', due' : ''})` })))
  let day = $state<string | null>(null)
  const dateOf = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const weekday = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'narrow' })
</script>

{#if !open}<div class="top"><button class="link" onclick={onclose}>← Back</button></div>{/if}
{#if error}<p class="bad" role="alert">{error}</p>{/if}
{#if open}
  <WordPage id={open} onclose={back} {onmove} onlength={() => attempt(onlength)} />
{:else if p}
  <h1>Level {p.level} <span class="muted"><span class="jp" lang="ja">{p.rank.ja}</span> {p.rank.en}</span></h1>
  <p class="muted">
    {p.xp.toLocaleString()} XP, {(p.size - p.into).toLocaleString()} to level {p.level + 1}. {p.streak.days} {p.streak.days === 1 ? 'day' : 'days'} in a row.
    {#if p.streak.charms}<span class="jp" lang="ja">お守り</span>: {p.streak.charms}, {p.streak.charms === 1 ? 'it saves' : 'each saves'} a missed day.{/if}
  </p>

  <section>
    <h2>All words</h2>
    <p class="muted">Seed, sprout, leaves, bud, flower: how well you can read a word, know what it means, recognize it by ear and come up with it. A drooping one is due. Tap a word to see more about it.</p>
    {#if thirsty.length}
      <div class="water">
        <span>Practice what is due:</span>
        {#each NEEDS as n (n.skill)}
          {@const due = thirsty.filter((g) => g.thirsty.includes(n.skill))}
          {#if due.length}<button class="btn small" disabled={busy} onclick={() => attempt(() => onwater(due, n.skill))}>{n.label} <span class="count">{due.length}</span></button>{/if}
        {/each}
      </div>
    {:else if !p.garden.length}
      <p>Nothing here yet. Words you practice show up by themselves.</p>
    {/if}
    <Field items={planted} onpick={show} />
    {#if sorted.length > limit}<button class="link" onclick={() => (limit += PAGE)}>Show more ({sorted.length - limit})</button>{/if}
  </section>

  <section>
    <h2>Last two weeks</h2>
    <div class="days" role="group" aria-label="XP by day">
      {#each p.days as d (d.day)}
        <button aria-pressed={day === d.day} aria-label="{dateOf(d.day)}: {d.xp} XP" onclick={() => (day = day === d.day ? null : d.day)}>
          <span class="col" class:hit={d.xp >= p.today.goal} style:height="{Math.max(d.xp ? 4 : 1, (d.xp / most) * 84)}px"></span><span class="small">{weekday(d.day)}</span>
        </button>
      {/each}
    </div>
    <p class="muted" role="status">{#each p.days.filter((d) => d.day === day) as d (d.day)}{dateOf(d.day)}: {d.xp} XP{:else}Tap a day to see its XP. Green ones reached the goal.{/each}</p>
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
    <p class="muted">Each word pays once a day, more for the harder drills: 1 for speed typing, 3 for recalling a meaning, 4 for listening, recalling the Japanese and grammar. The big rewards are for remembering something after a longer wait than before, up to 28 when it becomes known. An Anki card you get right is 3, a finished story 20, a quest 25, and all three quests 50 more. A day counts for the streak from 20 XP; every seventh day in a row earns an <span class="jp" lang="ja">お守り</span>, a charm that saves one missed day.</p>
  </details>
{:else}
  <p class="muted" role="status">Counting…</p>
{/if}

<style>
  .top { margin-bottom: 8px; }
  h1 { font-size: 1.6rem; margin: 0 0 14px; }
  h1 .muted { font-size: 1rem; font-weight: 400; }
  h2 { font-size: 1.35rem; margin: 0 0 6px; }
  section { margin: 12px 0 28px; }
  .small:not(.btn) { font-size: 0.8rem; font-weight: 400; }
  .bad { color: var(--bad); }
  p { margin: 0 0 12px; }
  .water { align-items: center; display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .count { opacity: 0.75; font-variant-numeric: tabular-nums; }
  .days { display: grid; grid-template-columns: repeat(14, 1fr); gap: 4px; align-items: end; height: 116px; margin-bottom: 8px; }
  .days button { height: 100%; min-width: 0; padding: 0; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; font: inherit; color: var(--muted); background: none; border: 0; border-radius: 8px; cursor: pointer; }
  .days button:hover, .days button[aria-pressed='true'] { background: var(--chip); color: var(--fg); }
  .col { width: 100%; max-width: 28px; border-radius: 4px 4px 0 0; background: var(--warn); }
  .col.hit { background: var(--ok); }
  .goals { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
  li { display: grid; gap: 4px; align-content: start; background: var(--chip); border-radius: 14px; padding: 12px 14px; }
  li:not(.earned) strong { color: var(--muted); }
  li.earned { background: var(--soil); }
  li.earned .muted, .got { color: var(--fg); }
  .bar { height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--accent); }
  summary { cursor: pointer; color: var(--muted); padding: 6px 0; }
</style>
