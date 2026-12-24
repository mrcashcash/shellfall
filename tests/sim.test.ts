import { describe, expect, it } from 'vitest'
import { GRAVITY, MAX_SIM_TIME, MAX_SPEED } from '../src/shared/constants'
import { makeRng } from '../src/shared/rng'
import { driveTank, muzzle, resolveShot, settleTanks } from '../src/shared/sim'
import { crater, heightAt } from '../src/shared/terrain'
import type { SimEvent } from '../src/shared/types'
import { ITEMS, WEAPONS } from '../src/shared/weapons'
import { aim, flatWorld } from './helpers'

type Ev<K extends SimEvent['k']> = Extract<SimEvent, { k: K }>
const of = <K extends SimEvent['k']>(evs: SimEvent[], k: K) => evs.filter(e => e.k === k) as Ev<K>[]

/** Where a 45-degree shot from tank `a` at the origin comes down on flat ground. */
function landingX(w: ReturnType<typeof flatWorld>, power: number, speedMul = 1, gravMul = 1) {
  const t = w.tanks[0]
  t.heading = 0; t.elevation = 45
  const m = muzzle(t)
  const v = (power / 100) * MAX_SPEED * speedMul, vx = v * Math.SQRT1_2, vy = v * Math.SQRT1_2
  const g = GRAVITY * gravMul, y0 = m.y - 10
  return m.x + vx * ((vy + Math.sqrt(vy * vy + 2 * g * y0)) / g)
}

describe('weapon table', () => {
  it('has the prices and packs the design gives', () => {
    expect(WEAPONS.slug.price).toBe(0)
    expect(WEAPONS.heavy).toMatchObject({ price: 500, pack: 3, blast: 12, dmg: 44 })
    expect(WEAPONS.sunfall).toMatchObject({ price: 2500, pack: 1, blast: 32, dmg: 95 })
    expect(Object.keys(WEAPONS)).toHaveLength(18)
    expect(ITEMS.shield.price).toBe(500)
    expect(ITEMS.chute).toMatchObject({ price: 200, pack: 2 })
  })
})

describe('resolveShot', () => {
  it('lands a plain shell where ballistics says', () => {
    const w = flatWorld(['a', 0, 0])
    const want = landingX(w, 50)
    const evs = resolveShot(w, 'a', aim('slug', 50), makeRng(1))
    const b = of(evs, 'blast')
    expect(b).toHaveLength(1)
    expect(Math.abs(b[0].pos.x - want)).toBeLessThan(2)
    expect(Math.abs(b[0].pos.z)).toBeLessThan(0.01)
  })
  it('follows the heading', () => {
    const w = flatWorld(['a', 0, 0])
    const b = of(resolveShot(w, 'a', aim('slug', 50, 45, Math.PI / 2), makeRng(1)), 'blast')[0]
    expect(b.pos.z).toBeGreaterThan(60)
    expect(Math.abs(b.pos.x)).toBeLessThan(0.01)
  })
  it('is pushed by wind', () => {
    const calm = flatWorld(['a', 0, 0]), windy = flatWorld(['a', 0, 0])
    windy.wind = { x: 6, y: 0, z: 3 }
    const b0 = of(resolveShot(calm, 'a', aim('slug', 50), makeRng(1)), 'blast')[0]
    const b1 = of(resolveShot(windy, 'a', aim('slug', 50), makeRng(1)), 'blast')[0]
    expect(b1.pos.x).toBeGreaterThan(b0.pos.x + 5)
    expect(b1.pos.z).toBeGreaterThan(b0.pos.z + 2)
  })
  it('lets the lance ignore wind', () => {
    const calm = flatWorld(['a', 0, 0]), windy = flatWorld(['a', 0, 0])
    windy.wind = { x: 6, y: 0, z: 3 }
    const b0 = of(resolveShot(calm, 'a', aim('lance', 15, 20), makeRng(1)), 'blast')[0]
    const b1 = of(resolveShot(windy, 'a', aim('lance', 15, 20), makeRng(1)), 'blast')[0]
    expect(b1.pos).toEqual(b0.pos)
  })
  it('deals more than full damage on a direct hit and digs a crater at the same moment', () => {
    const w = flatWorld(['a', 0, 0])
    const x = landingX(w, 50)
    w.tanks.push(flatWorld(['b', x, 0]).tanks[0])
    const evs = resolveShot(w, 'a', aim('slug', 50), makeRng(1))
    const hit = of(evs, 'hit').find(h => h.tank === 'b' )!
    expect(hit.direct).toBe(true)
    expect(hit.dmg).toBeGreaterThanOrEqual(40)
    expect(hit.dmg).toBeLessThanOrEqual(47)
    expect(hit.by).toBe('a')
    const blast = of(evs, 'blast')[0], dig = of(evs, 'terrain')[0]
    expect(dig.t).toBe(blast.t)
    expect(hit.t).toBe(blast.t)
    expect(dig.h.length).toBe(dig.w * dig.d)
  })
  it('barely scratches a tank at the edge of the blast', () => {
    const w = flatWorld(['a', 0, 0])
    const x = landingX(w, 50)
    w.tanks.push(flatWorld(['b', x, 6.9]).tanks[0])
    const evs = resolveShot(w, 'a', aim('slug', 50), makeRng(1))
    const dmg = of(evs, 'hit').filter(h => h.tank === 'b').reduce((s, h) => s + h.dmg, 0)
    expect(dmg).toBeLessThanOrEqual(1)
  })
  it('soaks damage with the shield before health', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push(flatWorld(['b', landingX(w, 50), 0]).tanks[0])
    w.tanks[1].shield = 60
    w.tanks[1].chutes = 1
    resolveShot(w, 'a', aim('slug', 50), makeRng(1))
    expect(w.tanks[1].hp).toBe(100)
    expect(w.tanks[1].shield).toBeGreaterThanOrEqual(13)
    expect(w.tanks[1].shield).toBeLessThanOrEqual(20)
  })
  it('splits a scatter pack into five fragments', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('scatter', 60, 60), makeRng(4))
    expect(of(evs, 'path')).toHaveLength(6)
    expect(of(evs, 'blast')).toHaveLength(5)
    const xs = of(evs, 'blast').map(b => b.pos.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(3)
  })
  it('bursts an airburst into seven fragments above the ground', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('airburst', 60, 60), makeRng(4))
    const paths = of(evs, 'path')
    expect(paths).toHaveLength(8)
    expect(of(evs, 'blast')).toHaveLength(7)
    const parent = paths.find(p => p.kind === 'airburst')!
    const endY = parent.pts[parent.pts.length - 2]
    expect(endY).toBeGreaterThan(10 + 20)
    expect(endY).toBeLessThan(10 + 27)
  })
  it('bounces the skipper twice before it goes off', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('skipper', 50), makeRng(1))
    const p = of(evs, 'path')[0]
    let minima = 0
    for (let i = 4; i < p.pts.length - 4; i += 3) if (p.pts[i] < p.pts[i - 3] && p.pts[i] <= p.pts[i + 3]) minima++
    expect(minima).toBe(2)
    expect(of(evs, 'blast')).toHaveLength(1)
    expect(of(evs, 'blast')[0].pos.x).toBeGreaterThan(landingX(flatWorld(['a', 0, 0]), 50) + 20)
  })
  it('raises ground with the mudslinger and hurts nobody', () => {
    const w = flatWorld(['a', 0, 0])
    const x = landingX(w, 50)
    w.tanks.push(flatWorld(['b', x, 0]).tanks[0])
    const evs = resolveShot(w, 'a', aim('mud', 50), makeRng(1))
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(w.tanks[1].hp).toBe(100)
    expect(heightAt(w.terrain, w.tanks[1].pos.x, 0)).toBeGreaterThan(17)
    expect(w.tanks[1].pos.y).toBeCloseTo(heightAt(w.terrain, w.tanks[1].pos.x, 0), 3)
  })
  it('rolls a roller downhill into the bottom of a bowl', () => {
    const w = flatWorld(['a', -70, 0])
    w.terrain.h.fill(40); w.tanks[0].pos.y = 40
    crater(w.terrain, 0, 0, 44, 22)
    const evs = resolveShot(w, 'a', aim('roller', 50), makeRng(1))
    const b = of(evs, 'blast')[0]
    expect(Math.hypot(b.pos.x, b.pos.z)).toBeLessThan(14)
    const p = of(evs, 'path')[0]
    expect(b.t).toBeGreaterThan(p.t + 2.5)
  })
  it('spreads ember fire over cells and burns a tank standing there', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push(flatWorld(['b', landingX(w, 50) + 4, 0]).tanks[0])
    const evs = resolveShot(w, 'a', aim('ember', 50), makeRng(1))
    const fire = of(evs, 'fire')[0]
    expect(fire.cells.length).toBeGreaterThan(10)
    expect(fire.cells.length).toBeLessThanOrEqual(60)
    expect(of(evs, 'hit').some(h => h.tank === 'b' && h.dmg === 18)).toBe(true)
  })
  it('kills once and leaves the dead alone', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push(flatWorld(['b', landingX(w, 50), 0]).tanks[0])
    w.tanks[1].hp = 10
    const evs = resolveShot(w, 'a', aim('scatter', 50), makeRng(1))
    expect(of(evs, 'death').filter(d => d.tank === 'b')).toHaveLength(1)
    expect(w.tanks[1].alive).toBe(false)
    const death = of(evs, 'death')[0]
    expect(of(evs, 'hit').filter(h => h.tank === 'b' && h.t > death.t)).toHaveLength(0)
  })
  it('can hurt the shooter', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('sunfall', 12, 80), makeRng(1))
    expect(of(evs, 'hit').some(h => h.tank === 'a')).toBe(true)
    expect(w.tanks[0].hp).toBeLessThan(100)
  })
  it('ends a shot that leaves the map with a miss', () => {
    const w = flatWorld(['a', 120, 0])
    const evs = resolveShot(w, 'a', aim('slug', 100), makeRng(1))
    expect(of(evs, 'blast')).toHaveLength(0)
    expect(evs[evs.length - 1].k).toBe('miss')
    expect(evs[evs.length - 1].t).toBeLessThanOrEqual(MAX_SIM_TIME + 8)
  })
  it('always terminates, even straight up in a gale', () => {
    for (const weapon of Object.keys(WEAPONS) as (keyof typeof WEAPONS)[]) {
      const w = flatWorld(['a', 0, 0], ['b', 50, 50])
      w.wind = { x: 8, y: 0, z: -8 }
      const evs = resolveShot(w, 'a', aim(weapon, 100, 89), makeRng(2))
      expect(evs.length).toBeGreaterThan(0)
      expect(evs[evs.length - 1].t).toBeLessThanOrEqual(MAX_SIM_TIME + 8)
      expect(evs.some(e => e.k === 'blast' || e.k === 'miss' || e.k === 'terrain')).toBe(true)
    }
  })
  it('is deterministic and time-ordered', () => {
    const run = () => {
      const w = flatWorld(['a', 0, 0], ['b', 60, 5])
      w.wind = { x: 3, y: 0, z: 1 }
      return resolveShot(w, 'a', aim('scatter', 55, 50, 0.1), makeRng(77))
    }
    const a = run(), b = run()
    expect(a).toEqual(b)
    for (let i = 1; i < a.length; i++) expect(a[i].t).toBeGreaterThanOrEqual(a[i - 1].t)
  })
  it('produces only finite numbers', () => {
    const w = flatWorld(['a', 0, 0], ['b', 60, 5])
    const evs = resolveShot(w, 'a', aim('airburst', 70, 50), makeRng(3))
    expect(JSON.stringify(evs)).not.toMatch(/null|NaN/)
  })
})

describe('settleTanks', () => {
  it('drops a tank whose ground was dug away and charges fall damage', () => {
    const w = flatWorld(['a', 0, 0])
    w.terrain.h.fill(30); w.tanks[0].pos.y = 30
    crater(w.terrain, 0, 0, 12, 10)
    const evs = settleTanks(w, 1, 'x')
    expect(of(evs, 'fall')).toHaveLength(1)
    expect(of(evs, 'fall')[0].chute).toBe(false)
    expect(of(evs, 'hit')[0].dmg).toBe(21)
    expect(w.tanks[0].pos.y).toBeCloseTo(20, 3)
    expect(w.tanks[0].hp).toBe(79)
  })
  it('keeps the parachute for a fall that would really hurt', () => {
    const w = flatWorld(['a', 0, 0])
    w.terrain.h.fill(30); w.tanks[0].pos.y = 35; w.tanks[0].chutes = 1
    const evs = settleTanks(w, 0, 'a')
    expect(of(evs, 'fall')[0].chute).toBe(false)
    expect(w.tanks[0].chutes).toBe(1)
    expect(w.tanks[0].hp).toBe(94)
  })
  it('spends a parachute instead of health', () => {
    const w = flatWorld(['a', 0, 0])
    w.terrain.h.fill(30); w.tanks[0].pos.y = 30; w.tanks[0].chutes = 2
    crater(w.terrain, 0, 0, 12, 10)
    const evs = settleTanks(w, 1, 'x')
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(of(evs, 'fall')[0].chute).toBe(true)
    expect(w.tanks[0].chutes).toBe(1)
    expect(w.tanks[0].hp).toBe(100)
  })
  it('does nothing for a small drop or a tank already on the ground', () => {
    const w = flatWorld(['a', 0, 0])
    expect(settleTanks(w, 1, 'x')).toHaveLength(0)
    w.terrain.h.fill(8)
    const evs = settleTanks(w, 1, 'x')
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(w.tanks[0].chutes).toBe(0)
  })
})

describe('driveTank', () => {
  it('moves the tank along the ground and spends fuel', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks[0].fuel = 10
    expect(driveTank(w, 'a', 2, 0)).toBe(true)
    expect(w.tanks[0].pos.x).toBe(2)
    expect(w.tanks[0].fuel).toBe(8)
  })
  it('refuses without fuel, into another tank, up a cliff, off the map, or with bad numbers', () => {
    const w = flatWorld(['a', 0, 0], ['b', 4, 0])
    expect(driveTank(w, 'a', 0, 2)).toBe(false)
    w.tanks[0].fuel = 100
    expect(driveTank(w, 'a', 2, 0)).toBe(false)
    expect(driveTank(w, 'a', NaN, 0)).toBe(false)
    expect(driveTank(w, 'a', 0, 500)).toBe(false)
    w.terrain.h.fill(40)
    crater(w.terrain, 0, -6, 5, 20)
    w.tanks[0].pos.z = -6; w.tanks[0].pos.y = heightAt(w.terrain, 0, -6)
    expect(driveTank(w, 'a', 0, -2.5)).toBe(false)
    w.tanks[0].pos = { x: 127, y: 10, z: 0 }
    expect(driveTank(w, 'a', 2, 0)).toBe(false)
    expect(w.tanks[0].fuel).toBe(100)
  })
})

describe('friendly fire', () => {
  const hitOn = (friendly: number | undefined, sides: Record<string, number> | undefined, victim = 'b') => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push(flatWorld(['b', landingX(w, 50), 0]).tanks[0])
    if (sides) w.sides = sides
    if (friendly !== undefined) w.friendly = friendly
    const evs = resolveShot(w, 'a', aim('slug', 50), makeRng(1))
    return of(evs, 'hit').find(h => h.tank === victim)?.dmg ?? 0
  }
  it('does full damage to a team-mate unless the rule says otherwise', () => {
    expect(hitOn(undefined, { a: 0, b: 0 })).toBe(hitOn(undefined, undefined))
  })
  it('halves or removes damage to a team-mate by rule', () => {
    const full = hitOn(undefined, undefined)
    expect(hitOn(0.5, { a: 0, b: 0 })).toBe(Math.round(full / 2))
    // the blast is spared; the short drop into the crater it digs is not
    expect(hitOn(0, { a: 0, b: 0 })).toBeLessThan(6)
  })
  it('never spares the other side', () => {
    expect(hitOn(0, { a: 0, b: 1 })).toBe(hitOn(undefined, undefined))
  })
  it('never spares the shooter from their own shell', () => {
    const w = flatWorld(['a', 0, 0])
    w.sides = { a: 0 }; w.friendly = 0
    const evs = resolveShot(w, 'a', { heading: 0, elevation: 89, power: 8, weapon: 'slug' }, makeRng(1))
    expect(of(evs, 'hit').some(h => h.tank === 'a' && h.dmg > 0)).toBe(true)
  })
})
