import { describe, expect, it } from 'vitest'
import { arcShare } from '../src/shared/weapons'

describe('the longer arc on a new player\'s first shots', () => {
  it('shows three times the usual arc on the very first shot', () => {
    expect(arcShare(0, 0)).toBeCloseTo(0.45)
  })
  it('shortens by a tenth a shot, down to the usual arc by the fourth', () => {
    expect(arcShare(0, 1)).toBeCloseTo(0.35)
    expect(arcShare(0, 2)).toBeCloseTo(0.25)
    expect(arcShare(0, 3)).toBeCloseTo(0.15)
    expect(arcShare(0, 40)).toBeCloseTo(0.15)
  })
  it('leaves a player who has finished a match before with the usual arc', () => {
    expect(arcShare(0)).toBeCloseTo(0.15)
    expect(arcShare(2)).toBeCloseTo(0.35)
  })
  it('gives whichever is longer, the aid or the rangefinder', () => {
    expect(arcShare(1, 0)).toBeCloseTo(0.45)
    expect(arcShare(3, 2)).toBeCloseTo(0.45)
    expect(arcShare(2, 3)).toBeCloseTo(0.35)
  })
  it('takes a shot count that is not a number as no aid', () => {
    expect(arcShare(0, NaN)).toBeCloseTo(0.15)
  })
})
