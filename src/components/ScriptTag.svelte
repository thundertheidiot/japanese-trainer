<script lang="ts">
  import type { ItemScript } from '../lib/quiz/types'
  let { script }: { script: ItemScript } = $props()
</script>

<span class="tag" data-script={script}>{script}</span>

<style>
  .tag {
    display: inline-block;
    font-size: 0.65rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    padding: 1px 7px;
    border-radius: 99px;
    color: var(--accent-fg);
    background: var(--script-color);
  }
</style>
