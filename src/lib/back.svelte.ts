import { onDestroy, tick, untrack } from 'svelte'

/**
 * The browser's Back button. Whatever can be left again is a layer here, and has an entry of its own in the browser's
 * history: Back closes the top one. Closing something on the page takes its entry away too, so there are never any that
 * do nothing. Entries are only added for what was opened, as browsers skip those that a page adds on its own.
 */
interface Layer {
  /** May take a while, or not work out. The entry comes back until the layer is gone. */
  close: () => void
  /** For the Forward button. Without it, that does nothing. */
  again?: () => void
}

const layers: Layer[] = []
/** How to open again what was closed, by depth. */
let ahead: (Layer['again'] | undefined)[] = []
/** Entries of ours behind the current one. */
let depth = 0
/** The depth we asked the browser to go to, until it's there. */
let target: number | null = null
/** Layers are being closed or opened for the browser, so there is nothing to tell it yet. */
let busy = false
let queued = false

const depthOf = (state: unknown): number => {
  const d = (state as { depth?: unknown } | null)?.depth
  return typeof d === 'number' ? d : 0
}

function travel(to: number): void {
  target = to
  history.go(to - depth)
}

/** Makes the browser's history as deep as there are layers. */
function sync(): void {
  if (busy || target !== null || layers.length === depth) return
  if (layers.length < depth) return travel(layers.length)
  ahead = []
  while (depth < layers.length) history.pushState({ depth: ++depth }, '')
}

/** Once everything that changes together has changed: one layer may take the place of another. */
function changed(): void {
  if (queued) return
  queued = true
  void tick().then(() => {
    queued = false
    sync()
  })
}

/** Returns how to take it away, which `close` has to see to. */
export function addLayer(close: () => void, again?: () => void): () => void {
  const layer = { close, again }
  layers.push(layer)
  changed()
  return () => {
    const at = layers.indexOf(layer)
    if (at < 0) return
    if (at === layers.length - 1) ahead[at] = again
    layers.splice(at, 1)
    changed()
  }
}

/** For a component: as many layers as `count` says, for as long as it's there. `close` closes the top one of them. */
export function backLayer(count: () => number | boolean, close: () => void, again?: () => void): void {
  const mine: (() => void)[] = []
  const wanted = $derived(Number(count()))
  $effect(() => {
    const n = wanted
    untrack(() => {
      while (mine.length > n) mine.pop()!()
      while (mine.length < n) mine.push(addLayer(close, again))
    })
  })
  onDestroy(() => {
    while (mine.length) mine.pop()!()
  })
}

/** When the app starts. After a reload the browser still has the entries, but nothing is open any more. */
export function startBack(): void {
  // Where the page was before is up to what opens again.
  history.scrollRestoration = 'manual'
  depth = depthOf(history.state)
  sync()
}

export async function onpopstate(e: PopStateEvent): Promise<void> {
  const mine = target
  target = null
  depth = depthOf(e.state)
  if (depth === mine) return sync()
  busy = true
  while (layers.length > depth) {
    const top = layers.at(-1)!
    top.close()
    await tick()
    if (layers.includes(top)) break
  }
  while (layers.length < depth) {
    const before = layers.length
    ahead[before]?.()
    await tick()
    if (layers.length <= before) break
  }
  busy = false
  sync()
}
