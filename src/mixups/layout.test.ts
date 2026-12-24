import { describe, expect, it } from 'vitest'
import { layout, nearestLink, type Box, type Link } from './layout'

const boxes = (n: number): Box[] => Array.from({ length: n }, (_, i) => ({ w: 40 + ((i * 37) % 90), h: i % 5 ? 32 : 46 }))
const clique = (from: number, n: number): Link[] => Array.from({ length: n }, (_, i) => i).flatMap((i) => Array.from({ length: i }, (_, j): Link => [from + i, from + j]))
const star = (n: number): Link[] => Array.from({ length: n - 1 }, (_, i): Link => [0, i + 1])
const pairs = (n: number): Link[] => Array.from({ length: n / 2 }, (_, i): Link => [2 * i, 2 * i + 1])

const GRAPHS: [string, number, Link[]][] = [
  ['one pair', 2, [[0, 1]]],
  ['a full group', 8, clique(0, 8)],
  ['a star of 40', 40, star(40)],
  ['20 pairs', 40, pairs(40)],
  ['a bit of everything', 40, [...clique(0, 5), ...star(12).map(([a, b]): Link => [a + 5, b + 5]), ...pairs(22).map(([a, b]): Link => [a + 18, b + 18])]],
]

describe.each([328, 940])('layout at %i px', (width) => {
  it.each(GRAPHS)('keeps %s inside and its labels apart', (_, n, links) => {
    const b = boxes(n)
    const { points, height } = layout(b, links, width)
    points.forEach((p, i) => {
      expect(p.x - b[i].w / 2).toBeGreaterThanOrEqual(0)
      expect(p.x + b[i].w / 2).toBeLessThanOrEqual(width)
      expect(p.y - b[i].h / 2).toBeGreaterThanOrEqual(0)
      expect(p.y + b[i].h / 2).toBeLessThanOrEqual(height)
      for (let j = 0; j < i; j++) {
        const clear = Math.max(Math.abs(p.x - points[j].x) - (b[i].w + b[j].w) / 2, Math.abs(p.y - points[j].y) - (b[i].h + b[j].h) / 2)
        expect(clear).toBeGreaterThan(20)
      }
    })
    expect(layout(b, links, width).points).toEqual(points)
  })
})

it('takes no room for nothing', () => {
  expect(layout([], [], 300)).toEqual({ points: [], height: 0 })
})

it('finds the closest line within reach', () => {
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 20 }, { x: 100, y: 20 }]
  const links: Link[] = [[0, 1], [2, 3]]
  expect(nearestLink({ x: 50, y: 8 }, links, points, 18)).toBe(0)
  expect(nearestLink({ x: 50, y: 12 }, links, points, 18)).toBe(1)
  expect(nearestLink({ x: 50, y: 60 }, links, points, 18)).toBe(-1)
  expect(nearestLink({ x: 130, y: 0 }, links, points, 18)).toBe(-1)
})
