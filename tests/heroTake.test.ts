import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { heroTake } from '../src/client/scene/show/takes'

const frame = () => ({ eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: 0 })
const sun = { x: 0.5, y: 0.8, z: 0.3 }

describe('the winner\'s shot', () => {
  it('keeps the lens clear of the ground and what grows on it around the camera, not only right under it', () => {
    // rolling ground: a camera set by the height straight below it would sit in the bank beside it
    const solid = (x: number, z: number) => 3 * Math.sin(x * 0.9) + 3 * Math.cos(z * 0.9)
    const tank = { x: 0, y: solid(0, 0), z: 0 }
    const take = heroTake(tank, null, solid, sun, false), out = frame()
    for (let i = 0; i < 400; i++) {
      take.update(0.1, out, out)
      let high = -Infinity
      for (let a = 0; a < 8; a++) high = Math.max(high, solid(out.eye.x + Math.cos(a * Math.PI / 4) * 2.5, out.eye.z + Math.sin(a * Math.PI / 4) * 2.5))
      expect(out.eye.y).toBeGreaterThanOrEqual(Math.max(high, solid(out.eye.x, out.eye.z)) + 2.4)
    }
  })

  it('still looks at the tank from its own height on flat ground', () => {
    const take = heroTake({ x: 0, y: 10, z: 0 }, null, () => 10, sun, true), out = frame()
    take.update(0.1, out, out)
    expect(out.eye.y).toBe(14)
    expect(out.look.y).toBeCloseTo(13)
  })
})
