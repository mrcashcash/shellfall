import { describe, expect, it } from 'vitest'
import { MAPS } from '../src/shared/match'
import { mapSketch } from '../src/shared/mapSketch'

describe('the small picture of a map', () => {
  it('is always the same picture of the same map', () => {
    expect([...mapSketch('hills', 24)]).toEqual([...mapSketch('hills', 24)])
  })
  it('has one height for every square', () => {
    expect(mapSketch('canyon', 20)).toHaveLength(400)
  })
  it('differs from map to map', () => {
    const all = MAPS.map(id => mapSketch(id, 16).join(','))
    expect(new Set(all).size).toBe(MAPS.length)
  })
  it('shows sea as nothing and land as something', () => {
    const isles = mapSketch('islands', 32)
    expect(isles.filter(b => b === 0).length).toBeGreaterThan(32)
    expect(isles.some(b => b > 0)).toBe(true)
  })
  it('makes no picture of a size that is not a size', () => {
    expect(mapSketch('hills', 0)).toHaveLength(0)
    expect(mapSketch('hills', NaN)).toHaveLength(0)
  })
})
