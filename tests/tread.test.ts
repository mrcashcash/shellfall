import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { Builder, trackSet, type Mat } from '../src/client/scene/build'

const plain = new THREE.MeshBasicMaterial()
const mats = Object.fromEntries(['paint', 'steel', 'bright', 'rubber', 'glass', 'lamp', 'beacon', 'canvas', 'red', 'green', 'duct'].map(k => [k, plain])) as unknown as Record<Mat, THREE.Material>

describe('track links know the way to the next link, so the track can run', () => {
  const b = new Builder()
  trackSet(b, 1.3, 1, -2, 2, 5)
  const rubber = (b.build(mats).children as THREE.Mesh[]).find(m => m.userData.mat === 'rubber')!
  const p = rubber.geometry.attributes.position, a = rubber.geometry.attributes.axle

  it('marks links with a step about one link long', () => {
    let links = 0
    for (let i = 0; i < p.count; i++) {
      if (a.getZ(i) >= 0) continue
      links++
      expect(-a.getZ(i)).toBeCloseTo(0.2)
      expect(Math.hypot(a.getX(i), a.getY(i))).toBeGreaterThan(0.1)
      expect(Math.hypot(a.getX(i), a.getY(i))).toBeLessThan(0.3)
    }
    expect(links).toBeGreaterThan(500)
  })
  it('sends the links on the ground toward the rear, as a tank going forward lays them', () => {
    let low = 0
    for (let i = 0; i < p.count; i++) if (a.getZ(i) < 0 && p.getY(i) < 0.12 && Math.abs(p.getX(i)) < 1) { low++; expect(a.getX(i)).toBeLessThan(-0.1) }
    expect(low).toBeGreaterThan(0)
  })
})
