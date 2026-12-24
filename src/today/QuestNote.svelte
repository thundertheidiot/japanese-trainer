<script lang="ts">
  import type { Quest } from '../../server/types'
  let { quests }: { quests: Quest[] } = $props()
</script>

{#each quests as q (q.id)}
  <span class="quest" class:done={q.done >= q.goal}>{#if q.done >= q.goal}Quest done: +{q.xp} XP{:else}Quest: {q.text}{q.goal > 1 ? ` (${q.done}/${q.goal})` : ''}, +{q.xp} XP{/if}</span>
{/each}

<style>
  .quest { display: block; font-size: 0.9rem; }
  .done { color: var(--ok); }
</style>
