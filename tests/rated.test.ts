import { describe, expect, it } from 'vitest'
import { applyResult, migrate, profileRank, soften, type Book } from '../src/shared/rated'
import type { MatchResult, ResultPlayer } from '../src/shared/ranking'
import { rankPoints } from '../src/shared/tiers'

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 24, 12)
const seat = (id: string, place: number, more: Partial<ResultPlayer> = {}): ResultPlayer => ({ id, name: id, score: 100 - place, bot: 0, kills: 0, place, finished: true, ...more })
const result = (players: ResultPlayer[], more: Partial<MatchResult> = {}): MatchResult => ({ at: T0, mode: 'classic', map: 'hills', rounds: 3, ranked: true, players, ...more })
const book = (r = 1000, rd = 100, last = T0 - DAY, rated = 20, tier = ''): Book => ({ skill: { r, rd }, rated, last, tier })
const never = () => 0

describe('rating a finished match', () => {
  it('does nothing for a match that does not count', () => {
    expect(applyResult(result([seat('a', 1), seat('b', 2)], { ranked: false }), {}, never)).toEqual({})
  })
  it('rates the people and leaves the bots out', () => {
    const out = applyResult(result([seat('a', 1), seat('bot1', 2, { bot: 2 })]), { a: book() }, never)
    expect(Object.keys(out)).toEqual(['a'])
    expect(out.a.skill.r).toBeGreaterThan(1000)
    expect(out.a.note).toBe('bots')
  })
  it('starts a player it has never seen level and fully unsure', () => {
    const out = applyResult(result([seat('a', 1), seat('b', 2)]), {}, never)
    expect(out.a.before.points).toBe(300)
    expect(out.a.before.placed).toBe(false)
    expect(out.a.after.left).toBe(4)
    expect(out.a.skill.rd).toBeLessThan(350)
  })
  it('reports the change in rank points, which is what the player sees', () => {
    const out = applyResult(result([seat('a', 1), seat('b', 2)]), { a: book(), b: book() }, never)
    // measured from where they stood as the match began, a day's doubt included
    expect(out.a.delta).toBe(rankPoints(out.a.skill) - out.a.before.points)
    expect(out.a.delta).toBeGreaterThan(0)
    expect(out.b.delta).toBeLessThan(0)
    expect(out.a.note).toBe(null)
  })
  it('is less sure of someone who has been away, before it rates them', () => {
    const fresh = applyResult(result([seat('a', 1), seat('b', 2)]), { a: book(1000, 60), b: book(1000, 60) }, never).a
    const back = applyResult(result([seat('a', 1), seat('b', 2)]), { a: book(1000, 60, T0 - 200 * DAY), b: book(1000, 60) }, never).a
    expect(back.skill.rd).toBeGreaterThan(fresh.skill.rd)
    expect(back.skill.r).toBeGreaterThan(fresh.skill.r)
  })
  it('never charges a win for the time someone was away', () => {
    for (const days of [7, 200]) {
      const out = applyResult(result([seat('a', 1), seat('b', 2)]), { a: book(1200, 60, T0 - days * DAY), b: book(1200, 60) }, never).a
      expect(out.delta, `${days} days`).toBeGreaterThan(0)
      expect(out.before.points).toBeLessThan(1080)
    }
    const bot = applyResult(result([seat('a', 1), seat('bot1', 2, { bot: 3 })]), { a: book(1200, 60, T0 - 200 * DAY) }, never).a
    expect(bot.delta).toBeGreaterThan(0)
  })
  it('gives no table win for a draw, nor for beating the same person over and over', () => {
    const books = { a: book(), b: book(), c: book(), d: book() }
    const level = applyResult(result([seat('a', 1), seat('b', 1)]), books, never)
    expect([level.a.win, level.b.win]).toEqual([false, false])
    const sides = applyResult(result([seat('a', 1, { team: 0 }), seat('b', 1, { team: 1 })]), books, never)
    expect(sides.a.win).toBe(false)
    expect(applyResult(result([seat('a', 1), seat('b', 2)]), books, () => 2).a.win).toBe(true)
    expect(applyResult(result([seat('a', 1), seat('b', 2)]), books, () => 3).a.win).toBe(false)
    // someone new in the room still makes it a win
    expect(applyResult(result([seat('a', 1), seat('b', 2), seat('c', 3)]), books, (_x, y) => (y === 'b' ? 5 : 0)).a.win).toBe(true)
    // a person who walked out was beaten
    expect(applyResult(result([seat('a', 1), seat('b', 1, { finished: false })]), books, never).a.win).toBe(true)
  })
  it('counts a pair that keeps meeting for less, and says so', () => {
    const books = { a: book(), b: book() }
    const first = applyResult(result([seat('a', 1), seat('b', 2)]), books, never).a
    const fourth = applyResult(result([seat('a', 1), seat('b', 2)]), books, () => 3).a
    expect(fourth.note).toBe('repeat')
    expect(fourth.skill.r - 1000).toBeLessThan(first.skill.r - 1000)
  })
  it('puts a leaver last and tells the others their win counted for less', () => {
    const out = applyResult(result([seat('quit', 1, { finished: false }), seat('b', 2)]), { quit: book(), b: book() }, never)
    expect(out.quit.delta).toBeLessThan(0)
    expect(out.b.delta).toBeGreaterThan(0)
    expect(out.b.note).toBe('left')
    expect(out.quit.note).toBe(null)
  })
  it('compares sides, not teammates, in a team match', () => {
    const out = applyResult(result([seat('a', 1, { team: 0 }), seat('b', 1, { team: 0 }), seat('c', 2, { team: 1 }), seat('d', 2, { team: 1 })]), { a: book(), b: book(), c: book(), d: book() }, never)
    expect(out.a.delta).toBeGreaterThan(0)
    expect(out.b.delta).toBe(out.a.delta)
    expect(out.c.delta).toBeLessThan(0)
  })
  it('keeps the tier a player held through a small dip, and counts the match toward placement', () => {
    const out = applyResult(result([seat('a', 2), seat('b', 1)]), { a: book(925, 60, T0 - DAY, 30, 'captain'), b: book(925, 60) }, never)
    expect(out.a.before.tier).toBe('captain')
    expect(out.a.after.points).toBeLessThan(800)
    expect(out.a.after.tier).toBe('captain')
  })
  it('counts a win for the tables only when another person was beaten', () => {
    const alone = applyResult(result([seat('a', 1), seat('bot1', 2, { bot: 1 })]), { a: book() }, never)
    expect(alone.a.win).toBe(false)
    const two = applyResult(result([seat('a', 1), seat('b', 2), seat('bot1', 3, { bot: 1 })]), { a: book(), b: book() }, never)
    expect(two.a.win).toBe(true)
    expect(two.b.win).toBe(false)
    // sharing a side with the only other person is not beating anyone
    const side = applyResult(result([seat('a', 1, { team: 0 }), seat('b', 1, { team: 0 }), seat('bot1', 2, { bot: 1, team: 1 })]), { a: book(), b: book() }, never)
    expect(side.a.win).toBe(false)
  })
  it('says a match against bots counted for less once there have been a few today', () => {
    const out = applyResult(result([seat('a', 1), seat('bot1', 2, { bot: 2 })]), { a: book() }, (_a, b) => (b === 'bot' ? 3 : 0))
    expect(out.a.note).toBe('repeat')
  })
  it('ignores ids that are not safe to use as keys', () => {
    const out = applyResult(result([seat('__proto__', 1), seat('b', 2)]), {}, never)
    expect(Object.keys(out).sort()).toEqual(['__proto__', 'b'])
    expect(({} as Record<string, unknown>).skill).toBeUndefined()
  })
})

describe('moving over from the old ratings', () => {
  it('keeps the number and is surer of those who have played more', () => {
    expect(migrate(1200, 0)).toEqual({ r: 1200, rd: 350 })
    expect(migrate(1200, 5)).toEqual({ r: 1200, rd: 200 })
    expect(migrate(1200, 20)).toEqual({ r: 1200, rd: 60 })
    expect(migrate(Number.NaN, -4)).toEqual({ r: 1000, rd: 350 })
  })
})

describe('a new season', () => {
  it('makes everyone a little less sure and leaves the estimate alone', () => {
    expect(soften({ r: 1500, rd: 60 })).toEqual({ r: 1500, rd: 88.5 })
    expect(soften({ r: 700, rd: 340 })).toEqual({ r: 700, rd: 346.2 })
    expect(soften({ r: 700, rd: 349 })).toEqual({ r: 700, rd: 350 })
    // a settled player gives up well under a division of rank points to it
    expect(2 * (soften({ r: 1500, rd: 60 }).rd - 60)).toBeLessThan(60)
  })
})

describe('what a profile shows', () => {
  const row = { rating: 1000, rd: 60, ranked: 12, tier: 'captain' }
  it('gives the rank, whether it is settled, and the history oldest first', () => {
    const p = profileRank(row, [{ at: 3, points: 880, delta: 9 }, { at: 2, points: 871, delta: -4 }, { at: 1, points: 875, delta: 12 }])
    expect(p.rank).toMatchObject({ tier: 'captain', division: 2, points: 880, placed: true })
    expect(p.sure).toBe(true)
    expect(p.history.map(h => h.at)).toEqual([1, 2, 3])
    expect(profileRank({ ...row, rd: 200 }, []).sure).toBe(false)
    expect(profileRank({ ...row, rd: 200 }, []).history).toEqual([])
    expect(p.rated).toBe(12)
  })
  it('says how far it is to the next step up, and what that step is', () => {
    expect(profileRank(row, []).next).toEqual({ points: 54, tier: 'captain', division: 1 })
    expect(profileRank({ ...row, rating: 1110 }, []).next).toEqual({ points: 10, tier: 'major', division: 3 })
    expect(profileRank({ ...row, rating: 2000 }, []).next).toBeNull()
  })
  it('copes with a row that was never rated', () => {
    const p = profileRank({ rating: 1000, rd: 350, ranked: 0, tier: '' }, [])
    expect(p.rank).toMatchObject({ placed: false, left: 5, points: 300 })
  })
})
