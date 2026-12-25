import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { gearPart, topPart, type Space } from '../src/client/scene/parts'
import type { Mat } from '../src/client/scene/build'

const mats = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }) as Record<Mat, THREE.Material>
const turret: Space = { min: [-1, 1.3, -0.9], max: [1.2, 2.1, 0.9] }
const hull: Space = { min: [-2.4, 0, -1.7], max: [2.5, 1.3, 1.7] }
const size = (b: ReturnType<typeof topPart>) => new THREE.Box3().setFromObject(b!.build(mats))

describe('tank parts', () => {
  it('adds nothing for the standard choice or a number that is not a part', () => {
    for (const n of [0, 4, -1, 1.5, NaN]) {
      expect(topPart(n, turret)).toBeNull()
      expect(gearPart(n, hull, false)).toBeNull()
    }
  })
  it('hangs every turret top behind the turret, clear of the gun, and no wider than it', () => {
    for (const n of [1, 2, 3]) {
      const b = size(topPart(n, turret))
      expect(b.max.x).toBeLessThanOrEqual(turret.min[0] + 0.3)
      expect(b.min.z).toBeGreaterThanOrEqual(turret.min[2] - 0.01)
      expect(b.max.z).toBeLessThanOrEqual(turret.max[2] + 0.01)
      expect(b.min.y).toBeGreaterThanOrEqual(turret.min[1] - 0.01)
    }
  })
  it('makes the mast stand above the turret roof, and the rack not', () => {
    expect(size(topPart(2, turret)).max.y).toBeGreaterThan(turret.max[1] + 0.4)
    expect(size(topPart(1, turret)).max.y).toBeLessThanOrEqual(turret.max[1])
  })
  it('makes the command aerials stand taller than the mast', () => {
    expect(size(topPart(3, turret)).max.y).toBeGreaterThan(size(topPart(2, turret)).max.y + 0.3)
  })
  it('puts running gear on both sides alike, outside the hull and no lower than it', () => {
    for (const n of [1, 2, 3]) {
      const b = size(gearPart(n, hull, false))
      expect(b.max.z).toBeGreaterThan(hull.max[2])
      expect(b.max.z).toBeLessThan(hull.max[2] + 0.5)
      expect(b.min.z).toBeCloseTo(-b.max.z, 5)
      expect(b.min.y).toBeGreaterThanOrEqual(hull.min[1])
      expect(b.min.x).toBeGreaterThanOrEqual(hull.min[0])
      expect(b.max.x).toBeLessThanOrEqual(hull.max[0])
    }
  })
  it('keeps the sides of a walker free for its legs: the gear goes on the nose and tail', () => {
    for (const n of [1, 2, 3]) {
      const b = size(gearPart(n, hull, true))
      expect(b.max.z).toBeLessThanOrEqual(hull.max[2])
      expect(b.max.x).toBeGreaterThan(hull.max[0])
      expect(b.min.x).toBeLessThan(hull.min[0])
    }
  })
  it('hangs the gear where a vehicle says, when its sides are not those of its box', () => {
    for (const n of [1, 2, 3]) {
      const b = size(gearPart(n, hull, false, { band: [0.8, 1.1], runs: [{ axis: 'x', from: -1, to: 0.8, edge: 1.2, out: 1 }] }))
      // within reach of the edge it was given, not out at the side of the box
      expect(b.min.z).toBeGreaterThanOrEqual(1.2)
      expect(b.max.z).toBeLessThan(1.6)
      expect(b.min.x).toBeGreaterThanOrEqual(-1.01)
      expect(b.max.x).toBeLessThanOrEqual(0.81)
      expect(b.min.y).toBeGreaterThan(0.7)
      expect(b.max.y).toBeLessThan(1.25)
    }
  })
})
