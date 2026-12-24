<script lang="ts">
  import { layout, nearestLink, type Link } from './layout'
  import type { Pair } from './pairs'
  import type { Word } from './words'

  let { pairs, onplay }: { pairs: Pair[]; onplay: (p: Pair) => void } = $props()

  /** How far from a line a tap still counts. */
  const REACH = 18
  const MAX_LABEL = 8
  const SIZE = 17
  const NOTE_SIZE = 12

  let width = $state(0)
  let hovered = $state(-1)

  const short = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join('')}…` : s)

  const words = $derived([...new Map(pairs.flatMap((p) => [p.a, p.b]).map((w) => [w.id, w])).values()])
  const nodes = $derived(
    words.map((word: Word) => {
      const label = short(word.prompt, MAX_LABEL)
      // Two words with one spelling need something to tell them apart.
      const twin = words.some((w) => w !== word && w.prompt === word.prompt)
      const note = twin ? short(word.meaning ?? '', 14) : ''
      const w = Math.max([...label].length * SIZE, [...note].length * NOTE_SIZE * 0.58) + 18
      return { word, label, note, w, h: note ? 46 : 32 }
    }),
  )
  const links = $derived(pairs.map((p): Link => [words.findIndex((w) => w.id === p.a.id), words.findIndex((w) => w.id === p.b.id)]))
  const map = $derived(layout(nodes, links, width))

  /** The pair under the pointer. The picture is drawn at its real size, so no scaling is needed. */
  function at(e: MouseEvent & { currentTarget: SVGSVGElement }): number {
    const box = e.currentTarget.getBoundingClientRect()
    const p = { x: e.clientX - box.left, y: e.clientY - box.top }
    const label = nodes.findIndex((n, i) => Math.abs(p.x - map.points[i].x) < n.w / 2 && Math.abs(p.y - map.points[i].y) < n.h / 2)
    if (label < 0) return nearestLink(p, links, map.points, REACH)
    // On a word with several lines there's no telling which one is meant.
    const own = links.flatMap((l, i) => (l.includes(label) ? [i] : []))
    return own.length === 1 ? own[0] : -1
  }
</script>

<div class="map" bind:clientWidth={width}>
  {#if width}
    <!-- The list under the map has the same pairs as buttons, for the keyboard and screen readers. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <svg
      {width} height={map.height} aria-hidden="true" class:hot={hovered >= 0}
      onpointermove={(e) => (hovered = e.pointerType === 'mouse' ? at(e) : -1)}
      onpointerleave={() => (hovered = -1)}
      onclick={(e) => { const i = at(e); if (i >= 0) onplay(pairs[i]) }}
    >
      {#each pairs as p, i (p.key)}
        {@const [s, e] = links[i].map((n) => map.points[n])}
        <line class={p.kind} class:on={i === hovered} x1={s.x} y1={s.y} x2={e.x} y2={e.y}
          style:stroke-width={(p.kind === 'real' ? Math.min(2 + p.strength, 8) : 2) + (i === hovered ? 2 : 0)} />
      {/each}
      {#each nodes as n, i (n.word.id)}
        <g transform="translate({map.points[i].x} {map.points[i].y})" class:on={links[hovered]?.includes(i)}>
          <rect x={-n.w / 2} y={-n.h / 2} width={n.w} height={n.h} rx="9" />
          <text class="jp" y={n.note ? -7 : 0} font-size={SIZE}>{n.label}</text>
          {#if n.note}<text class="note" y="13" font-size={NOTE_SIZE}>{n.note}</text>{/if}
        </g>
      {/each}
    </svg>
  {/if}
</div>

<style>
  .map { min-width: 0; }
  svg { display: block; touch-action: manipulation; }
  svg.hot { cursor: pointer; }
  line { stroke-linecap: round; }
  line.real { stroke: var(--bad); }
  line.own { stroke: var(--accent); }
  line.likely { stroke: var(--muted); stroke-dasharray: 5 6; stroke-linecap: butt; }
  line.on { stroke: var(--accent); }
  rect { fill: var(--chip); stroke: var(--line); }
  .on rect { stroke: var(--accent); }
  text { fill: var(--fg); text-anchor: middle; dominant-baseline: central; }
  .note { fill: var(--muted); }
</style>
