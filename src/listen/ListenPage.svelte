<script lang="ts">
  /** `autostart` skips the setup screen (used from Today). */
  let { autostart = false, onfinish }: { autostart?: boolean; onfinish?: () => void } = $props()
</script>

<p>Listen{autostart ? '…' : ''} <button class="btn small ghost" onclick={() => onfinish?.()}>Done</button></p>
