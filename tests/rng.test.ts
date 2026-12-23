import { describe, expect, it } from 'vitest'
import { makeRng } from '../src/shared/rng'

describe('rng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = makeRng(42), b = makeRng(42)
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next())
  })
  it('gives different sequences for different seeds', () => {
    expect(makeRng(1).next()).not.toBe(makeRng(2).next())
  })
  it('resumes from a saved state', () => {
    const a = makeRng(7)
    for (let i = 0; i < 10; i++) a.next()
    const b = makeRng(a.state())
    for (let i = 0; i < 100; i++) expect(b.next()).toBe(a.next())
  })
  it('keeps int inside its inclusive range', () => {
    const r = makeRng(3)
    const seen = new Set<number>()
    for (let i = 0; i < 10000; i++) {
      const v = r.int(1, 6)
      expect(v).toBeGreaterThanOrEqual(1)
      expect(v).toBeLessThanOrEqual(6)
      seen.add(v)
    }
    expect(seen.size).toBe(6)
  })
  it('keeps next in [0,1)', () => {
    const r = makeRng(9)
    for (let i = 0; i < 10000; i++) {
      const v = r.next()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })
})
