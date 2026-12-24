import { describe, expect, it } from 'vitest'
import { dipAt, ringAt, onScreen, SHOCK_SECS } from '../src/client/scene/show/shock'

describe('ringAt: the bend in the picture that runs out from a blast', () => {
  it('grows outward the whole time it lasts', () => {
    let last = 0
    for (let age = 0.02; age < SHOCK_SECS(12); age += 0.04) {
      const r = ringAt(age, 12)!
      expect(r.radius).toBeGreaterThan(last)
      last = r.radius
    }
    expect(last).toBeGreaterThan(12 * 3)
  })
  it('fades to nothing and then is gone', () => {
    const span = SHOCK_SECS(12)
    expect(ringAt(0.02, 12)!.strength).toBeGreaterThan(ringAt(span * 0.6, 12)!.strength)
    expect(ringAt(span * 0.98, 12)!.strength).toBeLessThan(0.02)
    expect(ringAt(span + 0.01, 12)).toBeNull()
  })
  it('is stronger for a bigger blast, and never above one', () => {
    expect(ringAt(0.1, 16)!.strength).toBeGreaterThan(ringAt(0.1, 5)!.strength)
    expect(ringAt(0, 80)!.strength).toBeLessThanOrEqual(1)
  })
  it('leaves small pops alone', () => {
    expect(ringAt(0.05, 2.5)).toBeNull()
  })
})

describe('dipAt: the picture darkens after the flash and comes back', () => {
  it('is nothing at the instant of the blast and after a second and a half', () => {
    expect(dipAt(0, 14)).toBe(0)
    expect(dipAt(1.5, 14)).toBe(0)
  })
  it('is deepest a moment after the flash, and no more than a quarter', () => {
    const deepest = Math.max(...[0.1, 0.2, 0.3, 0.5, 0.9].map(a => dipAt(a, 14)))
    expect(deepest).toBe(dipAt(0.2, 14))
    expect(deepest).toBeGreaterThan(0.1)
    expect(dipAt(0.2, 60)).toBeLessThanOrEqual(0.25)
  })
  it('is deeper for a bigger blast', () => {
    expect(dipAt(0.2, 14)).toBeGreaterThan(dipAt(0.2, 5))
  })
})

describe('onScreen: where a ring lands in the picture', () => {
  // a camera at the origin looking down -z, 45 degrees up and down: focal length 1 / tan(22.5 deg)
  const focal = 1 / Math.tan(Math.PI / 8)
  it('puts a point straight ahead in the middle, sized by distance', () => {
    const s = onScreen({ x: 0, y: 0, z: -100, w: 100 }, 10, focal)!
    expect(s.x).toBeCloseTo(0.5)
    expect(s.y).toBeCloseTo(0.5)
    expect(s.radius).toBeCloseTo((10 * focal) / 100 / 2)
  })
  it('gives nothing for a point behind the camera', () => {
    expect(onScreen({ x: 0, y: 0, z: 100, w: -100 }, 10, focal)).toBeNull()
  })
})

import { rushAt } from '../src/client/scene/show/shock'

describe('rushAt: the picture streaks toward a shell in its last moment', () => {
  it('is nothing until six tenths of a second before it lands', () => {
    expect(rushAt(2)).toBe(0)
    expect(rushAt(0.6)).toBe(0)
  })
  it('builds to full as it lands, and stays in range', () => {
    expect(rushAt(0.3)).toBeGreaterThan(0)
    expect(rushAt(0.1)).toBeGreaterThan(rushAt(0.3))
    expect(rushAt(0)).toBe(1)
    expect(rushAt(-1)).toBe(1)
  })
})
