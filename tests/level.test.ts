import { describe, expect, it } from 'vitest'
import { MAX_LEVEL, levelOf, xpFor } from '../src/shared/level'

describe('experience for one match', () => {
  it('pays for finishing, for winning, for kills and for score', () => {
    expect(xpFor({ place: 1, players: 4, kills: 2, score: 300, rivals: 'people', finished: true })).toBe(160)
  })
  it('never pays less than the finishing sum, however bad the score', () => {
    expect(xpFor({ place: 3, players: 4, kills: 0, score: -90, rivals: 'people', finished: true })).toBe(40)
  })
  it('caps what score can add, and halves a match against bots only', () => {
    expect(xpFor({ place: 1, players: 2, kills: 1, score: 2000, rivals: 'bots', finished: true })).toBe(87)
  })
  it('pays nothing to a player who left before the end', () => {
    expect(xpFor({ place: 1, players: 2, kills: 5, score: 900, rivals: 'people', finished: false })).toBe(0)
  })
  it('takes figures that are not numbers as none', () => {
    expect(xpFor({ place: 2, players: 2, kills: NaN, score: Infinity, rivals: 'people', finished: true })).toBe(40)
  })
})

describe('levels', () => {
  it('starts at level 1 with 100 to go', () => {
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 100 })
    expect(levelOf(99)).toEqual({ level: 1, into: 99, need: 100 })
  })
  it('asks 100 more for each level than the one before', () => {
    expect(levelOf(100)).toEqual({ level: 2, into: 0, need: 200 })
    expect(levelOf(599)).toEqual({ level: 3, into: 299, need: 300 })
    expect(levelOf(600).level).toBe(4)
  })
  it('stops at the top level', () => {
    expect(MAX_LEVEL).toBe(50)
    expect(levelOf(1e9)).toEqual({ level: 50, into: 0, need: 0 })
  })
  it('takes less than nothing, or nonsense, as nothing', () => {
    expect(levelOf(-5).level).toBe(1)
    expect(levelOf(NaN)).toEqual({ level: 1, into: 0, need: 100 })
  })
})
