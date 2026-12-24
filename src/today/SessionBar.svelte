<script lang="ts">
  import { REPLANS, stepName, type Planned } from './session'

  /** Above each step of the day's session: how far along it is, and the way on. */
  let { plan, at, done, waiting, onnext, onend }: {
    plan: Planned[]; at: number
    /** The step is finished. */
    done: boolean
    /** Something is being saved, or the next step picked. */
    waiting: boolean
    onnext: () => void; onend: () => void
  } = $props()

  /** What follows some steps is only picked after them. */
  const onward = $derived(REPLANS.includes(plan[at].step) ? 'Continue' : plan[at + 1] ? `Next: ${stepName(plan[at + 1])}` : 'Finish')
  const focus = (el: HTMLElement) => el.focus({ preventScroll: true })
</script>

<div class="session" role="group" aria-label="Today's session">
  <span role="status"><strong>{at + 1} of {plan.length}</strong> <span class="muted">{stepName(plan[at])}</span></span>
  <span class="steps" aria-hidden="true">{#each plan as p, i (p.step)}<i class:on={i < at || (i === at && done)} class:now={i === at && !done}></i>{/each}</span>
  <button class="link" onclick={onend}>End session</button>
  {#if waiting}
    <span class="muted" role="status">Just a moment…</span>
  {:else if done}
    <!-- Still holding Enter from the last answer shouldn't press it. -->
    <button class="btn small" onclick={onnext} onkeydown={(e) => e.repeat && e.preventDefault()} {@attach focus}>{onward}</button>
  {:else}
    <button class="btn small ghost" onclick={onnext}>Skip</button>
  {/if}
</div>

<style>
  .session { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin-bottom: 12px; }
  .steps { display: flex; gap: 5px; margin-right: auto; }
  i { width: 22px; height: 6px; border-radius: 3px; background: var(--line); }
  .now { background: color-mix(in srgb, var(--accent) 45%, var(--line)); }
  .on { background: var(--accent); }
  button { min-height: 44px; }
</style>
