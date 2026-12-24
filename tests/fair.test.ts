import { describe, expect, it } from 'vitest'
import { balanceTeams, fairness } from '../src/shared/fair'

type Seat = { id: string; points: number }

function sizes(teams: Record<string, 0 | 1>): [number, number] {
  const out: [number, number] = [0, 0]
  for (const id of Object.keys(teams)) out[teams[id]] += 1
  return out
}

function totals(seats: readonly Seat[], teams: Record<string, 0 | 1>): [number, number] {
  const out: [number, number] = [0, 0]
  for (const seat of seats) out[teams[seat.id]] += seat.points
  return out
}

describe('fairness', () => {
  it('calls no entries and one entry even', () => {
    expect(fairness([])).toBe('even')
    expect(fairness([1234])).toBe('even')
  })

  it('is even up to a spread of 150', () => {
    expect(fairness([1000, 1000])).toBe('even')
    expect(fairness([1000, 1150])).toBe('even')
    expect(fairness([1150, 1075, 1000])).toBe('even')
  })

  it('is leaning from a spread of 151 up to 350', () => {
    expect(fairness([1000, 1151])).toBe('leaning')
    expect(fairness([1350, 1000])).toBe('leaning')
  })

  it('is lopsided above a spread of 350', () => {
    expect(fairness([1000, 1351])).toBe('lopsided')
    expect(fairness([2000, 1200, 900])).toBe('lopsided')
  })

  it('uses the widest gap, not the neighbours', () => {
    expect(fairness([1000, 1100, 1200, 1300, 1400])).toBe('lopsided')
  })

  it('treats non-finite numbers as 0', () => {
    expect(fairness([NaN, 150])).toBe('even')
    expect(fairness([Infinity, 151])).toBe('leaning')
    expect(fairness([-Infinity, 351])).toBe('lopsided')
    expect(fairness([NaN, Infinity])).toBe('even')
  })
})

describe('balanceTeams', () => {
  it('returns an empty object for no players', () => {
    expect(balanceTeams([])).toEqual({})
  })

  it('puts a lone player on team 0', () => {
    expect(balanceTeams([{ id: 'a', points: 900 }])).toEqual({ a: 0 })
  })

  it('splits two players one each', () => {
    const teams = balanceTeams([
      { id: 'a', points: 1000 },
      { id: 'b', points: 1400 },
    ])
    expect(teams).toEqual({ a: 1, b: 0 })
  })

  it('splits six varied players 3 v 3 with close totals', () => {
    const seats: Seat[] = [
      { id: 'a', points: 1520 },
      { id: 'b', points: 980 },
      { id: 'c', points: 1210 },
      { id: 'd', points: 1340 },
      { id: 'e', points: 870 },
      { id: 'f', points: 1105 },
    ]
    const teams = balanceTeams(seats)
    expect(sizes(teams)).toEqual([3, 3])
    const [t0, t1] = totals(seats, teams)
    const largest = Math.max(...seats.map((s) => s.points))
    expect(Math.abs(t0 - t1)).toBeLessThanOrEqual(largest)
  })

  it('never lets one team run past half, even when points are top-heavy', () => {
    const seats: Seat[] = [
      { id: 'a', points: 5000 },
      { id: 'b', points: 100 },
      { id: 'c', points: 100 },
      { id: 'd', points: 100 },
      { id: 'e', points: 100 },
      { id: 'f', points: 100 },
    ]
    const teams = balanceTeams(seats)
    expect(sizes(teams)).toEqual([3, 3])
    expect(teams.a).toBe(0)
  })

  it('splits seven players 4 v 3', () => {
    const seats: Seat[] = [
      { id: 'a', points: 1500 },
      { id: 'b', points: 1400 },
      { id: 'c', points: 1300 },
      { id: 'd', points: 1200 },
      { id: 'e', points: 1100 },
      { id: 'f', points: 1000 },
      { id: 'g', points: 900 },
    ]
    const got = sizes(balanceTeams(seats))
    expect([...got].sort()).toEqual([3, 4])
  })

  it('keeps equal-points players within one and ignores input order', () => {
    const seats: Seat[] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, points: 1000 }))
    const teams = balanceTeams(seats)
    const [s0, s1] = sizes(teams)
    expect(Math.abs(s0 - s1)).toBeLessThanOrEqual(1)

    const shuffled = [seats[3], seats[0], seats[4], seats[2], seats[1]]
    expect(balanceTeams(shuffled)).toEqual(teams)
    expect(balanceTeams([...seats].reverse())).toEqual(teams)
  })

  it('gives the same answer for varied points in any order', () => {
    const seats: Seat[] = [
      { id: 'a', points: 1520 },
      { id: 'b', points: 980 },
      { id: 'c', points: 1210 },
      { id: 'd', points: 1210 },
      { id: 'e', points: 870 },
    ]
    const shuffled = [seats[4], seats[2], seats[0], seats[3], seats[1]]
    expect(balanceTeams(shuffled)).toEqual(balanceTeams(seats))
  })

  it('follows the stated order: highest first, ties by id, lower total gets the next', () => {
    const teams = balanceTeams([
      { id: 'd', points: 200 },
      { id: 'b', points: 400 },
      { id: 'a', points: 500 },
      { id: 'c', points: 300 },
    ])
    // a -> 0 (500/0), b -> 1 (500/400), c -> 1 (500/700), d -> 0 (700/700)
    expect(teams).toEqual({ a: 0, b: 1, c: 1, d: 0 })
  })

  it('maps every id to 0 or 1', () => {
    const seats: Seat[] = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((id, i) => ({
      id,
      points: 800 + i * 77,
    }))
    const teams = balanceTeams(seats)
    expect(Object.keys(teams).sort()).toEqual(seats.map((s) => s.id).sort())
    for (const id of Object.keys(teams)) expect([0, 1]).toContain(teams[id])
    expect(sizes(teams)).toEqual([4, 4])
  })

  it('counts non-finite points as 0', () => {
    const teams = balanceTeams([
      { id: 'a', points: NaN },
      { id: 'b', points: Infinity },
      { id: 'c', points: 500 },
      { id: 'd', points: 400 },
    ])
    // c -> 0, d -> 1, then a and b (both 0 points, by id): a -> 1 (400 < 500), b -> 0
    expect(teams).toEqual({ a: 1, b: 0, c: 0, d: 1 })
  })

  it('is not broken by an id of __proto__', () => {
    const teams = balanceTeams([
      { id: '__proto__', points: 1500 },
      { id: 'constructor', points: 1200 },
      { id: 'toString', points: 1100 },
      { id: 'plain', points: 1000 },
    ])
    expect(Object.keys(teams).sort()).toEqual(['__proto__', 'constructor', 'plain', 'toString'])
    expect(Object.getPrototypeOf(teams)).toBe(Object.prototype)
    expect(Object.getOwnPropertyDescriptor(teams, '__proto__')?.value).toBe(0)
    expect(teams.constructor).toBe(1)
    expect(sizes(teams)).toEqual([2, 2])
  })
})
