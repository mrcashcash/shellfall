import { describe, expect, it } from 'vitest'
import { MISSION_BONUS, POOL, advance, cleanProgress, missionsFor, missionView } from '../src/shared/missions'
import { emptyShooting, type Shooting } from '../src/shared/shooting'

const shot = (more: Partial<Shooting>): Shooting => ({ ...emptyShooting(), ...more })

describe('the day\'s missions', () => {
  it('are three, one of each size, the same for everyone on the same day', () => {
    const list = missionsFor('2026-12-24')
    expect(list).toHaveLength(3)
    expect(list.map(m => m.size)).toEqual(['easy', 'medium', 'hard'])
    expect(missionsFor('2026-12-24')).toEqual(list)
  })
  it('never ask for the same thing twice in one day, and change from day to day', () => {
    const seen = new Set<string>()
    for (let d = 1; d <= 28; d++) {
      const list = missionsFor(`2026-02-${String(d).padStart(2, '0')}`)
      expect(new Set(list.map(m => m.metric)).size).toBe(3)
      seen.add(list.map(m => m.id).join())
    }
    expect(seen.size).toBeGreaterThan(8)
  })
  it('come from a pool whose every mission can be done and pays more the harder it is', () => {
    const pay = { easy: 0, medium: 0, hard: 0 }
    for (const m of POOL) {
      expect(m.goal).toBeGreaterThan(0)
      expect(m.xp).toBeGreaterThan(0)
      pay[m.size] = Math.max(pay[m.size], m.xp)
    }
    expect(pay.easy).toBeLessThan(pay.medium)
    expect(pay.medium).toBeLessThan(pay.hard)
    expect(new Set(POOL.map(m => m.id)).size).toBe(POOL.length)
  })
})

describe('a match moving the missions on', () => {
  const list = [
    { id: 'hits5', size: 'easy' as const, metric: 'hits' as const, goal: 5, xp: 40 },
    { id: 'direct3', size: 'medium' as const, metric: 'direct' as const, goal: 3, xp: 70 },
    { id: 'best80', size: 'hard' as const, metric: 'best' as const, goal: 80, xp: 120 },
  ]
  it('adds what the match counted, and pays for a mission the moment it is finished', () => {
    const a = advance(list, [0, 0, 0], shot({ hits: 3, direct: 1, best: 40 }))
    expect(a).toEqual({ progress: [3, 1, 40], finished: [], xp: 0 })
    const b = advance(list, a.progress, shot({ hits: 4, direct: 1, best: 30 }))
    expect(b).toEqual({ progress: [5, 2, 40], finished: [0], xp: 40 })
  })
  it('takes the best single shot as a best, not a sum', () => {
    expect(advance(list, [0, 0, 70], shot({ best: 60 })).progress[2]).toBe(70)
    expect(advance(list, [0, 0, 70], shot({ best: 95 }))).toMatchObject({ progress: [0, 0, 80], finished: [2], xp: 120 })
  })
  it('pays a mission once, and the bonus once when the last of the three is done', () => {
    const done = advance(list, [5, 2, 80], shot({ hits: 9, direct: 4 }))
    expect(done).toEqual({ progress: [5, 3, 80], finished: [1], xp: 70 + MISSION_BONUS })
    expect(advance(list, done.progress, shot({ hits: 9, direct: 9, best: 200 }))).toEqual({ progress: [5, 3, 80], finished: [], xp: 0 })
  })
  it('pays everything at once when one match finishes all three', () => {
    expect(advance(list, [0, 0, 0], shot({ hits: 9, direct: 9, best: 200 })).xp).toBe(40 + 70 + 120 + MISSION_BONUS)
  })
  it('is not moved by numbers that are not counts', () => {
    expect(advance(list, [1, 1, 1], shot({ hits: NaN, direct: -4, best: Infinity })).progress).toEqual([1, 1, 1])
  })
})

describe('what is kept and shown', () => {
  it('reads stored progress back as three whole numbers, whatever was stored', () => {
    expect(cleanProgress('[2,0,7]')).toEqual([2, 0, 7])
    expect(cleanProgress('[2.9,-1,"x",5]')).toEqual([2, 0, 0])
    expect(cleanProgress('nonsense')).toEqual([0, 0, 0])
    expect(cleanProgress(undefined)).toEqual([0, 0, 0])
  })
  it('shows each mission with how far along it is, capped at its goal', () => {
    const v = missionView('2026-12-24', [999, 0, 0])
    expect(v.day).toBe('2026-12-24')
    expect(v.list).toHaveLength(3)
    expect(v.list[0].progress).toBe(v.list[0].goal)
    expect(v.list[0].done).toBe(true)
    expect(v.list[1].done).toBe(false)
    expect(v.bonus).toBe(MISSION_BONUS)
    expect(v.allDone).toBe(false)
  })
})
