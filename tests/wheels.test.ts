import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Builder, box, wheel, type Mat } from '../src/client/scene/build'

const plain = new THREE.MeshBasicMaterial()
const mats = Object.fromEntries(['paint', 'steel', 'bright', 'rubber', 'glass', 'lamp', 'beacon', 'canvas', 'red', 'green', 'duct'].map(k => [k, plain])) as unknown as Record<Mat, THREE.Material>

describe('wheels know their axle, so they can be turned as the tank drives', () => {
  const b = new Builder()
  b.add(box(2, 1, 1), 'paint', 0, 2, 0)
  wheel(b, 1, 0.5, 0.3, 0.4, 0.3, true, 1)
  const meshes = b.build(mats).children as THREE.Mesh[]

  it('marks every point of a wheel with its axle and radius', () => {
    let marked = 0
    for (const m of meshes) {
      const p = m.geometry.attributes.position, a = m.geometry.attributes.axle
      expect(a, m.userData.mat).toBeDefined()
      for (let i = 0; i < p.count; i++) {
        if (a.getZ(i) === 0) continue
        marked++
        expect(a.getX(i)).toBeCloseTo(1)
        expect(a.getY(i)).toBeCloseTo(0.5)
        expect(a.getZ(i)).toBeCloseTo(0.4)
        expect(Math.hypot(p.getX(i) - 1, p.getY(i) - 0.5)).toBeLessThan(0.55)
      }
    }
    expect(marked).toBeGreaterThan(100)
  })
  it('leaves the rest of the hull unmarked', () => {
    const paint = meshes.find(m => m.userData.mat === 'paint')!, p = paint.geometry.attributes.position, a = paint.geometry.attributes.axle
    let still = 0
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.4) { still++; expect(a.getZ(i)).toBe(0) }
    expect(still).toBeGreaterThan(0)
  })
})
