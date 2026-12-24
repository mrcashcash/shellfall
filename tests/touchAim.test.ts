import { describe, expect, it } from 'vitest'
import { ELEV_MAX, ELEV_MIN, POWER_MAX, POWER_MIN } from '../src/shared/constants'
import { DEAD_ZONE_PX, POWER_DRAG_PX, dragToAim, liftToElevation, nearTank } from '../src/client/touchAim'

// a camera looking along +x: screen-right is +z, screen-up (away from the camera) is +x
const cam = { rightX: 0, rightZ: 1, fwdX: 1, fwdZ: 0 }

describe('dragToAim', () => {
  it('ignores a drag inside the dead zone', () => {
    expect(dragToAim(0, 0, cam)).toBeNull()
    expect(dragToAim(DEAD_ZONE_PX - 1, 0, cam)).toBeNull()
  })
  it('aims where the finger goes: up the screen is away from the camera', () => {
    expect(dragToAim(0, -100, cam)!.heading).toBeCloseTo(0)
    expect(dragToAim(100, 0, cam)!.heading).toBeCloseTo(Math.PI / 2)
    expect(dragToAim(-100, 0, cam)!.heading).toBeCloseTo(-Math.PI / 2)
    expect(Math.abs(dragToAim(0, 100, cam)!.heading)).toBeCloseTo(Math.PI)
    expect(dragToAim(100, -100, cam)!.heading).toBeCloseTo(Math.PI / 4)
  })
  it('follows the camera when it looks another way', () => {
    // looking along +z: screen-right is -x
    const c = { rightX: -1, rightZ: 0, fwdX: 0, fwdZ: 1 }
    expect(dragToAim(0, -80, c)!.heading).toBeCloseTo(Math.PI / 2)
    expect(Math.abs(dragToAim(80, 0, c)!.heading)).toBeCloseTo(Math.PI)
  })
  it('prefers the true ground direction when one is given', () => {
    expect(dragToAim(100, 0, cam, { x: -3, z: 0 })!.heading).toBeCloseTo(Math.PI)
    // a ground delta too small to trust falls back to the screen direction
    expect(dragToAim(100, 0, cam, { x: 0, z: 0 })!.heading).toBeCloseTo(Math.PI / 2)
  })
  it('maps drag length to power', () => {
    const half = dragToAim(POWER_DRAG_PX / 2, 0, cam)!.power
    expect(half).toBeCloseTo((POWER_MIN + POWER_MAX) / 2)
    expect(dragToAim(0, -POWER_DRAG_PX, cam)!.power).toBeCloseTo(POWER_MAX)
    expect(dragToAim(0, -POWER_DRAG_PX * 3, cam)!.power).toBe(POWER_MAX)
    const small = dragToAim(DEAD_ZONE_PX, 0, cam)!.power
    expect(small).toBeGreaterThanOrEqual(POWER_MIN)
    expect(small).toBeLessThan(POWER_MIN + 10)
  })
})

describe('liftToElevation', () => {
  it('raises the gun one degree for every four pixels moved up', () => {
    expect(liftToElevation(40, -40)).toBeCloseTo(50)
    expect(liftToElevation(40, 20)).toBeCloseTo(35)
  })
  it('stays inside the allowed range', () => {
    expect(liftToElevation(80, -1000)).toBe(ELEV_MAX)
    expect(liftToElevation(10, 1000)).toBe(ELEV_MIN)
  })
})

describe('nearTank', () => {
  it('is true only close to the tank on screen', () => {
    expect(nearTank(100, 100, { x: 110, y: 90 })).toBe(true)
    expect(nearTank(100, 100, { x: 300, y: 100 })).toBe(false)
    expect(nearTank(100, 100, null)).toBe(false)
  })
})
