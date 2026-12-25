import { describe, expect, it } from 'vitest'
import { GRAVITY, HALF, MAX_SPEED } from '../src/shared/constants'
import { botAim, botShop } from '../src/shared/bot'
import { SYSTEM, apply, createMatch } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { flightOf, fly, muzzle, predictLanding, resolveShot } from '../src/shared/sim'
import { flatTerrain, heightAt } from '../src/shared/terrain'
import type { SimEvent, WeaponId } from '../src/shared/types'
import { FURROW_CUTS, WEAPONS } from '../src/shared/weapons'
import { aim, flatWorld, tank } from './helpers'

type Ev<K extends SimEvent['k']> = Extract<SimEvent, { k: K }>
const of = <K extends SimEvent['k']>(evs: SimEvent[], k: K) => evs.filter(e => e.k === k) as Ev<K>[]
/** where a plain 45-degree shot from the tank at the origin comes down on flat ground */
const plainLanding = (power: number) => of(resolveShot(flatWorld(['a', 0, 0]), 'a', aim('slug', power), makeRng(1)), 'blast')[0].pos

describe('the new shells in the table', () => {
  it('have the prices, packs and blasts the plan gives', () => {
    expect(WEAPONS.breaker).toMatchObject({ name: 'Breaker', price: 1400, pack: 1, blast: 20, dmg: 65, dig: 10 })
    expect(WEAPONS.piercer).toMatchObject({ name: 'Piercer', price: 600, pack: 2, blast: 4, dmg: 30, dig: 2 })
    expect(WEAPONS.dropshot).toMatchObject({ name: 'Dropshot', price: 600, pack: 3, blast: 7, dmg: 36, dig: 4 })
    expect(WEAPONS.furrow).toMatchObject({ name: 'Furrow', price: 450, pack: 2, blast: 5, dmg: 20, dig: 9 })
  })
})

describe('how shells fly', () => {
  it('is plain for most, fast and flat and deaf to the wind for a Lance, and a drop from the top for a Dropshot', () => {
    expect(flightOf('slug')).toEqual({ speed: 1, gravity: 1, wind: true, drop: false })
    expect(flightOf('frag')).toEqual(flightOf('slug'))
    expect(flightOf('lance')).toEqual({ speed: 2.2, gravity: 0.25, wind: false, drop: false })
    expect(flightOf('dropshot')).toEqual({ speed: 1, gravity: 1, wind: true, drop: true })
  })
  it('says in which step a dropping shell stopped, once', () => {
    const p = { x: 0, y: 0, z: 0 }, v = { x: 10, y: 3, z: 4 }
    let stops = 0
    for (let i = 0; i < 60; i++) if (fly(flightOf('dropshot'), p, v, GRAVITY, { x: 0, z: 0 })) stops++
    expect(stops).toBe(1)
    expect([v.x, v.z]).toEqual([0, 0])
  })
})

describe('Breaker', () => {
  it('is one plain blast, bigger than a Heavy Slug and smaller than a Sunfall', () => {
    const evs = resolveShot(flatWorld(['a', 0, 0]), 'a', aim('breaker', 60), makeRng(1))
    expect(of(evs, 'blast')).toHaveLength(1)
    expect(of(evs, 'blast')[0]).toMatchObject({ r: 20, kind: 'breaker' })
    expect(WEAPONS.breaker.blast).toBeGreaterThan(WEAPONS.heavy.blast)
    expect(WEAPONS.breaker.dmg).toBeLessThan(WEAPONS.sunfall.dmg)
  })
})

describe('Piercer', () => {
  const at = plainLanding(50)
  const shotAt = (weapon: WeaponId, shield: number) => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push({ ...tank('b', at.x, 0), shield })
    return { w, hit: of(resolveShot(w, 'a', aim(weapon, 50), makeRng(1)), 'hit').find(h => h.tank === 'b')! }
  }
  it('leaves the shield as it was and takes all its damage off the hull', () => {
    const { w, hit } = shotAt('piercer', 60)
    expect(hit).toMatchObject({ shield: 60, hp: 100 - hit.dmg, by: 'a', direct: true, pierce: true })
    expect(hit.dmg).toBe(Math.round(WEAPONS.piercer.dmg * 1.3))
    expect(w.tanks[1]).toMatchObject({ shield: 60, hp: 100 - hit.dmg })
  })
  it('is the only shell that does: a Slug on the same shield never reaches the hull', () => {
    const { hit } = shotAt('slug', 60)
    expect(hit.hp).toBe(100)
    expect(hit.shield).toBe(60 - hit.dmg)
    expect(hit.pierce).toBeUndefined()
  })
  it('says nothing about piercing where there was no shield to pierce', () => {
    expect(shotAt('piercer', 0).hit.pierce).toBeUndefined()
  })
  it('can knock out a tank whose shield is still whole', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push({ ...tank('b', at.x, 0), shield: 60, hp: 20 })
    const evs = resolveShot(w, 'a', aim('piercer', 50), makeRng(1))
    expect(of(evs, 'death')).toEqual([expect.objectContaining({ tank: 'b', by: 'a' })])
  })
})

describe('Dropshot', () => {
  /** the top of a 45-degree arc from the origin, by the schoolbook */
  const top = (power: number) => {
    const w = flatWorld(['a', 0, 0]), t = w.tanks[0]
    t.heading = 0; t.elevation = 45
    const v = (power / 100) * MAX_SPEED * Math.SQRT1_2
    return muzzle(t).x + (v * v) / GRAVITY
  }
  it('comes down under the top of its arc, about half as far as a plain shell goes', () => {
    const b = of(resolveShot(flatWorld(['a', 0, 0]), 'a', aim('dropshot', 60), makeRng(1)), 'blast')
    expect(b).toHaveLength(1)
    expect(b[0].pos.x).toBeCloseTo(top(60), 0)
    expect(b[0].pos.z).toBeCloseTo(0, 5)
    expect(b[0].pos.x).toBeLessThan(plainLanding(60).x * 0.6)
  })
  it('falls straight: the last stretch of its path does not move sideways', () => {
    const path = of(resolveShot(flatWorld(['a', 0, 0]), 'a', aim('dropshot', 60), makeRng(1)), 'path')[0].pts
    const n = path.length
    expect(path[n - 3]).toBe(path[n - 6])
    expect(path[n - 2]).toBeLessThan(path[n - 5])
  })
  it('is still pushed by the wind on the way down', () => {
    const w = flatWorld(['a', 0, 0])
    w.wind = { x: 0, y: 0, z: 6 }
    const b = of(resolveShot(w, 'a', aim('dropshot', 60), makeRng(1)), 'blast')[0]
    expect(b.pos.z).toBeGreaterThan(2)
  })
  it('lands where the prediction says, in wind and beside a magnet too', () => {
    for (const windy of [false, true]) {
      const w = flatWorld(['a', 0, 0])
      if (windy) { w.wind = { x: -3, y: 0, z: 5 }; w.magnets = [{ x: 40, y: 10, z: 12 }] }
      const a = aim('dropshot', 70, 55, 0.3)
      const said = predictLanding(w, w.tanks[0], a)!
      const b = of(resolveShot(w, 'a', a, makeRng(1)), 'blast')[0]
      expect(b.pos.x).toBeCloseTo(said.x, 1)
      expect(b.pos.z).toBeCloseTo(said.z, 1)
    }
  })
})

describe('Furrow', () => {
  it('cuts five craters in a row along the way it was flying, a blast radius apart and one after another', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('furrow', 50), makeRng(1))
    const b = of(evs, 'blast')
    expect(b).toHaveLength(FURROW_CUTS)
    expect(of(evs, 'terrain')).toHaveLength(FURROW_CUTS)
    expect(b[0].pos.x).toBeCloseTo(plainLanding(50).x, 1)
    for (let i = 1; i < b.length; i++) {
      expect(b[i].pos.x - b[i - 1].pos.x).toBeCloseTo(WEAPONS.furrow.blast, 1)
      expect(b[i].pos.z).toBeCloseTo(0, 1)
      expect(b[i].t).toBeGreaterThan(b[i - 1].t)
      expect(b[i]).toMatchObject({ r: 5, kind: 'furrow' })
    }
    // a trench: dug out all the way from the first crater to the last
    for (let x = b[0].pos.x; x <= b[4].pos.x; x += 2.5) expect(heightAt(w.terrain, x, 0)).toBeLessThan(8)
  })
  it('follows the heading it was fired on', () => {
    const b = of(resolveShot(flatWorld(['a', 0, 0]), 'a', aim('furrow', 50, 45, Math.PI / 2), makeRng(1)), 'blast')
    expect(b[4].pos.z - b[0].pos.z).toBeCloseTo(4 * WEAPONS.furrow.blast, 1)
    expect(b[4].pos.x).toBeCloseTo(b[0].pos.x, 1)
  })
  it('hurts a tank once, by the crater nearest to it, however many reach it', () => {
    const first = plainLanding(50).x
    const w = flatWorld(['a', 0, 0])
    // midway between the second and third craters: both reach it
    w.tanks.push(tank('b', first + 7.5, 0))
    const evs = resolveShot(w, 'a', aim('furrow', 50), makeRng(1))
    // the drop into the trench comes with the last crater and is charged as any fall is; before that, one hit
    const last = of(evs, 'blast')[FURROW_CUTS - 1].t
    const hits = of(evs, 'hit').filter(h => h.tank === 'b' && h.t < last)
    expect(hits).toHaveLength(1)
    expect(hits[0].dmg).toBeGreaterThan(0)
    expect(hits[0].dmg).toBeLessThanOrEqual(WEAPONS.furrow.dmg)
  })
  it('pays the direct hit once when it lands on a tank', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push(tank('b', plainLanding(50).x, 0))
    const evs = resolveShot(w, 'a', aim('furrow', 50), makeRng(1))
    const direct = of(evs, 'hit').filter(h => h.direct)
    expect(direct).toHaveLength(1)
    expect(direct[0].dmg).toBe(Math.round(WEAPONS.furrow.dmg * 1.3))
    expect(of(evs, 'blast')).toHaveLength(FURROW_CUTS)
  })
  it('stops at the edge of the map', () => {
    // fired so that the first crater is 8 short of the edge
    const w = flatWorld(['a', HALF - 8 - plainLanding(50).x, 0])
    const b = of(resolveShot(w, 'a', aim('furrow', 50), makeRng(1)), 'blast')
    expect(b).toHaveLength(2)
    for (const k of b) expect(Math.abs(k.pos.x)).toBeLessThanOrEqual(HALF)
  })
})

describe('bots with the new shells', () => {
  function duel(gap = 100) {
    const m = createMatch('ABCDE', 5)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, 0)
    apply(m, 'a', { a: 'addBot', skill: 3 }, 0)
    apply(m, 'a', { a: 'start' }, 0)
    const w = m.world!
    w.terrain = flatTerrain(10)
    w.structs = []
    m.crates = []
    w.wind = { x: 0, y: 0, z: 0 }
    const bot = m.players[1]
    for (const k of Object.keys(bot.ammo) as WeaponId[]) if (k !== 'slug') bot.ammo[k] = 0
    const me = w.tanks.find(t => t.id === bot.id)!, foe = w.tanks.find(t => t.id === 'a')!
    me.pos = { x: -gap / 2, y: 10, z: 0 }
    foe.pos = { x: gap / 2, y: 10, z: 0 }
    return { m, bot, me, foe }
  }
  const fired = (d: ReturnType<typeof duel>, n = 80) => {
    const out = new Set<WeaponId>()
    for (let s = 1; s <= n; s++) out.add(botAim(d.m, d.bot.id, makeRng(s)).weapon)
    return out
  }
  it('keep a big shell for targets its blast cannot reach back from: the nearer the target, the smaller the shell', () => {
    const near = duel(25)
    near.bot.ammo.breaker = 9
    expect(fired(near).has('breaker')).toBe(false)
    const far = duel(100)
    far.bot.ammo.breaker = 9
    expect(fired(far).has('breaker')).toBe(true)
    // a Heavy Slug's blast is 12: safe from 25 away, not from 15
    const heavy = duel(25)
    heavy.bot.ammo.heavy = 9
    expect(fired(heavy).has('heavy')).toBe(true)
    const close = duel(15)
    close.bot.ammo.heavy = 9
    expect(fired(close).has('heavy')).toBe(false)
  })
  it('take a Piercer to a shield of 20 or more, and treat it as any other shell otherwise', () => {
    const d = duel()
    d.bot.ammo.piercer = 2; d.bot.ammo.heavy = 9
    d.foe.shield = 20
    expect([...fired(d)]).toEqual(['piercer'])
    d.foe.shield = 19
    const mixed = fired(d)
    expect(mixed.has('heavy')).toBe(true)
    expect(mixed.has('slug')).toBe(true)
  })
  it('do not think of the Piercer on the lowest skill', () => {
    const d = duel()
    d.bot.bot = 1
    d.bot.ammo.piercer = 2
    d.foe.shield = 40
    expect(fired(d).has('slug')).toBe(true)
  })
  /** a wall across the middle, too high for anything to be lobbed over */
  const walled = (d: ReturnType<typeof duel>) => {
    const t = d.m.world!.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (Math.abs(-HALF + x * t.cell) < 6) t.h[z * t.n + x] = 400
    return d
  }
  it('cut at ground that is in the way with a Furrow, when they hold one', () => {
    const d = walled(duel())
    d.bot.ammo.furrow = 2; d.bot.ammo.heavy = 9
    expect([...fired(d, 30)]).toEqual(['furrow'])
    d.bot.ammo.furrow = 0
    expect(fired(d, 30).has('furrow')).toBe(false)
  })
  it('fire a Furrow as an ordinary shell when nothing is in the way', () => {
    const d = duel()
    d.bot.ammo.furrow = 2
    const all = fired(d)
    expect(all.has('furrow')).toBe(true)
    expect(all.has('slug')).toBe(true)
  })
  it('land a Dropshot near the target, allowing for its drop', () => {
    const d = duel()
    d.bot.ammo.dropshot = 9
    d.me.shots = 6
    let seen = 0
    for (let s = 1; s <= 60; s++) {
      const a = botAim(d.m, d.bot.id, makeRng(s))
      if (a.weapon !== 'dropshot') continue
      seen++
      const land = predictLanding(d.m.world!, d.me, a)!
      expect(Math.hypot(land.x - d.foe.pos.x, land.z - d.foe.pos.z)).toBeLessThan(3.5)
    }
    expect(seen).toBeGreaterThan(5)
  })
  it('do not throw a Dropshot at a place it cannot reach', () => {
    const d = duel(200)
    d.bot.ammo.dropshot = 9
    expect([...fired(d)]).toEqual(['slug'])
  })
  it('buy each of the four somewhere along a long match', () => {
    const { m, bot } = duel()
    const seen = new Set<string>()
    for (let round = 1; round <= 20; round++) { m.round = round; bot.money = 9000; for (const id of botShop(m, bot.id)) seen.add(id) }
    for (const id of ['breaker', 'piercer', 'dropshot', 'furrow']) expect(seen.has(id), id).toBe(true)
  })
})
