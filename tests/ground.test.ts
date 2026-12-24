import { describe, expect, it } from 'vitest'
import { choosePlant, type Spot } from '../src/client/scene/ground/plant'
import { createGroundField, FIELD_N, FIELD_PAD } from '../src/client/scene/ground/field'
import { GRID, HALF, WATER_LEVEL } from '../src/shared/constants'

const spot = (s: Partial<Spot>): Spot => ({ y: 15, up: 0.98, forest: 0.3, meadow: 0.3, roll: 0.5, band: 0, ...s })
const rolls = Array.from({ length: 200 }, (_, i) => i / 200)
const kinds = (s: Partial<Spot>) => new Set(rolls.map(roll => choosePlant(spot({ ...s, roll }))))

describe('what grows where', () => {
  it('puts only reeds and stones at the water line, and nothing out at sea', () => {
    for (const k of kinds({ y: WATER_LEVEL + 0.2, meadow: 0.8 })) expect([null, 'reed', 'boulder']).toContain(k)
    expect(kinds({ y: WATER_LEVEL + 0.2, meadow: 0.8 }).has('reed')).toBe(true)
    expect([...kinds({ y: WATER_LEVEL - 2 })]).toEqual([null])
  })
  it('grows leafy trees low in the forest, firs higher up, and bare trees near the summits', () => {
    expect(kinds({ y: 9, forest: 0.8 }).has('broadleaf')).toBe(true)
    expect(kinds({ y: 34, forest: 0.8 }).has('pine')).toBe(true)
    const high = kinds({ y: 50, forest: 0.8 })
    expect(high.has('dead')).toBe(true)
    expect(high.has('pine')).toBe(false)
  })
  it('keeps trees, flowers and reeds off cliffs', () => {
    for (const band of [0, 1]) for (const k of kinds({ up: 0.6, forest: 0.9, meadow: 0.9, band })) expect([null, 'boulder', 'outcrop', 'scree', 'bush']).toContain(k)
  })
  it('breaks up the outer rock band with more outcrops and bushes than cliffs elsewhere', () => {
    const count = (band: number) => rolls.filter(roll => choosePlant(spot({ up: 0.65, forest: 0.5, band, roll }))).length
    expect(count(1)).toBeGreaterThan(count(0) * 1.5)
  })
})

describe('the ground field', () => {
  it('reads a height on the triangle the ground is drawn with, not on a smooth patch', () => {
    const f = createGroundField()
    // cell (0,0) is split from its +x corner to its +z corner; raise only the first corner
    f.set(FIELD_PAD, FIELD_PAD, 8, 1, 0, 1)
    for (const [x, z] of [[1, 0], [0, 1], [1, 1]]) f.set(FIELD_PAD + x, FIELD_PAD + z, 0, 1, 0, 1)
    expect(f.height(-HALF, -HALF)).toBeCloseTo(8)
    expect(f.height(-HALF + 1, -HALF + 1)).toBeCloseTo(0)
    expect(f.height(-HALF + 0.5, -HALF + 0.5)).toBeCloseTo(4)
  })
  it('draws land beyond the playable square into its margin and never over the square itself', () => {
    const f = createGroundField()
    f.set(FIELD_PAD + GRID - 1, FIELD_PAD + 10, 5, 0.5, 0, 1)
    const a = { x: HALF - 10, y: 20, z: -120, grass: 1 }, b = { x: HALF + 30, y: 20, z: -120, grass: 1 }, c = { x: HALF - 10, y: 20, z: -80, grass: 1 }
    f.triangle(a, b, c)
    expect(f.height(HALF + 6, -112)).toBeCloseTo(20)
    expect(f.data[((FIELD_PAD + 10) * FIELD_N + FIELD_PAD + GRID - 1) * 4]).toBe(5)
  })
  it('reads as deep sea where there is no land', () => {
    expect(createGroundField().height(HALF + 80, HALF + 80)).toBeLessThan(-5)
  })
})

import { shedders } from '../src/client/scene/ground/plant'

describe('tread: grass stays down where a tank has driven', () => {
  const centre = FIELD_PAD + (GRID - 1) / 2
  it('thins the grass under the tracks and leaves the height alone', () => {
    const f = createGroundField()
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) f.set(centre + dx, centre + dz, 12, 1, 0, 1)
    f.tread(0, 0)
    expect(f.grass(0, 0)).toBeLessThan(0.6)
    expect(f.height(0, 0)).toBeCloseTo(12)
  })
  it('never makes bare ground grassier', () => {
    const f = createGroundField()
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) f.set(centre + dx, centre + dz, 12, 0.2, 0, 1)
    f.tread(0, 0)
    expect(f.grass(0, 0)).toBeCloseTo(0.2)
  })
  it('ignores a place off the map', () => {
    const f = createGroundField()
    expect(() => f.tread(HALF * 40, -HALF * 40)).not.toThrow()
  })
})

describe('shedders: trees close enough to a blast to lose leaves', () => {
  const tree = (x: number, z: number, over: object = {}) => ({ kind: 'pine' as const, x, y: 10, z, s: 1, alive: true, ...over })
  it('picks living leafy trees inside the reach, nearest first', () => {
    const got = shedders([tree(30, 0), tree(5, 0), tree(0, 12), tree(100, 0)], 0, 0, 40, 8)
    expect(got.map(t => t.x)).toEqual([5, 0, 30])
  })
  it('leaves out stones, bare trees, burnt trees and trees already down', () => {
    const got = shedders([tree(1, 0, { kind: 'boulder' }), tree(2, 0, { kind: 'dead' }), tree(3, 0, { burnt: true }), tree(4, 0, { alive: false }), tree(5, 0, { kind: 'broadleaf' })], 0, 0, 40, 8)
    expect(got.map(t => t.x)).toEqual([5])
  })
  it('takes no more than it is allowed', () => {
    expect(shedders(Array.from({ length: 30 }, (_, i) => tree(i, 0)), 0, 0, 40, 6)).toHaveLength(6)
  })
})
