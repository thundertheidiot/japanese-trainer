<script lang="ts" generics="T extends string | number">
  /** A setting with one answer, on a line of its own (`.line` in app.css). All of the line opens the menu. */
  let { label, value = $bindable(), options, disabled = false, title }: {
    label: string; value: T; options: { id: T; label: string }[]; disabled?: boolean; title?: string
  } = $props()
</script>

<label class="line" {title}>
  <span class="name">{label}</span>
  <select bind:value {disabled}>{#each options as o (o.id)}<option value={o.id}>{o.label}</option>{/each}</select>
</label>
