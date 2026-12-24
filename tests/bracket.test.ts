import { describe, expect, it } from 'vitest'
import { champion, duelOf, makeBracket, report, type Bracket } from '../src/shared/bracket'
import { makeRng } from '../src/shared/rng'

const ids = (n: number) => Array.from({ length: n }, (_, i) => 'p' + (i + 1))
const names = (b: Bracket, round: number) => b.rounds[round].map(d => [d.a, d.b])

describe('tournament brackets', () => {
  it('pairs eight players into four duels, then two, then a final', () => {
    const b = makeBracket(ids(8), makeRng(1))
    expect(b.rounds.map(r => r.length)).toEqual([4, 2, 1])
    expect(new Set(b.rounds[0].flatMap(d => [d.a, d.b]))).toEqual(new Set(ids(8)))
    expect(names(b, 1)).toEqual([[null, null], [null, null]])
  })
  it('shuffles who meets whom', () => {
    const one = JSON.stringify(makeBracket(ids(8), makeRng(1)).rounds[0]), two = JSON.stringify(makeBracket(ids(8), makeRng(2)).rounds[0])
    expect(one).not.toBe(two)
  })
  it('gives byes when the field is short, never two byes in one duel', () => {
    const b = makeBracket(ids(5), makeRng(3))
    expect(b.rounds[0].length).toBe(4)
    for (const d of b.rounds[0]) expect(d.a).not.toBeNull()
    const byes = b.rounds[0].filter(d => d.b === null)
    expect(byes.length).toBe(3)
    // a bye is already won, and its player is waiting in the next round
    for (const d of byes) expect(d.winner).toBe(d.a)
    expect(b.rounds[1].flatMap(d => [d.a, d.b]).filter(Boolean).length).toBe(3)
  })
  it('moves a winner on to the right place in the next round', () => {
    const b = makeBracket(ids(4), makeRng(4))
    const [first, second] = b.rounds[0]
    expect(report(b, 0, 0, first.b!)).toBe(true)
    expect(b.rounds[1][0].a).toBe(first.b)
    expect(report(b, 0, 1, second.a!)).toBe(true)
    expect(b.rounds[1][0].b).toBe(second.a)
    expect(champion(b)).toBeNull()
    report(b, 1, 0, second.a!)
    expect(champion(b)).toBe(second.a)
  })
  it('refuses a winner who is not in that duel, a duel already decided, and one not yet full', () => {
    const b = makeBracket(ids(4), makeRng(4))
    expect(report(b, 0, 0, 'nobody')).toBe(false)
    expect(report(b, 1, 0, b.rounds[0][0].a!)).toBe(false)
    report(b, 0, 0, b.rounds[0][0].a!)
    expect(report(b, 0, 0, b.rounds[0][0].b!)).toBe(false)
    expect(report(b, 5, 0, 'p1')).toBe(false)
  })
  it('finds the duel a player has to play next', () => {
    const b = makeBracket(ids(4), makeRng(4))
    const d = b.rounds[0][1]
    expect(duelOf(b, d.a!)).toEqual({ round: 0, slot: 1 })
    report(b, 0, 1, d.a!)
    // waiting for the other semi-final: nothing to play yet, and the loser is out
    expect(duelOf(b, d.a!)).toBeNull()
    expect(duelOf(b, d.b!)).toBeNull()
    report(b, 0, 0, b.rounds[0][0].a!)
    expect(duelOf(b, d.a!)).toEqual({ round: 1, slot: 0 })
  })
  it('takes two to sixteen players', () => {
    expect(makeBracket(ids(2), makeRng(1)).rounds.length).toBe(1)
    expect(makeBracket(ids(16), makeRng(1)).rounds.map(r => r.length)).toEqual([8, 4, 2, 1])
    expect(() => makeBracket(ids(1), makeRng(1))).toThrow()
    expect(() => makeBracket(ids(17), makeRng(1))).toThrow()
  })
})
