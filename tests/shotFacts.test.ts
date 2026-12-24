import { describe, expect, it } from 'vitest'
import { SYSTEM, apply, createMatch, shotFacts, type Match } from '../src/shared/match'
import { resultOf } from '../src/shared/ranking'

const T0 = Date.UTC(2026, 11, 24, 12)

function started(teams = false): Match {
  const m = createMatch('ABCDE', 7)
  for (const id of ['a', 'b', 'c']) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  if (teams) { apply(m, 'a', { a: 'config', config: { teams: true } }, T0); m.players[0].team = 0; m.players[1].team = 1; m.players[2].team = 0 }
  apply(m, 'a', { a: 'start' }, T0)
  const at = (id: string, x: number, z: number) => { const t = m.world!.tanks.find(k => k.id === id)!; t.pos.x = x; t.pos.z = z }
  at('a', 0, 0); at('b', 30, 40); at('c', 200, 0)
  return m
}
const hit = (tank: string, dmg: number, direct = false) => ({ k: 'hit' as const, t: 1, tank, dmg, hp: 50, shield: 0, by: 'a', ...(direct ? { direct } : {}) })

describe('what one shot was worth', () => {
  it('is a miss when it hurt nobody', () => {
    const m = started()
    expect(shotFacts(m, 'a', 'slug', [{ k: 'miss', t: 1 }], { x: 0, y: 0, z: 0 }, 0, true)).toMatchObject({ weapon: 'slug', dealt: 0, direct: false, distance: 0, kills: 0, own: 0, firstOfRound: true, ranged: [] })
  })
  it('adds up the damage to others, and measures to the furthest one hit', () => {
    const m = started()
    const s = shotFacts(m, 'a', 'heavy', [hit('b', 30, true), hit('c', 10)], { x: 0, y: 0, z: 0 }, 6, false)
    expect(s).toMatchObject({ dealt: 40, direct: true, distance: 200, wind: 6, firstOfRound: false })
  })
  it('counts knockouts of others and damage to self apart', () => {
    const m = started()
    const s = shotFacts(m, 'a', 'slug', [hit('a', 15), hit('b', 50), { k: 'death', t: 1, tank: 'b', by: 'a' }, { k: 'death', t: 1, tank: 'a', by: 'a' }], { x: 0, y: 0, z: 0 }, 0, false)
    expect(s).toMatchObject({ dealt: 50, own: 15, kills: 1, distance: 50 })
  })
  it('counts a teammate hit as an own goal, not as a hit', () => {
    const m = started(true)
    const s = shotFacts(m, 'a', 'slug', [hit('c', 20)], { x: 0, y: 0, z: 0 }, 0, false)
    expect(s).toMatchObject({ dealt: 0, own: 20, distance: 0 })
  })
  it('says how many aimed shots it took to find each new target, once per target a round', () => {
    const m = started()
    const me = m.players[0]
    expect(shotFacts(m, 'a', 'slug', [{ k: 'miss', t: 1 }], { x: 0, y: 0, z: 0 }, 0, true).ranged).toEqual([])
    expect(shotFacts(m, 'a', 'slug', [{ k: 'miss', t: 1 }], { x: 0, y: 0, z: 0 }, 0, false).ranged).toEqual([])
    expect(shotFacts(m, 'a', 'slug', [hit('b', 5)], { x: 0, y: 0, z: 0 }, 0, false).ranged).toEqual([3])
    // the same target again is not a new find
    expect(shotFacts(m, 'a', 'slug', [hit('b', 5)], { x: 0, y: 0, z: 0 }, 0, false).ranged).toEqual([])
    expect(shotFacts(m, 'a', 'slug', [hit('c', 5)], { x: 0, y: 0, z: 0 }, 0, false).ranged).toEqual([1])
    // a shell that is not aimed at a tank is no ranging shot
    expect(shotFacts(m, 'a', 'mud', [{ k: 'miss', t: 1 }], { x: 0, y: 0, z: 0 }, 0, false).ranged).toEqual([])
    expect(me.ranging).toEqual({ n: 0, found: ['b', 'c'] })
  })
})

describe('a match keeps each player\'s shooting', () => {
  it('from the first shot, and hands it over with the result', () => {
    const m = started()
    const who = m.order[m.turn]
    expect(typeof apply(m, who, { a: 'fire', aim: { heading: 0, elevation: 89, power: 8, weapon: 'slug' } }, T0 + 1000)).not.toBe('string')
    const p = m.players.find(k => k.id === who)!
    expect(p.shooting?.shots).toBe(1)
    expect(p.shooting?.firstTries).toBe(1)
    expect(p.shooting?.shells.slug.shots).toBe(1)
    m.phase = 'over'
    const r = resultOf(m, T0)!
    expect(r.players.find(k => k.id === who)!.shooting?.shots).toBe(1)
    expect(r.players.find(k => k.id !== who)!.shooting?.shots ?? 0).toBe(0)
  })
})
