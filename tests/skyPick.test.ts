import { describe, expect, it } from 'vitest'
import { skyFor } from '../src/client/scene/sky/pick'

describe('skyFor: which sky a round is played under', () => {
  it('gives rain and storm the storm sky, and fog the fog', () => {
    expect(skyFor('ABCDE', 0, 'rain')).toBe(3)
    expect(skyFor('ABCDE', 2, 'storm')).toBe(3)
    expect(skyFor('ABCDE', 1, 'fog')).toBe(5)
  })
  it('walks a clear match through every clear sky, snow and red dawn among them', () => {
    const seen = new Set<number>()
    for (let round = 0; round < 6; round++) seen.add(skyFor('ABCDE', round, 'clear'))
    expect([...seen].sort()).toEqual([0, 1, 2, 4, 6, 7])
  })
  it('gives the same round of the same room the same sky', () => {
    expect(skyFor('QWERT', 3, 'clear')).toBe(skyFor('QWERT', 3, 'clear'))
  })
  it('copes with a room that has no code', () => {
    expect([0, 1, 2, 4, 6, 7]).toContain(skyFor('', 0, 'clear'))
  })
})
