import { describe, expect, it } from 'vitest'
import { buzzAllowed, buzzPattern, rumbleFor } from '../src/client/haptics'

const KINDS = ['fire', 'hit', 'hurt', 'win'] as const
const total = (p: number[]) => p.reduce((a, n) => a + n, 0)

describe('the pattern for each kind of buzz', () => {
  it('is a short list of on and off times that starts and ends on', () => {
    for (const k of KINDS) {
      const p = buzzPattern(k)
      expect(p.length % 2).toBe(1)
      expect(p.every(n => Number.isInteger(n) && n > 0)).toBe(true)
      expect(total(p)).toBeLessThanOrEqual(600)
    }
  })
  it('is a tap for firing, heavier for being hit, and longest for a win', () => {
    expect(buzzPattern('fire')).toEqual([30])
    expect(total(buzzPattern('hurt'))).toBeGreaterThan(total(buzzPattern('hit')))
    expect(total(buzzPattern('win'))).toBeGreaterThan(total(buzzPattern('hurt')))
    expect(buzzPattern('win').length).toBeGreaterThan(1)
  })
  it('gives a pad one rumble as long as the whole pattern, stronger when it is your own tank', () => {
    for (const k of KINDS) {
      const r = rumbleFor(k)
      expect(r.duration).toBe(total(buzzPattern(k)))
      expect(r.strong).toBeGreaterThanOrEqual(0)
      expect(r.strong).toBeLessThanOrEqual(1)
      expect(r.weak).toBeGreaterThan(0)
      expect(r.weak).toBeLessThanOrEqual(1)
    }
    expect(rumbleFor('hurt').strong).toBeGreaterThan(rumbleFor('hit').strong)
  })
})

describe('whether to buzz at all', () => {
  it('is on until switched off, where the device can do it', () => {
    expect(buzzAllowed(null, false, true)).toBe(true)
    expect(buzzAllowed('on', false, true)).toBe(true)
    expect(buzzAllowed('off', false, true)).toBe(false)
  })
  it('never buzzes for someone who asked for less motion, or on a device that cannot', () => {
    expect(buzzAllowed('on', true, true)).toBe(false)
    expect(buzzAllowed(null, false, false)).toBe(false)
  })
})
