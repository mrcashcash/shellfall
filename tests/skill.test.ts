import { describe, expect, it } from 'vitest'
import { RD_MAX, RD_MIN, START, botSkill, pairWeight, rateMatch, rest, type Seat } from '../src/shared/skill'

const seat = (id: string, place: number, r = 1000, rd = 60, more: Partial<Seat> = {}): Seat => ({ id, place, skill: { r, rd }, ...more })

describe('the rating', () => {
  it('starts everyone level and fully unsure', () => {
    expect(START).toEqual({ r: 1000, rd: 350 })
    expect(RD_MAX).toBe(350)
    expect(RD_MIN).toBe(60)
  })
  it('moves two equal settled players apart by the same amount', () => {
    const out = rateMatch([seat('a', 1), seat('b', 2)])
    expect(out.a.r).toBeGreaterThan(1000)
    expect(Math.abs(out.a.r - 1000 - (1000 - out.b.r))).toBeLessThanOrEqual(1)
    expect(out.a.rd).toBeGreaterThanOrEqual(RD_MIN)
    expect(out.b.rd).toBeGreaterThanOrEqual(RD_MIN)
  })
  it('moves a newcomer a long way and a settled player only a little', () => {
    const out = rateMatch([seat('new', 1, 1000, 350), seat('vet', 2, 1600, 60)])
    expect(out.new.r - 1000).toBeGreaterThan(150)
    expect(1600 - out.vet.r).toBeLessThan(15)
    expect(1600 - out.vet.r).toBeGreaterThan(0)
  })
  it('pays more for beating a stronger player than a weaker one', () => {
    const strong = rateMatch([seat('a', 1, 1000, 100), seat('b', 2, 1300, 100)]).a.r
    const weak = rateMatch([seat('a', 1, 1000, 100), seat('b', 2, 700, 100)]).a.r
    expect(strong).toBeGreaterThan(weak)
  })
  it('never makes anyone less sure by playing, and never surer than the floor', () => {
    for (const rd of [60, 61, 120, 350]) {
      const out = rateMatch([seat('a', 1, 1000, rd), seat('b', 2, 1000, rd)])
      expect(out.a.rd).toBeLessThanOrEqual(rd)
      expect(out.a.rd).toBeGreaterThanOrEqual(RD_MIN)
    }
  })
  it('gives nothing for a tie between equals', () => {
    const out = rateMatch([seat('a', 1), seat('b', 1)])
    expect(out.a.r).toBe(1000)
    expect(out.b.r).toBe(1000)
  })
  it('in a crowd of equals the top gains, the bottom loses, the middle moves less, and it sums to about nothing', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    const out = rateMatch(ids.map((id, i) => seat(id, i + 1, 1000, 100)))
    expect(out.a.r).toBeGreaterThan(1000)
    expect(out.h.r).toBeLessThan(1000)
    expect(Math.abs(out.d.r - 1000)).toBeLessThan(out.a.r - 1000)
    expect(Math.abs(ids.reduce((s, id) => s + out[id].r - 1000, 0))).toBeLessThan(8)
  })
  it('does not let a full room move a winner far more than a duel would', () => {
    const duel = rateMatch([seat('a', 1, 1000, 100), seat('b', 2, 1000, 100)]).a.r - 1000
    const room = rateMatch(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => seat(id, i + 1, 1000, 100))).a.r - 1000
    expect(room).toBeGreaterThan(duel)
    expect(room).toBeLessThan(duel * 2)
  })
})

describe('how much one pairing counts', () => {
  it('is whole for a duel and shared out in a bigger match, which counts a little more in all', () => {
    expect(pairWeight(2, {}, 0)).toBe(1)
    expect(pairWeight(8, {}, 0)).toBeCloseTo(1.9 / 7, 10)
  })
  it('is halved against a bot, against someone who left, and for a pair that keeps meeting', () => {
    expect(pairWeight(2, { bot: 1 }, 0)).toBe(0.5)
    expect(pairWeight(2, { left: true }, 0)).toBe(0.5)
    expect(pairWeight(2, { bot: 2, left: true }, 0)).toBe(0.25)
    expect(pairWeight(2, {}, 2)).toBe(1)
    expect(pairWeight(2, {}, 3)).toBe(0.5)
    expect(pairWeight(2, {}, 6)).toBe(0.5)
    expect(pairWeight(2, {}, 7)).toBe(0.25)
  })
  it('makes a repeated meeting move the rating less', () => {
    const first = rateMatch([seat('a', 1), seat('b', 2)]).a.r
    const fourth = rateMatch([seat('a', 1), seat('b', 2)], () => 3).a.r
    expect(fourth).toBeLessThan(first)
    expect(fourth).toBeGreaterThan(1000)
  })
})

describe('teams, leavers and bots', () => {
  it('never compares teammates: the weakest scorer on the winning side still gains', () => {
    const out = rateMatch([seat('a', 1, 1000, 100, { team: 0 }), seat('b', 1, 1000, 100, { team: 0 }), seat('c', 2, 1000, 100, { team: 1 }), seat('d', 2, 1000, 100, { team: 1 })])
    expect(out.a.r).toBeGreaterThan(1000)
    expect(out.b.r).toBe(out.a.r)
    expect(out.c.r).toBeLessThan(1000)
  })
  it('puts someone who left below everyone who stayed, whatever their score said', () => {
    const out = rateMatch([seat('quit', 1, 1000, 100, { left: true }), seat('b', 2, 1000, 100), seat('c', 3, 1000, 100)])
    expect(out.quit.r).toBeLessThan(1000)
    expect(out.c.r).toBeGreaterThan(out.quit.r)
  })
  it('gives bots a fixed strength, never rates them, and pays almost nothing for beating a weak one', () => {
    expect(botSkill(1)).toEqual({ r: 800, rd: 0 })
    expect(botSkill(2)).toEqual({ r: 1000, rd: 0 })
    expect(botSkill(3)).toEqual({ r: 1200, rd: 0 })
    const out = rateMatch([seat('me', 1, 1600, 60), { id: 'bot', place: 2, skill: botSkill(1), bot: 1 }])
    expect(out.bot).toBeUndefined()
    expect(out.me.r - 1600).toBeLessThan(2)
    expect(out.me.r - 1600).toBeGreaterThanOrEqual(0)
    const lost = rateMatch([seat('me', 2, 1600, 60), { id: 'bot', place: 1, skill: botSkill(1), bot: 1 }])
    expect(1600 - lost.me.r).toBeGreaterThan(5)
  })
})

describe('bots met over and over', () => {
  it('count for less as the day goes on, under the one name every bot shares', () => {
    const play = (times: number) => rateMatch([seat('me', 1, 1000, 100), { id: 'bot7', place: 2, skill: botSkill(3), bot: 3 }], (a, b) => (a === 'me' && b === 'bot' ? times : 0)).me.r
    expect(play(3)).toBeLessThan(play(0))
    expect(play(7)).toBeLessThan(play(3))
    expect(play(7)).toBeGreaterThan(1000)
  })
})

describe('time away', () => {
  it('makes the system less sure, up to fully unsure after a year, and never changes the estimate', () => {
    expect(Math.abs(rest({ r: 1500, rd: 60 }, 365).rd - 350)).toBeLessThanOrEqual(1)
    expect(rest({ r: 1500, rd: 60 }, 365).r).toBe(1500)
    expect(rest({ r: 1500, rd: 60 }, 0)).toEqual({ r: 1500, rd: 60 })
    expect(rest({ r: 1500, rd: 60 }, 7).rd).toBeLessThan(80)
    expect(rest({ r: 1500, rd: 340 }, 5000).rd).toBe(350)
    expect(rest({ r: 1500, rd: 60 }, -3)).toEqual({ r: 1500, rd: 60 })
  })
})
