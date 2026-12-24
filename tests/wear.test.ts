import { describe, expect, it } from 'vitest'
import { damageStage, easeAngle, reverseOrForward, structStage, tossPath } from '../src/client/scene/wear'

describe('damage stages', () => {
  it('go up as the hull goes down', () => {
    expect([0, 0.2, 0.3, 0.55, 0.6, 0.8, 1].map(damageStage)).toEqual([0, 0, 1, 2, 2, 3, 3])
    expect([1, 0.7, 0.4, 0.1].map(structStage)).toEqual([0, 1, 2, 3])
  })
  it('treats a level that is not a number as undamaged', () => expect(damageStage(NaN)).toBe(0))
})

describe('easeAngle', () => {
  it('takes the short way round', () => {
    const a = easeAngle(3.1, -3.1, 0.5)
    expect(Math.cos(a)).toBeCloseTo(-1, 3)
  })
  it('arrives when the share is 1', () => expect(Math.sin(easeAngle(0.4, 2, 1))).toBeCloseTo(Math.sin(2)))
})

describe('reverseOrForward', () => {
  it('keeps the nose forward when driving ahead', () => expect(reverseOrForward(0.2, 0.5)).toBeCloseTo(0.5))
  it('backs up rather than spinning round', () => expect(Math.cos(reverseOrForward(0, Math.PI - 0.1) - -0.1)).toBeCloseTo(1))
})

describe('tossPath', () => {
  it('starts on the tank, rises, and ends on the ground where it was meant to', () => {
    const at = (t: number) => tossPath(t, 2, -1)
    expect(at(0)).toMatchObject({ along: 0, y: 2, done: false })
    expect(at(0.6).y).toBeGreaterThan(5)
    expect(at(9)).toMatchObject({ along: 1, y: -1, done: true })
  })
  it('never dips under the landing height once it is down', () => {
    for (let t = 1.3; t < 3; t += 0.05) expect(tossPath(t, 2, 0).y).toBeGreaterThanOrEqual(-1e-9)
  })
})
