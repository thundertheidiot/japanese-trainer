<script lang="ts">
  import { skillId, type Skill } from '../../server/schedule'
  import StartBar from '../components/StartBar.svelte'
  import type { VocabEntry } from '../data/vocab/types'
  import Field from '../garden/Field.svelte'
  import { stageById } from '../garden/plants'
  import { statusOf, type ItemStatus } from '../lib/history.svelte'
  import { shuffle } from '../lib/quiz/shuffle'
  import { pickSmart } from './vocab/filter'

  /** The words that pass the filters, growing in a field: the ones up next first. Pick some to practice only those. */
  let { matching, smart, count, skill, what, onstart }: {
    matching: VocabEntry[]
    /** Due words first, then new ones; otherwise at random. */
    smart: boolean
    /** Words per round; 0 = all. */
    count: number
    skill: Skill
    /** The exercise. */
    what: string
    onstart: (entries: VocabEntry[]) => void
  } = $props()

  /** Drawing thousands of plants takes a while, and nobody looks at them all. */
  const PAGE = 60
  /** More than fit in a row on the widest screen. */
  const ROW = 24
  let choosing = $state(false)
  let more = $state(0)
  let status = $state<ItemStatus | null>(null)
  let tapped = $state.raw(new Set<string>())

  const counts = $derived.by(() => {
    const now = Date.now()
    const c: Record<ItemStatus, number> = { due: 0, new: 0, learning: 0, known: 0 }
    for (const e of matching) c[statusOf(skillId(e.id, skill), now)]++
    return c
  })
  /** A filter nothing passes any more stops filtering. */
  const only = $derived(status && counts[status] ? status : null)
  const candidates = $derived(only ? matching.filter((e) => statusOf(skillId(e.id, skill)) === only) : matching)
  const ordered = $derived(smart ? pickSmart(candidates, candidates.length, Date.now(), skill) : shuffle(candidates))
  /** Tapped words stay chosen while you look elsewhere, as long as the filters above let them through. */
  const picked = $derived(tapped.size ? matching.filter((e) => tapped.has(e.id)) : [])
  const size = $derived(count ? Math.min(count, ordered.length) : ordered.length)
  const round = $derived(picked.length ? picked : ordered.slice(0, size))
  const limit = $derived(Math.min(PAGE, size) + more)
  const plant = (e: VocabEntry) => ({ id: e.id, prompt: e.text, title: `${e.reading}: ${e.meaning}`, stage: stageById(e.id), thirsty: statusOf(skillId(e.id, skill)) === 'due' })
  const field = $derived(ordered.slice(0, limit).map((e, i) => ({ ...plant(e), faint: !picked.length && i >= size })))

  function tap(id: string) {
    const next = new Set(tapped)
    if (!next.delete(id)) next.add(id)
    tapped = next
  }
</script>

{#if matching.length}
  <div class="head">
    <h2 role="status">{picked.length ? `${picked.length} picked` : 'Up next'}</h2>
    <div class="chips" role="group" aria-label="Only words that are">
      {#each Object.entries(counts) as [s, n] (s)}
        {#if n}<button class="chip" aria-pressed={only === s} onclick={() => (status = only === s ? null : (s as ItemStatus))}>{n.toLocaleString()} {s}</button>{/if}
      {/each}
    </div>
    <span class="acts">
      {#if picked.length}<button class="link" onclick={() => (tapped = new Set())}>Clear</button>{/if}
      <button class="link" aria-expanded={choosing} onclick={() => (choosing = !choosing)}>{choosing ? 'Done' : 'Choose words'}</button>
    </span>
  </div>
  {#if choosing}
    <Field items={field} picked={tapped} onpick={tap} />
    {#if ordered.length > limit}<p><button class="link" onclick={() => (more += PAGE)}>Show more words</button></p>{/if}
  {:else}
    <div aria-hidden="true"><Field items={round.slice(0, ROW).map(plant)} row /></div>
  {/if}
{/if}
<StartBar size={round.length ? `${round.length.toLocaleString()} ${round.length === 1 ? 'word' : 'words'}` : ''} {what} disabled={!round.length} onstart={() => onstart(round)} />

<style>
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-bottom: 8px; }
  h2 { margin: 0; font-size: 1.05rem; }
  .acts { margin-left: auto; display: flex; gap: 16px; }
  .acts .link { min-height: 40px; }
  p { margin: 8px 0; }
</style>
