import { describe, expect, it } from 'vitest'
import { STEPS, stepDone, type Snap } from '../src/shared/tutorial'

const at: Snap = { heading: 90, elevation: 45, power: 50, fired: 0 }

describe('tutorial', () => {
  it('walks through turning, raising, power, wind, firing and correcting, in that order', () => {
    expect(STEPS.map(s => s.id)).toEqual(['turn', 'raise', 'power', 'wind', 'fire', 'adjust'])
  })
  it('finishes a step only when the player does that very thing', () => {
    expect(stepDone('turn', at, { ...at, heading: 104 })).toBe(true)
    expect(stepDone('turn', at, { ...at, elevation: 70, power: 90 })).toBe(false)
    expect(stepDone('raise', at, { ...at, elevation: 49 })).toBe(true)
    expect(stepDone('raise', at, { ...at, heading: 200 })).toBe(false)
    expect(stepDone('power', at, { ...at, power: 57 })).toBe(true)
    expect(stepDone('power', at, { ...at, power: 52 })).toBe(false)
    expect(stepDone('fire', at, { ...at, fired: 1 })).toBe(true)
    expect(stepDone('fire', at, { ...at, heading: 10 })).toBe(false)
  })
  it('counts a turn across north as a small turn, not a full circle', () => {
    expect(stepDone('turn', { ...at, heading: 358 }, { ...at, heading: 3 })).toBe(false)
    expect(stepDone('turn', { ...at, heading: 355 }, { ...at, heading: 8 })).toBe(true)
  })
  it('wants a changed aim and a second shot for the correction', () => {
    expect(stepDone('adjust', { ...at, fired: 1 }, { ...at, fired: 2 })).toBe(false)
    expect(stepDone('adjust', { ...at, fired: 1 }, { ...at, power: 58, fired: 2 })).toBe(true)
  })
  it('leaves reading the wind to the player: only they can say they have looked', () => {
    expect(stepDone('wind', at, { ...at, heading: 0, elevation: 80, power: 100, fired: 9 })).toBe(false)
    expect(STEPS.find(s => s.id === 'wind')!.manual).toBe(true)
  })
})
