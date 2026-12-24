import { afterEach, describe, expect, it, vi } from 'vitest'
import { GEARS, PAINTS, TOPS, noteRank, readCounters, unlocked } from '../src/client/looks'
import { SYSTEM, apply, createMatch, type Action, type Match } from '../src/shared/match'

const T0 = 1_000_000
function lobby(...ids: string[]): Match {
  const m = createMatch('ABCDE', 123)
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  return m
}
const paintOf = (m: Match, id: string) => m.players.find(p => p.id === id)!.paint ?? 0

describe('paint in the lobby', () => {
  it('starts plain and takes every scheme from 0 to 6', () => {
    const m = lobby('a', 'b')
    expect(paintOf(m, 'a')).toBe(0)
    for (let n = 6; n >= 0; n--) {
      apply(m, 'a', { a: 'setup', paint: n }, T0)
      expect(paintOf(m, 'a')).toBe(n)
    }
    expect(paintOf(m, 'b')).toBe(0)
  })

  it('ignores junk and keeps the paint already chosen', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', paint: 3 }, T0)
    for (const junk of [7, -1, 2.5, NaN, Infinity, '4', null, {}, [1], true]) {
      apply(m, 'a', { a: 'setup', paint: junk } as unknown as Action, T0)
      expect(paintOf(m, 'a')).toBe(3)
    }
  })

  it('still changes the body when the paint beside it is junk', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', body: 2, paint: 99 }, T0)
    const a = m.players.find(p => p.id === 'a')!
    expect(a.body).toBe(2)
    expect(a.paint ?? 0).toBe(0)
  })

  it('cannot be changed once the match has started', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'start' }, T0)
    apply(m, 'a', { a: 'setup', paint: 2 }, T0)
    expect(paintOf(m, 'a')).toBe(0)
  })
})

describe('unlocking paint', () => {
  const none = { played: 0, won: 0, stars: 0, tier: 0 }
  it('has seven schemes and only Plain open at the start', () => {
    expect(PAINTS).toHaveLength(7)
    expect(PAINTS[0].name).toBe('Plain')
    expect(unlocked(none)).toEqual([true, false, false, false, false, false, false])
  })
  it('opens Stripes after one match played', () => {
    expect(unlocked({ ...none, played: 1 })[1]).toBe(true)
  })
  it('opens Camo at exactly three wins', () => {
    expect(unlocked({ ...none, won: 2 })[2]).toBe(false)
    expect(unlocked({ ...none, won: 3 })[2]).toBe(true)
  })
  it('opens Hazard at exactly five campaign stars', () => {
    expect(unlocked({ ...none, stars: 4 })[3]).toBe(false)
    expect(unlocked({ ...none, stars: 5 })[3]).toBe(true)
  })
  it('opens Two-tone at exactly ten matches played', () => {
    expect(unlocked({ ...none, played: 9 })[4]).toBe(false)
    expect(unlocked({ ...none, played: 10 })[4]).toBe(true)
  })
  it('opens Chrome at exactly fifteen campaign stars', () => {
    expect(unlocked({ ...none, stars: 14 })[5]).toBe(false)
    expect(unlocked({ ...none, stars: 15 })[5]).toBe(true)
  })
  it('one counter does not open another counter\'s scheme', () => {
    expect(unlocked({ ...none, played: 99 })).toEqual([true, true, false, false, true, false, false])
    expect(unlocked({ ...none, won: 99 })).toEqual([true, false, true, false, false, false, false])
    expect(unlocked({ ...none, stars: 99 })).toEqual([true, false, false, true, false, true, false])
    expect(unlocked({ ...none, tier: 7 })).toEqual([true, false, false, false, false, false, true])
  })
  it('every earned scheme says what opens it', () => {
    for (const p of PAINTS.slice(1)) expect(p.rule.length).toBeGreaterThan(0)
  })
  it('treats damaged counters as zero', () => {
    expect(unlocked({ played: NaN, won: NaN, stars: NaN, tier: NaN })).toEqual([true, false, false, false, false, false, false])
    // counters kept before ranks had a reward carry no tier at all
    expect(unlocked({ played: 99, won: 99, stars: 99 } as never)[6]).toBe(false)
  })
})

describe('tank parts', () => {
  it('takes a turret top and a running gear from 0 to 3, and ignores junk', () => {
    const m = lobby('a', 'b'), a = () => m.players.find(p => p.id === 'a')!
    apply(m, 'a', { a: 'setup', top: 3, gear: 3 }, T0)
    expect([a().top, a().gear]).toEqual([3, 3])
    apply(m, 'a', { a: 'setup', top: 2, gear: 1 }, T0)
    expect([a().top, a().gear]).toEqual([2, 1])
    for (const junk of [4, -1, 0.5, NaN, '1', null, {}, true]) {
      apply(m, 'a', { a: 'setup', top: junk, gear: junk } as unknown as Action, T0)
      expect([a().top, a().gear]).toEqual([2, 1])
    }
  })
  it('changes nothing about how the tank plays', () => {
    const plays = (setup: object) => {
      const m = lobby('a', 'b')
      apply(m, 'a', { a: 'setup', ...setup } as Action, T0)
      apply(m, 'a', { a: 'start' }, T0)
      return JSON.stringify(m.world)
    }
    expect(plays({ top: 3, gear: 3, paint: 6 })).toBe(plays({}))
  })
  it('has four of each, the first always open, two earned by playing and the last by rank alone', () => {
    for (const list of [TOPS, GEARS]) {
      expect(list).toHaveLength(4)
      expect(unlocked({ played: 0, won: 0, stars: 0, tier: 0 }, list)).toEqual([true, false, false, false])
      expect(unlocked({ played: 99, won: 99, stars: 99, tier: 0 }, list)).toEqual([true, true, true, false])
      expect(unlocked({ played: 0, won: 0, stars: 0, tier: 7 }, list)).toEqual([true, false, false, true])
    }
  })
})

describe('looks earned by rank', () => {
  const at = (tier: number) => ({ played: 0, won: 0, stars: 0, tier })
  it('opens a paint at Sergeant, a turret top at Captain and hull gear at Major', () => {
    expect(PAINTS[6].need).toEqual({ tier: 3 })
    expect(TOPS[3].need).toEqual({ tier: 4 })
    expect(GEARS[3].need).toEqual({ tier: 5 })
    expect(unlocked(at(2))[6]).toBe(false)
    expect(unlocked(at(3))[6]).toBe(true)
    expect(unlocked(at(3), TOPS)[3]).toBe(false)
    expect(unlocked(at(4), TOPS)[3]).toBe(true)
    expect(unlocked(at(4), GEARS)[3]).toBe(false)
    expect(unlocked(at(5), GEARS)[3]).toBe(true)
  })
  it('says what opens each of them', () => {
    for (const p of [PAINTS[6], TOPS[3], GEARS[3]]) expect(p.rule).toMatch(/^Reach /)
  })
})

describe('the highest rank seen on this device', () => {
  const notes = new Map<string, string>()
  const fake = { getItem: (k: string) => notes.get(k) ?? null, setItem: (k: string, v: string) => void notes.set(k, v) }
  afterEach(() => { notes.clear(); vi.unstubAllGlobals() })

  it('is none until a rank is noted, and none while still in placement', () => {
    vi.stubGlobal('localStorage', fake)
    expect(readCounters().tier).toBe(0)
    expect(noteRank('captain', false)).toBe(false)
    expect(readCounters().tier).toBe(0)
  })
  it('rises with the player and says so, and never comes back down', () => {
    vi.stubGlobal('localStorage', fake)
    expect(noteRank('sergeant', true)).toBe(true)
    expect(readCounters().tier).toBe(3)
    expect(noteRank('sergeant', true)).toBe(false)
    expect(noteRank('gunner', true)).toBe(false)
    expect(readCounters().tier).toBe(3)
    expect(noteRank('major', true)).toBe(true)
    expect(readCounters().tier).toBe(5)
    expect(noteRank('nonsense', true)).toBe(false)
    expect(readCounters().tier).toBe(5)
  })
  it('takes a damaged note as no rank', () => {
    vi.stubGlobal('localStorage', fake)
    for (const junk of ['x', '-2', '2.5', '99', '{}', 'NaN']) {
      notes.set('shellfall.tier', junk)
      expect(readCounters().tier, junk).toBe(0)
    }
  })
  it('does not fail where nothing can be kept', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } })
    expect(readCounters().tier).toBe(0)
    expect(noteRank('general', true)).toBe(false)
  })
})
