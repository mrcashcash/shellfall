import { describe, expect, it } from 'vitest'
import { CELL, GRID, HALF, MAX_HEIGHT, MIN_HEIGHT } from '../src/shared/constants'
import { makeRng } from '../src/shared/rng'
import { applyPatch, crater, flatTerrain, flatten, generateTerrain, heightAt, inBounds, mound, normalAt } from '../src/shared/terrain'

const copy = (t: { n: number; cell: number; h: Float32Array }) => ({ n: t.n, cell: t.cell, h: new Float32Array(t.h) })

describe('terrain', () => {
  it('generates identical terrain for the same seed', () => {
    const a = generateTerrain(makeRng(5)), b = generateTerrain(makeRng(5))
    expect(a.n).toBe(GRID)
    expect(Array.from(a.h)).toEqual(Array.from(b.h))
  })
  it('generates different terrain for different seeds', () => {
    const a = generateTerrain(makeRng(5)), b = generateTerrain(makeRng(6))
    expect(Array.from(a.h)).not.toEqual(Array.from(b.h))
  })
  it('keeps generated heights inside the allowed range and not flat', () => {
    const t = generateTerrain(makeRng(11))
    let lo = Infinity, hi = -Infinity
    for (const v of t.h) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
    expect(lo).toBeGreaterThanOrEqual(MIN_HEIGHT)
    expect(hi).toBeLessThanOrEqual(MAX_HEIGHT)
    expect(hi - lo).toBeGreaterThan(15)
  })
  it('samples stored values at grid points and the mean of corners at cell centres', () => {
    const t = generateTerrain(makeRng(2))
    const ix = 40, iz = 70
    const x = -HALF + ix * CELL, z = -HALF + iz * CELL
    expect(heightAt(t, x, z)).toBeCloseTo(t.h[iz * GRID + ix], 4)
    const mean = (t.h[iz * GRID + ix] + t.h[iz * GRID + ix + 1] + t.h[(iz + 1) * GRID + ix] + t.h[(iz + 1) * GRID + ix + 1]) / 4
    expect(heightAt(t, x + CELL / 2, z + CELL / 2)).toBeCloseTo(mean, 4)
  })
  it('returns a finite height far outside the map', () => {
    const t = generateTerrain(makeRng(2))
    expect(Number.isFinite(heightAt(t, 9999, -9999))).toBe(true)
    expect(inBounds(9999, 0)).toBe(false)
    expect(inBounds(0, 0)).toBe(true)
  })
  it('gives an up-pointing unit normal on flat ground', () => {
    const n = normalAt(flatTerrain(20), 3, 3)
    expect(n.y).toBeCloseTo(1, 5)
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 5)
  })
  it('digs a crater of the asked depth and touches nothing beyond its radius', () => {
    const t = flatTerrain(40)
    crater(t, 0, 0, 10, 6)
    expect(40 - heightAt(t, 0, 0)).toBeGreaterThan(6 * 0.95)
    expect(40 - heightAt(t, 0, 0)).toBeLessThan(6 * 1.05)
    expect(heightAt(t, 12, 0)).toBe(40)
    expect(heightAt(t, 0, -12)).toBe(40)
    expect(heightAt(t, 4, 0)).toBeLessThan(40)
  })
  it('never digs below the floor', () => {
    const t = flatTerrain(5)
    crater(t, 0, 0, 10, 50)
    for (const v of t.h) expect(v).toBeGreaterThanOrEqual(MIN_HEIGHT)
  })
  it('raises a mound capped at the ceiling', () => {
    const t = flatTerrain(40)
    mound(t, 0, 0, 10, 9)
    expect(heightAt(t, 0, 0)).toBeCloseTo(49, 0)
    mound(t, 0, 0, 10, 500)
    for (const v of t.h) expect(v).toBeLessThanOrEqual(MAX_HEIGHT)
  })
  it('returns a patch that reproduces the change on another copy', () => {
    const t = generateTerrain(makeRng(8))
    const other = copy(t)
    const p = crater(t, 30, -20, 14, 9)
    applyPatch(other, p)
    expect(Array.from(other.h)).toEqual(Array.from(t.h))
    const p2 = crater(t, -HALF, HALF, 14, 9) // corner: patch is clipped to the grid
    applyPatch(other, p2)
    expect(Array.from(other.h)).toEqual(Array.from(t.h))
    expect(p2.h.length).toBe(p2.w * p2.d)
  })
  it('flattens a pad to one height', () => {
    const t = generateTerrain(makeRng(8))
    flatten(t, 10, 10, 5)
    const c = heightAt(t, 10, 10)
    expect(heightAt(t, 12, 10)).toBeCloseTo(c, 3)
    expect(heightAt(t, 10, 8)).toBeCloseTo(c, 3)
  })
})

describe('the canyon map', () => {
  const at = (t: ReturnType<typeof generateTerrain>, u: number, v: number) => t.h[Math.round((v + 0.5) * (t.n - 1)) * t.n + Math.round((u + 0.5) * (t.n - 1))]
  it('rounds its high ground off at the corners, so from far out it is not a square block', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const t = generateTerrain(makeRng(seed), 'canyon')
      for (const [u, v] of [[0.43, 0.43], [-0.43, 0.43], [0.43, -0.43], [-0.43, -0.43]]) expect(at(t, u, v), `seed ${seed}`).toBeLessThan(14)
    }
  })
  it('still has its high walls, and a low rim all the way round', () => {
    for (const seed of [1, 2, 3]) {
      const t = generateTerrain(makeRng(seed), 'canyon')
      expect(Math.max(...t.h)).toBeGreaterThan(40)
      for (let i = 0; i < t.n; i++) for (const h of [t.h[i], t.h[(t.n - 1) * t.n + i], t.h[i * t.n], t.h[i * t.n + t.n - 1]]) expect(h).toBeLessThan(12)
    }
  })
  it('does not end in the same outline on every side', () => {
    // how far in from each side's middle the high ground starts differs from side to side, or from map to map
    const reach = (t: ReturnType<typeof generateTerrain>, du: number, dv: number) => { let k = 0.5; while (k > 0 && at(t, du * k, dv * k) < 20) k -= 0.01; return k }
    const seen = new Set<string>()
    for (const seed of [1, 2, 3, 4]) { const t = generateTerrain(makeRng(seed), 'canyon'); for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) seen.add(reach(t, du, dv).toFixed(2)) }
    expect(seen.size).toBeGreaterThan(4)
  })
})
