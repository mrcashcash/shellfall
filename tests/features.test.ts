import { describe, expect, it } from 'vitest'
import { IDLE_TURN_SECS, GRAVITY, KILL_BONUS, MAX_SPEED, SEA_RISE, START_MONEY, SUDDEN_DEATH_CYCLES, SURVIVE_BONUS, WATER_LEVEL, WIND_MAX } from '../src/shared/constants'
import { botAim, botBanter, botDrive, botGear } from '../src/shared/bot'
import { MAPS, SYSTEM, apply, createMatch, publicView, type Effect, type Match } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { muzzle, resolveShot } from '../src/shared/sim'
import { flatTerrain, generateTerrain, heightAt } from '../src/shared/terrain'
import type { Aim, SimEvent } from '../src/shared/types'
import { BODIES } from '../src/shared/weapons'
import { aim, flatWorld } from './helpers'

/** where a plain 45-degree, power 50 shot from the first tank comes down */
function simLanding(w: ReturnType<typeof flatWorld>): number {
  const b = resolveShot(w, 'a', aim('slug', 50), makeRng(1)).find(e => e.k === 'blast')
  return b && b.k === 'blast' ? b.pos.x : 0
}

const T0 = 1_000_000
const slug = (power = 50, elevation = 45, heading = 0): Aim => ({ weapon: 'slug', power, elevation, heading })
function lobby(...ids: string[]): Match {
  const m = createMatch('ABCDE', 123)
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  return m
}
function started(...ids: string[]): Match {
  const m = lobby(...ids)
  apply(m, ids[0], { a: 'start' }, T0)
  return m
}
/** Flat calm arena with steady wind, tanks laid out by hand; `first` is to move. */
function arena(m: Match, first: string, at: Record<string, [number, number]>): void {
  const w = m.world!
  w.terrain = flatTerrain(10)
  w.wind = { x: 0, y: 0, z: 0 }
  m.nextWind = undefined
  m.crates = []
  for (const t of w.tanks) {
    const p = at[t.id]
    if (p) t.pos = { x: p[0], y: 10, z: p[1] }
    t.chutes = 0; t.shield = 0
  }
  m.turn = m.order.indexOf(first)
  m.fires = []
}
function landingX(m: Match, id: string, power: number): number {
  const t = m.world!.tanks.find(k => k.id === id)!
  t.heading = 0; t.elevation = 45
  const mz = muzzle(t), v = (power / 100) * MAX_SPEED * Math.SQRT1_2
  return mz.x + v * ((v + Math.sqrt(v * v + 2 * GRAVITY * (mz.y - 10))) / GRAVITY)
}
const rejects = (fx: Effect[]) => fx.filter(e => e.e === 'reject').length
const player = (m: Match, id: string) => m.players.find(p => p.id === id)!
const tank = (m: Match, id: string) => m.world!.tanks.find(t => t.id === id)!

describe('teams', () => {
  it('splits the room into two sides and lets a player change side in the lobby', () => {
    const m = lobby('a', 'b', 'c', 'd')
    apply(m, 'a', { a: 'config', config: { teams: true } }, T0)
    expect(m.players.map(p => p.team)).toEqual([0, 1, 0, 1])
    apply(m, 'b', { a: 'setup', team: 0 }, T0)
    expect(player(m, 'b').team).toBe(0)
    expect(rejects(apply(m, 'b', { a: 'setup', team: 5 as never }, T0))).toBe(1)
  })
  it('will not start with everyone on one side', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { teams: true } }, T0)
    apply(m, 'b', { a: 'setup', team: 0 }, T0)
    expect(rejects(apply(m, 'a', { a: 'start' }, T0))).toBe(1)
  })
  it('ends the round when one side is wiped out and pays every survivor', () => {
    const m = lobby('a', 'b', 'c')
    apply(m, 'a', { a: 'config', config: { teams: true } }, T0) // a,c against b
    apply(m, 'a', { a: 'start' }, T0)
    arena(m, 'a', { a: [0, 0], c: [0, 60] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x, 0], c: [0, 60] })
    tank(m, 'b').hp = 5
    const before = player(m, 'c').money
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('shop')
    expect(m.lastTeam).toBe(0)
    expect(player(m, 'c').money).toBeGreaterThanOrEqual(before + SURVIVE_BONUS)
  })
  it('treats hitting a team-mate like hitting yourself', () => {
    const m = lobby('a', 'b', 'c')
    apply(m, 'a', { a: 'config', config: { teams: true } }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    arena(m, 'a', { a: [0, 0], b: [-100, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [-100, 0], c: [x, 0] })
    tank(m, 'c').hp = 5
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    expect(player(m, 'a').money).toBeLessThan(START_MONEY)
    expect(player(m, 'a').kills).toBe(0)
    expect(player(m, 'a').money).toBeLessThan(START_MONEY + KILL_BONUS)
  })
  it('keeps bots from aiming at their own side', () => {
    const m = lobby('a')
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'a', { a: 'config', config: { teams: true } }, T0) // a + bot2 against bot1
    apply(m, 'a', { a: 'start' }, T0)
    const [, b1, b2] = m.players.map(p => p.id)
    arena(m, b2, { a: [20, 0], [b1]: [-80, 0], [b2]: [0, 0] })
    for (let i = 0; i < 6; i++) expect(Math.cos(botAim(m, b2, makeRng(i + 1)).heading)).toBeLessThan(0)
  })
})

describe('gear used during a turn', () => {
  it('teleports the tank to dry, open ground and nowhere else', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [50, 0] })
    player(m, 'a').items.teleport = 2
    expect(rejects(apply(m, 'a', { a: 'use', item: 'teleport', x: 50, z: 1 }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'use', item: 'teleport', x: 9999, z: 0 }, T0))).toBe(1)
    const fx = apply(m, 'a', { a: 'use', item: 'teleport', x: -30, z: 20 }, T0)
    expect(fx.some(e => e.e === 'moved')).toBe(true)
    expect(tank(m, 'a').pos).toMatchObject({ x: -30, z: 20, y: 10 })
    expect(player(m, 'a').items.teleport).toBe(1)
    expect(rejects(apply(m, 'b', { a: 'use', item: 'teleport', x: 0, z: 0 }, T0))).toBe(1)
  })
  it('stills the wind for the rest of the turn', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [50, 0] })
    m.world!.wind = { x: 5, y: 0, z: 0 }
    expect(rejects(apply(m, 'a', { a: 'use', item: 'calm' }, T0))).toBe(1)
    player(m, 'a').items.calm = 1
    apply(m, 'a', { a: 'use', item: 'calm' }, T0)
    expect(m.world!.wind).toEqual({ x: 0, y: 0, z: 0 })
    expect(player(m, 'a').items.calm).toBe(0)
  })
  it('sets up a decoy that draws fire but never counts as a survivor', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [60, 0] })
    player(m, 'a').items.decoy = 1
    expect(rejects(apply(m, 'a', { a: 'use', item: 'decoy', x: 120, z: 0 }, T0))).toBe(1) // too far away
    apply(m, 'a', { a: 'use', item: 'decoy', x: 10, z: 12 }, T0)
    const d = m.world!.tanks.find(t => t.decoy)!
    expect(d.decoy).toBe('a')
    expect(publicView(m, T0, false).tanks.some(t => t.decoy === 'a')).toBe(true)
    tank(m, 'b').hp = 5
    apply(m, 'a', { a: 'fire', aim: slug(50, 45, 0) }, T0)
    tank(m, 'b').alive = false
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('shop')
    expect(m.lastSurvivor).toBe('a')
  })
  it('pays nothing for shooting a decoy', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [-100, 0] })
    const x = landingX(m, 'a', 50)
    player(m, 'b').items.decoy = 1
    m.turn = m.order.indexOf('b')
    apply(m, 'b', { a: 'use', item: 'decoy', x: -90, z: 0 }, T0)
    m.world!.tanks.find(t => t.decoy)!.pos = { x, y: 10, z: 0 }
    m.turn = m.order.indexOf('a')
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    expect(player(m, 'a').money).toBe(START_MONEY)
    expect(player(m, 'a').kills).toBe(0)
  })
  it('lays a mine that goes off under the next enemy to drive onto it', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [4, 0] })
    player(m, 'a').items.mine = 1
    apply(m, 'a', { a: 'use', item: 'mine' }, T0)
    expect(m.mines).toHaveLength(1)
    // only the owner is told where it is
    expect(publicView(m, T0, false, 'a').mines).toHaveLength(1)
    expect(publicView(m, T0, false, 'b').mines).toHaveLength(0)
    tank(m, 'a').pos = { x: -40, y: 10, z: 0 }
    m.turn = m.order.indexOf('b')
    tank(m, 'b').fuel = 30
    const fx = apply(m, 'b', { a: 'drive', dx: -2, dz: 0 }, T0)
    expect(fx.some(e => e.e === 'burn')).toBe(true)
    expect(tank(m, 'b').hp).toBeLessThan(100)
    expect(m.mines).toHaveLength(0)
    expect(player(m, 'a').money).toBeGreaterThan(START_MONEY)
  })
})

describe('wind, sea and maps', () => {
  it('tells everyone the next wind and moves to it when the turn passes', () => {
    const m = started('a', 'b')
    const next = { ...m.nextWind! }
    expect(publicView(m, T0, false).nextWind).toEqual(next)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.world!.wind).toEqual(next)
    expect(Math.hypot(m.nextWind!.x, m.nextWind!.z)).toBeLessThanOrEqual(WIND_MAX + 1e-6)
    expect(m.nextWind).not.toEqual(next)
  })
  it('raises the sea once a round drags on, and drowns tanks left below it', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    m.world!.terrain = flatTerrain(WATER_LEVEL + 3)
    for (const t of m.world!.tanks) t.pos.y = WATER_LEVEL + 3
    for (let i = 0; i < SUDDEN_DEATH_CYCLES * 2; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.phase).toBe('playing')
    expect(m.world!.water ?? WATER_LEVEL).toBeLessThanOrEqual(WATER_LEVEL + SEA_RISE)
    for (let i = 0; i < 4; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(publicView(m, T0, false).water).toBeGreaterThan(WATER_LEVEL + 3)
    for (let i = 0; i < 12 && m.phase === 'playing'; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.phase).toBe('shop')
  })
  it('builds a different kind of land for each map and always starts tanks on dry ground', () => {
    const mean = (h: Float32Array) => h.reduce((s, v) => s + v, 0) / h.length
    const wet = (h: Float32Array) => h.filter(v => v < WATER_LEVEL).length / h.length
    const land = Object.fromEntries(MAPS.map(id => [id, generateTerrain(makeRng(7), id).h]))
    expect(wet(land.islands)).toBeGreaterThan(0.3)
    expect(wet(land.hills)).toBeLessThan(0.05)
    expect(Math.max(...land.plains) - Math.min(...land.plains)).toBeLessThan(30)
    expect(Math.max(...land.peaks)).toBeGreaterThan(Math.max(...land.plains) + 25)
    expect(mean(land.canyon)).not.toBeCloseTo(mean(land.hills), 0)
    for (const map of MAPS) {
      const m = lobby('a', 'b', 'c', 'd')
      expect(rejects(apply(m, 'a', { a: 'config', config: { map } }, T0))).toBe(0)
      apply(m, 'a', { a: 'start' }, T0)
      for (const t of m.world!.tanks) expect(heightAt(m.world!.terrain, t.pos.x, t.pos.z)).toBeGreaterThan(WATER_LEVEL + 1)
    }
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { map: 'moon' as never } }, T0)
    expect(m.config.map).toBe('hills')
  })
})

describe('bots and the last shot', () => {
  it('sometimes sends a sharp bot after a crate', () => {
    const m = lobby('a')
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players[1].id
    arena(m, bot, { a: [-90, 0], [bot]: [0, 0] })
    m.crates = [{ id: 1, x: 40, z: 0 }]
    let east = 0
    for (let i = 0; i < 40; i++) if (Math.cos(botAim(m, bot, makeRng(i + 1)).heading) > 0.5) east++
    expect(east).toBeGreaterThan(2)
    expect(east).toBeLessThan(30)
  })
  it('marks the shot that ends the round so it can be shown off', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x, 0] })
    tank(m, 'b').hp = 5
    const fx = apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    const shot = fx.find(e => e.e === 'shot') as Extract<Effect, { e: 'shot' }>
    expect(shot.final).toBe(true)
    arena(m, 'a', { a: [0, 0], b: [-100, 0] })
  })
})

describe('bots with gear', () => {
  function botMatch() {
    const m = lobby('a')
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players[1].id
    arena(m, bot, { a: [60, 0], [bot]: [0, 0] })
    return { m, bot }
  }
  it('does nothing special with empty pockets', () => {
    const { m, bot } = botMatch()
    expect(botGear(m, bot, makeRng(1))).toBeNull()
  })
  it('stills a strong wind before shooting', () => {
    const { m, bot } = botMatch()
    player(m, bot).items.calm = 1
    m.world!.wind = { x: 1, y: 0, z: 0 }
    expect(botGear(m, bot, makeRng(1))).toBeNull()
    m.world!.wind = { x: 6.5, y: 0, z: 0 }
    expect(botGear(m, bot, makeRng(1))).toEqual({ a: 'use', item: 'calm' })
  })
  it('jumps away when badly hurt, to somewhere the match accepts', () => {
    const { m, bot } = botMatch()
    player(m, bot).items.teleport = 1
    tank(m, bot).hp = 25
    const act = botGear(m, bot, makeRng(3))!
    expect(act).toMatchObject({ a: 'use', item: 'teleport' })
    expect(rejects(apply(m, bot, act, T0))).toBe(0)
    expect(Math.hypot(tank(m, bot).pos.x - 60, tank(m, bot).pos.z)).toBeGreaterThan(60)
  })
  it('sets up a decoy once it has taken a beating, and lays a mine when an enemy is near', () => {
    const { m, bot } = botMatch()
    player(m, bot).items.decoy = 1
    tank(m, bot).hp = 55
    const act = botGear(m, bot, makeRng(5))!
    expect(act).toMatchObject({ a: 'use', item: 'decoy' })
    expect(rejects(apply(m, bot, act, T0))).toBe(0)
    expect(botGear(m, bot, makeRng(5))).toBeNull()
    player(m, bot).items.mine = 1
    tank(m, 'a').pos = { x: 25, y: 10, z: 0 }
    expect(botGear(m, bot, makeRng(5))).toEqual({ a: 'use', item: 'mine' })
  })
})

describe('match statistics', () => {
  it('counts shots, hits, damage, the best shot and crates for the results screen', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [-100, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x, 0] })
    m.crates = [{ id: 1, x: x + 2, z: 0 }]
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    const s = player(m, 'a').stats!
    expect(s.shots).toBe(1)
    expect(s.hits).toBe(1)
    expect(s.dmg).toBeGreaterThan(10)
    expect(s.best).toBe(s.dmg)
    expect(s.crates).toBe(1)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    m.turn = m.order.indexOf('a')
    m.phase = 'playing'
    apply(m, 'a', { a: 'fire', aim: slug(50, 45, Math.PI) }, T0)
    expect(player(m, 'a').stats).toMatchObject({ shots: 2, hits: 1 })
  })
})

describe('rough edges', () => {
  it('takes a decoy down with the tank that set it up', () => {
    const m = started('a', 'b', 'c')
    arena(m, 'a', { a: [0, 0], b: [60, 0], c: [-60, 0] })
    player(m, 'b').items.decoy = 1
    m.turn = m.order.indexOf('b')
    apply(m, 'b', { a: 'use', item: 'decoy', x: 70, z: 10 }, T0)
    apply(m, 'b', { a: 'fire', aim: slug(20, 45, 1.5) }, T0)
    tank(m, 'b').alive = false
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.world!.tanks.find(t => t.decoy === 'b')!.alive).toBe(false)
  })
  it('gives a player who keeps letting the clock run out a short turn until they act again', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    for (let i = 0; i < 4; i++) apply(m, SYSTEM, { a: 'timeout' }, T0) // a, b, a, b all idle
    expect(m.order[m.turn]).toBe('a')
    expect(m.turnEndsAt).toBe(T0 + IDLE_TURN_SECS * 1000)
    apply(m, 'a', { a: 'fire', aim: slug(30, 45, Math.PI) }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0) // b idles a third time
    expect(m.order[m.turn]).toBe('a')
    expect(m.turnEndsAt).toBe(T0 + m.config.turnSecs * 1000)
  })
  it('gives a host who reloads in the lobby their seat, colour, tank and host role back', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', color: 0xc77dff, body: 3 }, T0)
    apply(m, SYSTEM, { a: 'connected', id: 'a', on: false }, T0)
    expect(m.hostId).toBe('b')
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0 + 5000)
    expect(player(m, 'a')).toMatchObject({ color: 0xc77dff, body: 3 })
    expect(m.hostId).toBe('a')
    // but not after a long absence
    apply(m, SYSTEM, { a: 'connected', id: 'a', on: false }, T0 + 6000)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0 + 6000 + 10 * 60_000)
    expect(m.hostId).toBe('b')
  })
})

describe('new shells', () => {
  it('a Seeker bends its fall toward a tank it would otherwise miss', () => {
    const plain = flatWorld(['a', 0, 0], ['b', 0, 0])
    const x = simLanding(plain)
    const miss = flatWorld(['a', 0, 0], ['b', x, 9])
    const evs = resolveShot(miss, 'a', aim('slug', 50), makeRng(1))
    expect(evs.some(e => e.k === 'hit' && e.tank === 'b' && e.dmg > 15)).toBe(false)
    const w = flatWorld(['a', 0, 0], ['b', x, 9])
    const hit = resolveShot(w, 'a', aim('seeker', 50), makeRng(1)).find(e => e.k === 'hit' && e.tank === 'b')
    expect(hit && hit.k === 'hit' && hit.dmg).toBeGreaterThan(20)
  })
  it('a Seeker never turns back on the tank that fired it', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('seeker', 50), makeRng(1))
    expect(evs.some(e => e.k === 'hit')).toBe(false)
  })
  it('a Trident lands three shells side by side', () => {
    const w = flatWorld(['a', 0, 0])
    const blasts = resolveShot(w, 'a', aim('trident', 60), makeRng(1)).filter(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>[]
    expect(blasts).toHaveLength(3)
    const zs = blasts.map(b => b.pos.z).sort((p, q) => p - q)
    expect(zs[2] - zs[0]).toBeGreaterThan(8)
    expect(zs[2] - zs[0]).toBeLessThan(30)
    expect(Math.abs(zs[1])).toBeLessThan(1)
  })
})

describe('tank bodies', () => {
  function roundWith(body: number, items: Partial<Record<'fuel' | 'chute', number>> = {}) {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', body }, T0)
    Object.assign(player(m, 'a').items, items)
    apply(m, 'a', { a: 'start' }, T0)
    return tank(m, 'a')
  }
  it('gives each body its own strengths', () => {
    const plain = roundWith(0)
    expect(plain).toMatchObject({ hp: 100, max: 100, fuel: 0 })
    expect(roundWith(1)).toMatchObject({ hp: 112, max: 112, fuel: 0 })
    expect(roundWith(2)).toMatchObject({ hp: 95, max: 95, fuel: 25 })
    expect(roundWith(3)).toMatchObject({ hp: 96, max: 96, chutes: plain.chutes + 1 })
    expect(roundWith(2, { fuel: 30 }).fuel).toBe(55)
    expect(BODIES).toHaveLength(4)
  })
  it('repairs a heavy tank up to its own full hull, not past it', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', body: 1 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    arena(m, 'b', { a: [0, 0], b: [100, 0] })
    player(m, 'a').items.repair = 1
    tank(m, 'a').hp = 70
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.order[m.turn]).toBe('a')
    expect(tank(m, 'a').hp).toBe(110)
  })
})

describe('match options', () => {
  it('a compact map is one island in the middle, and everyone starts on it', () => {
    const m = lobby('a', 'b', 'c', 'd')
    expect(rejects(apply(m, 'a', { a: 'config', config: { size: 'compact' } }, T0))).toBe(0)
    apply(m, 'a', { a: 'start' }, T0)
    const w = m.world!
    for (let x = -126; x <= 126; x += 6) for (let z = -126; z <= 126; z += 6) {
      if (Math.hypot(x, z) > 96) expect(heightAt(w.terrain, x, z)).toBeLessThan(WATER_LEVEL)
    }
    for (const t of w.tanks) {
      expect(Math.hypot(t.pos.x, t.pos.z)).toBeLessThan(62)
      expect(t.pos.y).toBeGreaterThan(WATER_LEVEL + 2)
    }
    expect(publicView(m, T0, false).config.size).toBe('compact')
  })
  it('lets the host choose the starting money, from the amounts on offer only', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { cash: 4000 } }, T0)
    apply(m, 'a', { a: 'config', config: { cash: 123456 } }, T0)
    apply(m, 'b', { a: 'config', config: { cash: 800 } }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    expect(player(m, 'a').money).toBe(4000)
    expect(player(m, 'b').money).toBe(4000)
  })
})

describe('bot banter', () => {
  const death = (tank: string, by: string): SimEvent => ({ k: 'death', t: 1, tank, by })
  function withBot() {
    const m = lobby('a')
    apply(m, 'a', { a: 'addBot', skill: 2 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    return { m, bot: m.players[1] }
  }
  it('has a bot say something when it knocks a tank out, and when a player knocks it out', () => {
    const { m, bot } = withBot()
    const brag = botBanter(m, [death('a', bot.id)], makeRng(1))!
    expect(brag).toMatchObject({ from: bot.id, name: bot.name })
    expect(brag.text.length).toBeGreaterThan(2)
    expect(botBanter(m, [death(bot.id, 'a')], makeRng(1))).toMatchObject({ from: bot.id })
  })
  it('stays quiet when nothing happened or no bot was involved', () => {
    const { m, bot } = withBot()
    expect(botBanter(m, [{ k: 'miss', t: 1 }], makeRng(1))).toBeNull()
    expect(botBanter(m, [death(bot.id, bot.id)], makeRng(1))).toBeNull()
    const humans = started('a', 'b')
    expect(botBanter(humans, [death('a', 'b')], makeRng(1))).toBeNull()
  })
})

describe('airburst aim', () => {
  it('rains its fragments around the spot a plain shell from the same aim would hit', () => {
    const plain = flatWorld(['a', 0, 0])
    const x = (resolveShot(plain, 'a', aim('slug', 60), makeRng(1)).find(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>).pos.x
    const w = flatWorld(['a', 0, 0], ['b', x, 0])
    const evs = resolveShot(w, 'a', aim('airburst', 60), makeRng(1))
    const blasts = evs.filter(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>[]
    const mid = blasts.reduce((s, b) => s + b.pos.x, 0) / blasts.length
    expect(Math.abs(mid - x)).toBeLessThan(5)
    expect(evs.some(e => e.k === 'hit' && e.tank === 'b')).toBe(true)
  })
})

describe('bots that drive', () => {
  function onSlope() {
    const m = lobby('a')
    apply(m, 'a', { a: 'addBot', skill: 2 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players[1].id
    arena(m, bot, { a: [80, 0], [bot]: [0, 0] })
    // a gentle ramp rising toward +x, with the sea lapping at the bot's tracks
    const w = m.world!
    for (let z = 0; z < w.terrain.n; z++) for (let x = 0; x < w.terrain.n; x++) w.terrain.h[z * w.terrain.n + x] = 3 + x * 0.12
    for (const t of w.tanks) t.pos.y = heightAt(w.terrain, t.pos.x, t.pos.z)
    return { m, bot }
  }
  it('drives uphill when the water is close and it has fuel', () => {
    const { m, bot } = onSlope()
    m.world!.water = tank(m, bot).pos.y - 0.5
    tank(m, bot).fuel = 20
    const step = botDrive(m, bot)!
    expect(step).toMatchObject({ a: 'drive' })
    expect(step.dx).toBeGreaterThan(1)
    const before = tank(m, bot).pos.y
    expect(rejects(apply(m, bot, step, T0))).toBe(0)
    expect(tank(m, bot).pos.y).toBeGreaterThan(before)
  })
  it('stays put when it is high and dry, or has no fuel', () => {
    const { m, bot } = onSlope()
    tank(m, bot).fuel = 20
    expect(botDrive(m, bot)).toBeNull()
    m.world!.water = tank(m, bot).pos.y - 0.5
    tank(m, bot).fuel = 0
    expect(botDrive(m, bot)).toBeNull()
  })
})

describe('whole matches', () => {
  it('plays bot-only matches to the end on every map without sticking', () => {
    for (const [i, map] of MAPS.entries()) {
      let now = T0
      const m = createMatch('ABCDE', 500 + i * 101)
      apply(m, SYSTEM, { a: 'join', id: 'h', name: 'H' }, now)
      for (let k = 0; k < 3; k++) apply(m, 'h', { a: 'addBot', skill: ((k % 3) + 1) as 1 | 2 | 3 }, now)
      apply(m, 'h', { a: 'config', config: { map, rounds: 3, teams: i % 2 === 1, size: i === 2 ? 'compact' : 'full' } }, now)
      m.players[0].bot = 2
      apply(m, 'h', { a: 'start' }, now)
      let guard = 0
      while (m.phase !== 'over' && guard++ < 3000) {
        now += 1000
        if (m.phase === 'playing') {
          const id = m.order[m.turn]
          const move = botDrive(m, id)
          if (move) apply(m, id, move, now)
          const gear = m.phase === 'playing' && m.order[m.turn] === id ? botGear(m, id, makeRng(guard)) : null
          if (gear) apply(m, id, gear, now)
          if (m.phase !== 'playing' || m.order[m.turn] !== id) continue
          const fx = apply(m, id, { a: 'fire', aim: botAim(m, id, makeRng(guard * 7)) }, now)
          if (rejects(fx)) apply(m, SYSTEM, { a: 'timeout' }, now)
          expect(JSON.stringify(fx)).not.toMatch(/NaN|null,null/)
        } else if (m.phase === 'resolving') apply(m, SYSTEM, { a: 'resolved' }, now)
        else if (m.phase === 'shop') { now += 200_000; apply(m, SYSTEM, { a: 'timeout' }, now) }
      }
      expect(m.phase, `map ${map}`).toBe('over')
    }
  })
})
