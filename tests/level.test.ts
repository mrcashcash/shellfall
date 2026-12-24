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

import { gainsOf, metIn, startXp } from '../src/shared/level'
import type { MatchResult } from '../src/shared/ranking'

const A = 'a'.repeat(16), B = 'b'.repeat(16), C = 'c'.repeat(16)
const pl = (id: string, place: number, score: number, kills = 0, bot = 0, finished = true) => ({ id, name: id.slice(0, 3), place, score, kills, bot, finished })
const res = (players: ReturnType<typeof pl>[], mode = 'classic'): MatchResult => ({ at: 1, mode, map: 'hills', rounds: 3, ranked: false, players })

describe('what a finished match gives each person', () => {
  it('gives every person their share and bots nothing', () => {
    expect(gainsOf(res([pl(A, 1, 300, 2), pl(B, 2, 0), pl('bot1', 3, 50, 0, 2)]))).toEqual([{ id: A, xp: 160 }, { id: B, xp: 40 }])
  })
  it('halves it for a person who met only bots', () => {
    expect(gainsOf(res([pl(A, 1, 100, 1), pl('bot1', 2, 0, 0, 1)]))).toEqual([{ id: A, xp: 62 }])
  })
  it('gives nothing to someone who left before the end', () => {
    expect(gainsOf(res([pl(A, 1, 300, 2, 0, false), pl(B, 2, 0)]))).toEqual([{ id: B, xp: 40 }])
  })
  it('gives nothing on the range, where there is nobody to beat', () => {
    expect(gainsOf(res([pl(A, 1, 900)], 'range'))).toEqual([])
  })
  it('passes over an id that is not a player id, and does not count it as a person met', () => {
    expect(gainsOf(res([pl('nope', 1, 300), pl(B, 2, 0)]))).toEqual([{ id: B, xp: 20 }])
  })
})

describe('who met whom', () => {
  it('lists each pair of people both ways, with the other one\'s name, and no bots', () => {
    expect(metIn(res([pl(A, 1, 1), pl(B, 2, 0), pl('bot1', 3, 0, 0, 1)]))).toEqual([{ id: A, other: B, name: 'bbb' }, { id: B, other: A, name: 'aaa' }])
  })
  it('is empty for one person alone', () => {
    expect(metIn(res([pl(A, 1, 1), pl('bot1', 2, 0, 0, 1)]))).toEqual([])
  })
  it('counts three people as six meetings', () => {
    expect(metIn(res([pl(A, 1, 1), pl(B, 2, 0), pl(C, 3, 0)]))).toHaveLength(6)
  })
})

describe('where someone with a record from before levels starts', () => {
  it('is what their matches would have paid at the least', () => {
    expect(startXp(10, 4)).toBe(640)
    expect(startXp(0, 0)).toBe(0)
    expect(startXp(NaN, -3)).toBe(0)
  })
})

import { levelShare } from '../src/shared/level'

describe('how full the level bar is', () => {
  it('is the share of the level done, in whole hundredths', () => {
    expect(levelShare(0)).toBe(0)
    expect(levelShare(50)).toBe(50)
    expect(levelShare(100)).toBe(0)
    expect(levelShare(200)).toBe(50)
  })
  it('is full at the top level', () => {
    expect(levelShare(1e9)).toBe(100)
  })
})
