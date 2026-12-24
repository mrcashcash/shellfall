import { describe, expect, it } from 'vitest'
import { PALETTE } from '../src/shared/match'
import { FRIENDLY, colourOf, lightAndBlue, shownColour, teamColour } from '../src/shared/palette'

/** Red-green colour blindness leaves two things to tell colours by: how light, and how blue or yellow. */
const apart = (a: number, b: number): boolean => {
  const [la, ba] = lightAndBlue(a), [lb, bb] = lightAndBlue(b)
  return Math.abs(la - lb) >= 15 || Math.abs(ba - bb) >= 25
}

describe('player colours', () => {
  it('are the usual ones unless the friendly set is asked for', () => {
    PALETTE.forEach((c, i) => expect(colourOf(i, false)).toBe(c))
    expect(colourOf(PALETTE.length, false)).toBe(PALETTE[0])
  })
  it('has a friendly colour for every seat', () => {
    expect(FRIENDLY.length).toBe(PALETTE.length)
    expect(new Set(FRIENDLY).size).toBe(FRIENDLY.length)
    expect(colourOf(2, true)).toBe(FRIENDLY[2])
  })
  it('keeps every pair of friendly colours clearly apart without red against green', () => {
    for (let i = 0; i < FRIENDLY.length; i++) for (let j = i + 1; j < FRIENDLY.length; j++) {
      expect(apart(FRIENDLY[i], FRIENDLY[j]), `${i} and ${j}`).toBe(true)
    }
  })
  it('swaps a colour the server sent for its friendly one, and leaves a colour it does not know', () => {
    expect(shownColour(PALETTE[3], false)).toBe(PALETTE[3])
    expect(shownColour(PALETTE[3], true)).toBe(FRIENDLY[3])
    expect(shownColour(0x123456, true)).toBe(0x123456)
  })
})

describe('team colours', () => {
  it('has no colour too dark to read on dark ground or a dark panel', () => {
    for (const c of FRIENDLY) expect(lightAndBlue(c)[0], c.toString(16)).toBeGreaterThan(30)
  })
  it('are today\'s two unless the friendly set is asked for', () => {
    expect(teamColour(0, false)).toBe(0xffc857)
    expect(teamColour(1, false)).toBe(0x7fd6ff)
  })
  it('are clearly apart in the friendly set', () => {
    expect(apart(teamColour(0, true), teamColour(1, true))).toBe(true)
  })
})

describe('measuring a colour', () => {
  it('puts white light and black dark, yellow one way and blue the other', () => {
    expect(lightAndBlue(0xffffff)[0]).toBeGreaterThan(99)
    expect(lightAndBlue(0x000000)[0]).toBeLessThan(1)
    expect(lightAndBlue(0xffff00)[1]).toBeGreaterThan(60)
    expect(lightAndBlue(0x0000ff)[1]).toBeLessThan(-60)
  })
})
