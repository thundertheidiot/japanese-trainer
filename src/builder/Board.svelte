<script module lang="ts">
  import type { Placed } from './check'

  /** Something lying in the answer. `uid` tells two に apart. */
  export type Tile = Placed & { uid: number }
</script>

<script lang="ts">
  import { PARTICLES } from './jobs'
  import type { Piece } from './make'

  /**
   * The answer, the words to build it from, and the particles. Drag a tile, or tap it to put it where the cursor
   * is. Every particle can be used as often as you like, so what is left over never gives the answer away.
   */
  let { pieces, tiles = $bindable(), caret = $bindable(), marks, locked, furigana, onedit }: {
    /** The words, in the order they are laid out. */
    pieces: Piece[]
    tiles: Tile[]
    /** Where the next tile goes: before this one. */
    caret: number
    /** What was wrong with a word, by its id. */
    marks: Record<string, 'wrong' | 'maybe' | 'right'>
    locked: boolean
    furigana: boolean
    /** Called with the word a change was made at, if any. */
    onedit: (word: string | null) => void
  } = $props()

  const KEYS = '1234567890-'
  /** Less is a tap by an unsteady finger. */
  const DRAG_FROM = 6
  /** How far beside the answer still counts as in it. */
  const REACH = 28

  let uid = 0
  let line: HTMLElement
  interface Drag { what: Placed; from: number | null; x: number; y: number; startX: number; startY: number; moving: boolean; at: number | null }
  let drag = $state.raw<Drag | null>(null)
  /** A drag ends with a click on what was dragged. */
  let dragged = false

  const byId = $derived(new Map(pieces.map((p) => [p.id, p])))
  const placed = $derived(new Set(tiles.flatMap((t) => ('word' in t ? [t.word] : []))))
  const isParticle = (t: Placed | undefined): t is { particle: string } => !!t && 'particle' in t

  /** The word a particle at this place belongs to. */
  const wordBefore = (i: number): string | null => {
    const t = tiles.slice(0, i).findLast((x) => 'word' in x)
    return t && 'word' in t ? t.word : null
  }

  function insert(what: Placed, at: number) {
    const tile = { ...what, uid: ++uid } as Tile
    // One particle after another is hardly ever meant: a new one takes its place.
    const old = isParticle(what) ? (isParticle(tiles[at]) ? at : isParticle(tiles[at - 1]) ? at - 1 : -1) : -1
    tiles = old >= 0 ? tiles.with(old, tile) : tiles.toSpliced(at, 0, tile)
    caret = (old >= 0 ? old : at) + 1
    onedit(wordBefore(caret))
  }

  function remove(i: number) {
    const word = wordBefore(i + 1)
    tiles = tiles.toSpliced(i, 1)
    caret = i
    onedit(word)
  }

  function move(from: number, to: number) {
    const tile = tiles[from]
    const at = to > from ? to - 1 : to
    if (at === from) return
    const word = wordBefore(from + 1)
    tiles = tiles.toSpliced(from, 1)
    onedit(word)
    if (isParticle(tile)) return insert({ particle: tile.particle }, at)
    tiles = tiles.toSpliced(at, 0, tile)
    caret = at + 1
  }

  /** In front of which tile a point lies, going by lines as text does. Null when it isn't over the answer. */
  function placeAt(x: number, y: number): number | null {
    const box = line.getBoundingClientRect()
    if (x < box.left - REACH || x > box.right + REACH || y < box.top - REACH || y > box.bottom + REACH) return null
    const boxes = [...line.querySelectorAll('[data-tile]')].map((el) => el.getBoundingClientRect())
    const i = boxes.findIndex((b) => y < b.top || (y <= b.bottom && x < b.left + b.width / 2))
    return i < 0 ? boxes.length : i
  }

  function down(e: PointerEvent, what: Placed, from: number | null) {
    if (locked || e.button !== 0 || drag) return
    dragged = false
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    drag = { what, from, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moving: false, at: null }
  }

  function dragTo(e: PointerEvent) {
    if (!drag) return
    const { clientX: x, clientY: y } = e
    const moving = drag.moving || Math.hypot(x - drag.startX, y - drag.startY) >= DRAG_FROM
    drag = { ...drag, x, y, moving, at: moving ? placeAt(x, y) : null }
  }

  function drop() {
    const d = drag
    drag = null
    if (!d?.moving) return
    dragged = true
    if (d.from === null) {
      if (d.at !== null) insert(d.what, d.at)
    } else if (d.at === null) remove(d.from)
    else move(d.from, d.at)
  }

  /** What a tap or the keyboard does. */
  function tap(act: () => void) {
    if (dragged) dragged = false
    else if (!locked) act()
  }

  function tapPlaced(i: number) {
    if (isParticle(tiles[i])) remove(i)
    // Behind the word, so that the next particle goes to it.
    else caret = i + 1
  }

  /** Between two tiles, or at the end. */
  function tapLine(e: MouseEvent) {
    if (e.target === line && !locked && !dragged) caret = placeAt(e.clientX, e.clientY) ?? tiles.length
    dragged = false
  }

  function onkeydown(e: KeyboardEvent) {
    if (locked || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input, select, textarea')) return
    const particle = PARTICLES[KEYS.indexOf(e.key)]
    if (particle) insert({ particle }, caret)
    else if (e.key === 'Backspace' && caret) remove(caret - 1)
    else if (e.key === 'ArrowLeft') caret = Math.max(0, caret - 1)
    else if (e.key === 'ArrowRight') caret = Math.min(tiles.length, caret + 1)
    else return
    e.preventDefault()
  }

  const cursor = $derived(locked ? null : drag?.moving ? drag.at : caret)
</script>

<svelte:window {onkeydown} />

{#snippet face(what: Placed)}
  {#if 'word' in what}
    {@const p = byId.get(what.word)!}
    <span class="text">{#each p.segments as s, i (i)}{#if s.ruby && (furigana || p.isNew)}<ruby>{s.text}<rt>{s.ruby}</rt></ruby>{:else}{s.text}{/if}{/each}</span>
    {#if p.isNew}<span class="gloss">{p.gloss}</span>{/if}
  {:else}
    <span class="text">{what.particle}</span>
  {/if}
{/snippet}

{#snippet cursorHere()}<span class="cursor" aria-hidden="true"></span>{/snippet}

<!-- The keyboard has the arrow keys for this. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<div class="line" class:over={drag?.moving && drag.at !== null} class:locked bind:this={line} role="group" aria-label="Your sentence" onclick={tapLine}>
  {#each tiles as t, i (t.uid)}
    {#if cursor === i}{@render cursorHere()}{/if}
    <button
      data-tile class="tile" class:particle={isParticle(t)} class:lifted={drag?.moving && drag.from === i} data-mark={'word' in t ? marks[t.word] : undefined} disabled={locked}
      aria-label={'word' in t ? `${byId.get(t.word)!.text}, in the sentence` : `Take out ${t.particle}`}
      onpointerdown={(e) => down(e, 'word' in t ? { word: t.word } : { particle: t.particle }, i)} onpointermove={dragTo} onpointerup={drop} onpointercancel={() => (drag = null)}
      onclick={() => tap(() => tapPlaced(i))}
    >{@render face(t)}</button>
  {/each}
  {#if cursor === tiles.length}{@render cursorHere()}{/if}
  {#if !tiles.length && !drag?.moving}<span class="empty">Drag or tap the pieces to build it here</span>{/if}
</div>

{#if !locked}
  <div class="tray" role="group" aria-label="Words">
    {#each pieces as p (p.id)}
      <button
        class="tile" class:gone={placed.has(p.id)} class:lifted={drag?.moving && drag.from === null && 'word' in drag.what && drag.what.word === p.id} disabled={placed.has(p.id)} aria-label={p.text}
        onpointerdown={(e) => down(e, { word: p.id }, null)} onpointermove={dragTo} onpointerup={drop} onpointercancel={() => (drag = null)}
        onclick={() => tap(() => insert({ word: p.id }, caret))}
      >{@render face({ word: p.id })}</button>
    {/each}
  </div>
  <div class="tray particles" role="group" aria-label="Particles">
    {#each PARTICLES as particle, i (particle)}
      <button
        class="tile particle" aria-label={particle} title={`Key ${KEYS[i]}`}
        onpointerdown={(e) => down(e, { particle }, null)} onpointermove={dragTo} onpointerup={drop} onpointercancel={() => (drag = null)}
        onclick={() => tap(() => insert({ particle }, caret))}
      >{@render face({ particle })}</button>
    {/each}
  </div>
{/if}

{#if drag?.moving}
  <div class="tile ghost" class:particle={isParticle(drag.what)} style:left="{drag.x}px" style:top="{drag.y}px" aria-hidden="true">{@render face(drag.what)}</div>
{/if}

<style>
  .line {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px 5px; min-height: 92px; padding: 14px; border-radius: 20px;
    background: var(--soil); cursor: text;
  }
  .line.over { box-shadow: inset 0 0 0 2px var(--accent); }
  .line.locked { cursor: default; }
  .empty { color: var(--fg); opacity: 0.75; pointer-events: none; }
  /* As wide as nothing, so that nothing moves while it does. */
  .cursor { align-self: center; width: 2px; height: 38px; margin-inline: -3.5px; border-radius: 1px; background: var(--accent); pointer-events: none; }
  .tray { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .tile {
    display: inline-flex; flex-direction: column; align-items: center; justify-content: center; min-width: 44px; min-height: 52px; padding: 4px 12px;
    border: 0; border-radius: 14px; background: var(--card); color: var(--fg); font: inherit; cursor: grab;
    /* Dragging on a phone would scroll the page. */
    touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  }
  .tile:disabled { cursor: default; }
  .text { font-family: var(--font-jp); font-size: 1.35rem; line-height: 1.6; white-space: nowrap; }
  .gloss { font-size: 0.75rem; line-height: 1.2; color: var(--muted); }
  rt { font-size: max(0.45em, 11px); font-weight: 400; color: var(--muted); }
  .particle { background: var(--accent); color: var(--accent-fg); padding-inline: 10px; }
  .gone { visibility: hidden; }
  .lifted { opacity: 0.3; }
  [data-mark='wrong'] { box-shadow: 0 0 0 2px var(--bad); }
  [data-mark='maybe'] { box-shadow: 0 0 0 2px var(--warn); }
  .ghost { position: fixed; z-index: 10; transform: translate(-50%, -60%); pointer-events: none; box-shadow: 0 6px 18px rgb(0 0 0 / 0.3); }
</style>
