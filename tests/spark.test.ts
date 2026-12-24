import { describe, expect, it } from 'vitest'
import { sparkPath, sparkPoints } from '../src/shared/spark'

describe('sparkPoints', () => {
  it('gives nothing for no values', () => {
    expect(sparkPoints([], 100, 20)).toEqual([])
    expect(sparkPath([], 100, 20)).toBe('')
  })

  it('draws one value as a flat two-point line on the middle', () => {
    expect(sparkPoints([7], 100, 20)).toEqual([
      { x: 2, y: 10 },
      { x: 98, y: 10 },
    ])
    expect(sparkPath([7], 100, 20)).toBe('M 2 10 L 98 10')
  })

  it('gives strictly decreasing y for rising values', () => {
    const pts = sparkPoints([1, 2, 5, 9, 20], 100, 20)
    expect(pts).toHaveLength(5)
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i].y).toBeLessThan(pts[i - 1].y)
      expect(pts[i].x).toBeGreaterThan(pts[i - 1].x)
    }
  })

  it('puts equal values on the middle with no NaN', () => {
    const pts = sparkPoints([4, 4, 4], 60, 30)
    for (const p of pts) {
      expect(Number.isNaN(p.y)).toBe(false)
      expect(p.y).toBe(15)
    }
    expect(sparkPath([4, 4, 4], 60, 30)).not.toContain('NaN')
  })

  it('puts the minimum at height - pad and the maximum at pad', () => {
    const pts = sparkPoints([5, -3, 12, 0], 100, 40, 4)
    expect(pts[1].y).toBe(36)
    expect(pts[2].y).toBe(4)
    const def = sparkPoints([5, -3, 12, 0], 100, 40)
    expect(def[1].y).toBe(38)
    expect(def[2].y).toBe(2)
  })

  it('starts at x = pad and ends at x = width - pad', () => {
    const pts = sparkPoints([3, 1, 2], 120, 20, 5)
    expect(pts[0].x).toBe(5)
    expect(pts[1].x).toBe(60)
    expect(pts[2].x).toBe(115)
    const def = sparkPoints([3, 1], 120, 20)
    expect(def[0].x).toBe(2)
    expect(def[1].x).toBe(118)
  })

  it('rounds coordinates to one decimal place', () => {
    for (const p of sparkPoints([1, 2, 4, 3, 7, 5, 6], 97, 23)) {
      expect(Math.round(p.x * 10) / 10).toBe(p.x)
      expect(Math.round(p.y * 10) / 10).toBe(p.y)
    }
  })

  it('treats non-finite values as the previous finite value, or 0', () => {
    const pts = sparkPoints([NaN, 10, Infinity, -Infinity, 0], 100, 20)
    expect(pts.map((p) => p.y)).toEqual([18, 2, 2, 2, 18])
  })
})

describe('sparkPath', () => {
  it('starts with M and has one L per later value', () => {
    for (const values of [[1, 2], [3, 1, 2], [1, 2, 3, 4, 5, 6, 7, 8]]) {
      const path = sparkPath(values, 100, 20)
      expect(path.startsWith('M ')).toBe(true)
      expect(path.split(' L ').length - 1).toBe(values.length - 1)
      expect(path.match(/M/g)).toHaveLength(1)
    }
  })

  it('writes numbers without trailing zeros', () => {
    expect(sparkPath([0, 13], 52, 12)).toBe('M 2 10 L 50 2')
    expect(sparkPath([0, 13, 3], 52, 12)).toBe('M 2 10 L 26 2 L 50 8.2')
  })

  it('never writes NaN or Infinity', () => {
    const inputs = [
      [NaN],
      [Infinity],
      [NaN, NaN, NaN],
      [Infinity, -Infinity],
      [1, NaN, 3, Infinity, 2, -Infinity],
      [NaN, 5],
    ]
    for (const values of inputs) {
      const path = sparkPath(values, 100, 20)
      expect(path).not.toContain('NaN')
      expect(path).not.toContain('Infinity')
      expect(path.startsWith('M ')).toBe(true)
    }
  })
})
