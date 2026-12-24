import { describe, expect, it } from 'vitest'
import { SYSTEM, apply, createMatch, type Match } from '../src/shared/match'
import { fairPoints, seatPoints } from '../src/client/ranks'
import type { Rank } from '../src/shared/tiers'

const T0 = Date.UTC(2026, 11, 24, 12)

/** a room of people, the first of them its host, with teams on unless told otherwise */
function room(ids: string[], teams = true): Match {
  const m = createMatch('ABCDE', 9)
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: 'N' + id }, T0)
  if (teams) apply(m, ids[0], { a: 'config', config: { teams: true } }, T0)
  return m
}
const sidesOf = (m: Match) => Object.fromEntries(m.players.map(p => [p.id, p.team]))
const refused = (fx: unknown[]) => (fx as { e: string; why?: string }[]).length === 1 && (fx as { e: string }[])[0].e === 'reject'

describe('the host sets the sides', () => {
  it('puts each listed player on the side given, and tells the room', () => {
    const m = room(['a', 'b', 'c', 'd'])
    const fx = apply(m, 'a', { a: 'sides', sides: { a: 1, b: 1, c: 0, d: 0 } }, T0)
    expect(fx).toEqual([{ e: 'state' }])
    expect(sidesOf(m)).toEqual({ a: 1, b: 1, c: 0, d: 0 })
  })
  it('moves bots too', () => {
    const m = room(['a', 'b'])
    apply(m, 'a', { a: 'addBot', skill: 2 }, T0)
    const bot = m.players[2].id
    expect(refused(apply(m, 'a', { a: 'sides', sides: { a: 0, b: 0, [bot]: 1 } }, T0))).toBe(false)
    expect(sidesOf(m)).toEqual({ a: 0, b: 0, [bot]: 1 })
  })
  it('leaves players who are not listed where they were', () => {
    const m = room(['a', 'b', 'c', 'd'])
    const before = sidesOf(m)
    apply(m, 'a', { a: 'sides', sides: { b: before.b === 0 ? 1 : 0 } }, T0)
    expect(sidesOf(m)).toEqual({ ...before, b: before.b === 0 ? 1 : 0 })
  })
  it('refuses anyone but the host', () => {
    const m = room(['a', 'b', 'c'])
    const before = sidesOf(m)
    expect(refused(apply(m, 'b', { a: 'sides', sides: { a: 1, b: 0, c: 0 } }, T0))).toBe(true)
    expect(refused(apply(m, 'stranger', { a: 'sides', sides: { a: 1, b: 0, c: 0 } }, T0))).toBe(true)
    expect(sidesOf(m)).toEqual(before)
  })
  it('refuses once the match is under way', () => {
    const m = room(['a', 'b', 'c'])
    apply(m, 'a', { a: 'start' }, T0)
    expect(m.phase).not.toBe('lobby')
    const before = sidesOf(m)
    expect(refused(apply(m, 'a', { a: 'sides', sides: { a: 1, b: 0, c: 0 } }, T0))).toBe(true)
    expect(sidesOf(m)).toEqual(before)
  })
  it('refuses when the match has no teams', () => {
    const m = room(['a', 'b', 'c'], false)
    expect(refused(apply(m, 'a', { a: 'sides', sides: { a: 1, b: 0, c: 0 } }, T0))).toBe(true)
    expect(m.players.every(p => p.team === undefined)).toBe(true)
  })
  it('refuses an id that is not in the room, and a side that is not 0 or 1', () => {
    const m = room(['a', 'b', 'c'])
    const before = sidesOf(m)
    const bad: unknown[] = [{ a: 0, nobody: 1 }, { a: 0, b: 2 }, { a: 0, b: -1 }, { a: 0, b: 0.5 }, { a: 0, b: '1' }, { a: 0, b: null }, { a: 0, b: true }, null, 'ab', [0, 1], 7]
    for (const sides of bad) {
      expect(refused(apply(m, 'a', { a: 'sides', sides: sides as Record<string, number> }, T0)), JSON.stringify(sides)).toBe(true)
      expect(sidesOf(m)).toEqual(before)
    }
  })
  it('is not fooled by the names every object has', () => {
    const m = room(['a', 'b', 'c'])
    const sides = JSON.parse('{"a":0,"b":1,"__proto__":1,"constructor":0}') as Record<string, number>
    expect(refused(apply(m, 'a', { a: 'sides', sides }, T0))).toBe(true)
  })
  it('refuses to leave a side with nobody on it', () => {
    const m = room(['a', 'b', 'c'])
    const before = sidesOf(m)
    expect(refused(apply(m, 'a', { a: 'sides', sides: { a: 0, b: 0, c: 0 } }, T0))).toBe(true)
    expect(refused(apply(m, 'a', { a: 'sides', sides: { a: 1, b: 1, c: 1 } }, T0))).toBe(true)
    // one move is enough to empty a side when the rest are already across
    const lone = m.players.filter(p => p.team === 1)
    if (lone.length === 1) expect(refused(apply(m, 'a', { a: 'sides', sides: { [lone[0].id]: 0 } }, T0))).toBe(true)
    expect(sidesOf(m)).toEqual(before)
  })
  it('is not for a tournament duel', () => {
    const m = room(['a', 'b', 'c'])
    m.config.tournament = { code: 'CUP', round: 0, slot: 0 }
    expect(refused(apply(m, 'a', { a: 'sides', sides: { a: 1, b: 0, c: 0 } }, T0))).toBe(true)
  })
})

const rank = (points: number, placed = true): Rank => ({ tier: 'captain', division: 2, points, into: 0, span: 67, placed, left: placed ? 0 : 3 })

describe('how strong a seat is taken to be', () => {
  it('gives a bot the fixed strength of its level', () => {
    expect([1, 2, 3].map(bot => seatPoints({ bot }, undefined))).toEqual([440, 880, 1080])
    // a rank is never looked at for a bot
    expect(seatPoints({ bot: 2 }, rank(1300))).toBe(880)
  })
  it('gives a ranked person their points, and anyone unknown or still in placement 300', () => {
    expect(seatPoints({ bot: 0 }, rank(912))).toBe(912)
    expect(seatPoints({ bot: 0 }, undefined)).toBe(300)
    expect(seatPoints({ bot: 0 }, rank(912, false))).toBe(300)
  })
})

describe('what the fairness of a room is judged on', () => {
  const ranks = { a: rank(1000), b: rank(600) }
  const seat = (id: string, bot: 0 | 1 | 2 | 3 = 0, team?: 0 | 1) => ({ id, bot, team })
  it('is each player in a match without teams', () => {
    expect(fairPoints([seat('a'), seat('b'), seat('c'), seat('bot1', 3)], ranks, false)).toEqual([1000, 600, 300, 1080])
  })
  it('is the average of each side in a team match', () => {
    expect(fairPoints([seat('a', 0, 0), seat('b', 0, 0), seat('c', 0, 1), seat('bot1', 3, 1), seat('bot2', 1, 1)], ranks, true)).toEqual([800, (300 + 1080 + 440) / 3])
  })
  it('counts an empty side as nothing, so a one-sided room reads as uneven', () => {
    expect(fairPoints([seat('a', 0, 0), seat('b', 0, 0)], ranks, true)).toEqual([800, 0])
  })
})
