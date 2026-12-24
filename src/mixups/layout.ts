/** Where the words of the map go. Same input, same picture: nothing here is random. */

export interface Box {
  w: number
  h: number
}
export interface Point {
  x: number
  y: number
}
export type Link = [from: number, to: number]

/** Room kept between labels, so the line between two always shows. */
const GAP = 26
const MARGIN = 10
const STEPS = 250
const GRAVITY = 1
/** Starting positions tried, to find a picture without tangles: fewer for big groups, which take longer. */
const tries = (nodes: number) => (nodes > 2 ? Math.min(16, Math.ceil(200 / nodes)) : 1)

/** Groups of nodes that hang together, in input order. */
function components(count: number, links: Link[]): number[][] {
  const near: number[][] = Array.from({ length: count }, () => [])
  for (const [a, b] of links) {
    near[a].push(b)
    near[b].push(a)
  }
  const seen = new Set<number>()
  const out: number[][] = []
  for (let i = 0; i < count; i++) {
    if (seen.has(i)) continue
    const group = [i]
    seen.add(i)
    for (const n of group) for (const m of near[n]) if (!seen.has(m)) seen.add(m) && group.push(m)
    out.push(group)
  }
  return out
}

/** Linked nodes pull, all nodes push (Fruchterman-Reingold), and all drift to the middle, starting from a circle. */
function relax(boxes: Box[], links: Link[], attempt: number): Point[] {
  const n = boxes.length
  const ideal = 56 + boxes.reduce((sum, b) => sum + b.w, 0) / n / 2
  // The first attempt goes round in input order, the others in shuffled but fixed orders.
  const key = (i: number) => (attempt ? ((i + 1) * (attempt + 0.618) * 0.7549) % 1 : i)
  const order = boxes.map((_, i) => i).sort((i, j) => key(i) - key(j))
  const at = boxes.map((_, i): Point => {
    // Slightly turned, so that a pair isn't a dead level line.
    const angle = (2 * Math.PI * order.indexOf(i)) / n + 0.3
    return { x: (Math.cos(angle) * ideal * n) / 6, y: (Math.sin(angle) * ideal * n) / 6 }
  })
  for (let step = 0; step < STEPS; step++) {
    const move = at.map((p) => ({ x: -p.x * GRAVITY, y: -p.y * GRAVITY }))
    const push = (i: number, j: number, force: (d: number) => number) => {
      const dx = at[i].x - at[j].x
      const dy = at[i].y - at[j].y
      const d = Math.max(1, Math.hypot(dx, dy))
      const f = force(d) / d
      move[i].x += dx * f
      move[i].y += dy * f
      move[j].x -= dx * f
      move[j].y -= dy * f
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) push(i, j, (d) => (ideal * ideal) / d)
    for (const [a, b] of links) push(a, b, (d) => -(d * d) / ideal)
    const most = (ideal / 3) * (1 - step / STEPS)
    move.forEach((m, i) => {
      const k = Math.min(1, most / Math.max(1, Math.hypot(m.x, m.y)))
      at[i].x += m.x * k
      at[i].y += m.y * k
    })
  }
  return at
}

/** Move labels apart, keeping them inside `width`; what's still in the way at the end goes further down. */
function separate(at: Point[], boxes: Box[], width: number): void {
  const inside = (i: number) => (at[i].x = Math.min(Math.max(at[i].x, boxes[i].w / 2), Math.max(boxes[i].w / 2, width - boxes[i].w / 2)))
  const overlap = (i: number, j: number) => ({
    x: (boxes[i].w + boxes[j].w) / 2 + GAP - Math.abs(at[i].x - at[j].x),
    y: (boxes[i].h + boxes[j].h) / 2 + GAP - Math.abs(at[i].y - at[j].y),
  })
  const hits = (i: number, j: number) => {
    const o = overlap(i, j)
    return o.x > 0.01 && o.y > 0.01
  }
  for (let round = 0; round < 100; round++) {
    for (let i = 0; i < at.length; i++)
      for (let j = 0; j < i; j++) {
        if (!hits(i, j)) continue
        const o = overlap(i, j)
        const axis = o.x < o.y ? 'x' : 'y'
        const by = ((at[i][axis] < at[j][axis] ? -1 : 1) * o[axis]) / 2
        at[i][axis] += by
        at[j][axis] -= by
      }
    at.forEach((_, i) => inside(i))
  }
  const placed: number[] = []
  for (const i of at.map((_, i) => i).sort((i, j) => at[i].y - at[j].y || i - j)) {
    for (let j: number | undefined; (j = placed.find((p) => hits(i, p))) !== undefined; ) at[i].y = at[j].y + (boxes[i].h + boxes[j].h) / 2 + GAP
    placed.push(i)
  }
}

/** Lines that cross each other or run behind someone else's label, which reads as a link that isn't there. */
function tangles(at: Point[], boxes: Box[], links: Link[]): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x))
  let count = 0
  links.forEach(([a, b], k) => {
    const [p, q] = [at[a], at[b]]
    for (const [c, d] of links.slice(0, k)) {
      if (a === c || a === d || b === c || b === d) continue
      if (side(p, q, at[c]) !== side(p, q, at[d]) && side(at[c], at[d], p) !== side(at[c], at[d], q)) count++
    }
    boxes.forEach((box, i) => {
      if (i === a || i === b) return
      for (let t = 0; t <= 1; t += 1 / 32)
        if (Math.abs(p.x + t * (q.x - p.x) - at[i].x) < box.w / 2 + 4 && Math.abs(p.y + t * (q.y - p.y) - at[i].y) < box.h / 2 + 4) return void (count += 2)
    })
  })
  return count
}

interface Group {
  at: Point[]
  w: number
  h: number
}

/** Draw one group, its corner at 0,0 and no wider than `width`. */
function arrange(boxes: Box[], links: Link[], width: number, attempt: number): Group {
  const at = relax(boxes, links, attempt)
  const span = (axis: 'x' | 'y') => Math.max(...at.map((p) => p[axis])) - Math.min(...at.map((p) => p[axis]))
  const widest = Math.max(...boxes.map((b) => b.w))
  // Lying down takes the least height, if there's room; else it stands up and is squeezed in if need be.
  const long = Math.max(span('x'), span('y'))
  if (span('x') < long === long + widest <= width) for (const p of at) [p.x, p.y] = [p.y, p.x]
  const squeeze = Math.min(1, (width - widest) / (span('x') || 1))
  const left = Math.min(...at.map((p) => p.x))
  for (const p of at) p.x = widest / 2 + (p.x - left) * squeeze
  separate(at, boxes, width)
  const x = Math.min(...at.map((p, i) => p.x - boxes[i].w / 2))
  const y = Math.min(...at.map((p, i) => p.y - boxes[i].h / 2))
  return {
    at: at.map((p) => ({ x: p.x - x, y: p.y - y })),
    w: Math.max(...at.map((p, i) => p.x + boxes[i].w / 2)) - x,
    h: Math.max(...at.map((p, i) => p.y + boxes[i].h / 2)) - y,
  }
}

/** The best of a few attempts: least tangled, then lowest. */
function best(boxes: Box[], links: Link[], width: number): Group {
  const drawn = Array.from({ length: tries(boxes.length) }, (_, i) => arrange(boxes, links, width, i))
  const cost = drawn.map((g) => tangles(g.at, boxes, links) * 10_000 + g.h)
  return drawn[cost.indexOf(Math.min(...cost))]
}

/** Centre points for labels of the given sizes, within `width`, and the height that takes. */
export function layout(boxes: Box[], links: Link[], width: number): { points: Point[]; height: number } {
  const points: Point[] = Array(boxes.length)
  const inner = width - 2 * MARGIN
  const groups = components(boxes.length, links).map((ids) => {
    const own = links.filter(([a]) => ids.includes(a)).map(([a, b]): Link => [ids.indexOf(a), ids.indexOf(b)])
    return { ids, ...best(ids.map((i) => boxes[i]), own, inner) }
  })
  // The groups go in rows, like words in a paragraph.
  let top = MARGIN
  for (let start = 0; start < groups.length; ) {
    let end = start
    let used = 0
    while (end < groups.length && (end === start || used + GAP + groups[end].w <= inner)) used += (end > start ? GAP : 0) + groups[end++].w
    const row = groups.slice(start, end)
    const high = Math.max(...row.map((g) => g.h))
    const space = Math.max(0, inner - used) / (row.length + 1)
    let x = MARGIN + space
    for (const g of row) {
      g.ids.forEach((id, i) => (points[id] = { x: x + g.at[i].x, y: top + (high - g.h) / 2 + g.at[i].y }))
      x += g.w + GAP + space
    }
    top += high + GAP
    start = end
  }
  return { points, height: boxes.length ? top - GAP + MARGIN : 0 }
}

/** The line closest to a point, or -1 when none is within `reach`. Kinder to fingers than hitting it exactly. */
export function nearestLink(p: Point, links: Link[], points: Point[], reach: number): number {
  let best = -1
  links.forEach(([a, b], i) => {
    const [s, e] = [points[a], points[b]]
    const [dx, dy] = [e.x - s.x, e.y - s.y]
    const t = Math.min(1, Math.max(0, ((p.x - s.x) * dx + (p.y - s.y) * dy) / (dx * dx + dy * dy || 1)))
    const d = Math.hypot(p.x - s.x - t * dx, p.y - s.y - t * dy)
    if (d < reach) [best, reach] = [i, d]
  })
  return best
}
