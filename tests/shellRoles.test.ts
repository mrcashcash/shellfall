import { describe, expect, it } from 'vitest'
import { onRise, rowHolds } from '../src/shared/bot'
import { SYSTEM, apply, createMatch, type Match } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { resolveShot } from '../src/shared/sim'
import { flatTerrain, mound } from '../src/shared/terrain'
import type { SimEvent, WeaponId } from '../src/shared/types'
import { NAPALM_BURN, SCATTER_PIECES, WEAPONS } from '../src/shared/weapons'
import { aim, flatWorld } from './helpers'

type Blast = Extract<SimEvent, { k: 'blast' }>
/** how far apart the blasts of one shot fired along x come down: along the line of fire, and across it */
const spread = (weapon: WeaponId, seed: number) => {
  const blasts = resolveShot(flatWorld(['a', 0, 0]), 'a', aim(weapon, 60), makeRng(seed)).filter(e => e.k === 'blast') as Blast[]
  const xs = blasts.map(b => b.pos.x), zs = blasts.map(b => b.pos.z)
  return { n: blasts.length, along: Math.max(...xs) - Math.min(...xs), across: Math.max(...zs) - Math.min(...zs) }
}

describe('the two shells that spread', () => {
  it('a Scatter Pack comes down in a column along the line of fire, a Trident in a row across it', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const scatter = spread('scatter', seed), trident = spread('trident', seed)
      expect(scatter.n).toBe(SCATTER_PIECES)
      expect(trident.n).toBe(3)
      expect(scatter.along).toBeGreaterThan(3 * scatter.across)
      expect(scatter.along).toBeGreaterThan(2 * WEAPONS.scatter.blast)
      expect(trident.across).toBeGreaterThan(3 * trident.along)
    }
  })
  it('a Scatter Pack leaves no spot in its column out of reach: neighbouring blasts overlap', () => {
    const blasts = resolveShot(flatWorld(['a', 0, 0]), 'a', aim('scatter', 60), makeRng(1)).filter(e => e.k === 'blast') as Blast[]
    const xs = blasts.map(b => b.pos.x).sort((p, q) => p - q)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeLessThan(2 * WEAPONS.scatter.blast)
  })
  it('each shell of a Trident hits nearly as hard as a Slug, and harder than a fragment of a Scatter Pack', () => {
    expect(WEAPONS.trident.dmg).toBeGreaterThan(WEAPONS.scatter.dmg)
    expect(WEAPONS.trident.dmg).toBeLessThanOrEqual(WEAPONS.slug.dmg)
  })
})

describe('the two shells that burn', () => {
  /** a and b on flat ground in still air, a to fire; returns the match after a has dropped this shell between them */
  const lit = (weapon: 'ember' | 'napalm'): Match => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, 0)
    apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, 0)
    apply(m, 'a', { a: 'config', config: { rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } }, 0)
    apply(m, 'a', { a: 'start' }, 0)
    const w = m.world!
    w.terrain = flatTerrain(10)
    w.wind = { x: 0, y: 0, z: 0 }
    m.nextWind = { x: 0, y: 0, z: 0 }
    m.order = ['a', 'b']
    m.turn = 0
    for (const t of w.tanks) { t.pos = { x: t.id === 'a' ? 0 : 120, y: 10, z: 0 }; t.shield = 0 }
    m.players[0].ammo[weapon] = 1
    expect(apply(m, 'a', { a: 'fire', aim: aim(weapon, 40) }, 1000).some(e => e.e === 'reject')).toBe(false)
    return m
  }
  it('an Ember Pot burns once round the table and a Napalm Strip twice', () => {
    const ember = lit('ember'), napalm = lit('napalm')
    expect(ember.fires).toHaveLength(1)
    expect(napalm.fires).toHaveLength(1)
    expect(ember.fires[0].turnsLeft).toBe(2)
    expect(napalm.fires[0].turnsLeft).toBe(2 * NAPALM_BURN)
  })
  it('an Ember Pot sets far more ground alight on the flat than a Napalm Strip does', () => {
    expect(lit('ember').fires[0].cells.length).toBeGreaterThan(3 * lit('napalm').fires[0].cells.length)
  })
  it('a Napalm Strip is out after twice as many turns', () => {
    const turnsAlight = (m: Match) => {
      let n = 0
      for (let at = 2000; m.fires.length > 0 && n < 20; at += 1000) {
        if (m.phase === 'resolving') { apply(m, SYSTEM, { a: 'resolved' }, at); continue }
        n++
        apply(m, m.order[m.turn], { a: 'fire', aim: { heading: Math.PI / 2, elevation: 80, power: 10, weapon: 'slug' } }, at)
      }
      return n
    }
    const ember = turnsAlight(lit('ember')), napalm = turnsAlight(lit('napalm'))
    expect(napalm).toBe(ember + 2)
  })
})

describe('a bot holding both shells that spread', () => {
  it('keeps the Trident for a foe near enough to take all three shells, and the Scatter Pack for one further off', () => {
    expect(rowHolds(40)).toBe(true)
    expect(rowHolds(120)).toBe(false)
    // at the furthest range the row still holds, the outer shells come down within one blast of the middle one
    const blasts = resolveShot(flatWorld(['a', 0, 0]), 'a', aim('trident', 60), makeRng(1)).filter(e => e.k === 'blast') as Blast[]
    const far = Math.max(...blasts.map(b => Math.hypot(b.pos.x, b.pos.z)))
    expect(rowHolds(far)).toBe(Math.max(...blasts.map(b => Math.abs(b.pos.z))) < WEAPONS.trident.blast)
  })
})

describe('a bot holding both fires', () => {
  it('reads a rise from the ground: a mound is one, the flat and a hollow are not', () => {
    const w = flatWorld(['a', 0, 0])
    expect(onRise(w, { x: 40, z: 0 })).toBe(false)
    mound(w.terrain, 40, 0, 8, 6)
    expect(onRise(w, { x: 40, z: 0 })).toBe(true)
    expect(onRise(w, { x: 80, z: 40 })).toBe(false)
  })
})
