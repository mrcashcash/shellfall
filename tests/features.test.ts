import { describe, expect, it } from 'vitest'
import { CAPTURE_POINTS, RANGE_SHOTS, RANGE_SHOT_BONUS, RANGE_TARGETS, RANGE_TARGET_POINTS, HILL_FUEL, HILL_POINTS, IDLE_TURN_SECS, SEAT_HOLD_MS, GRAVITY, KILL_BONUS, MAX_SPEED, MONEY_PER_DMG, SEA_RISE, START_MONEY, SUDDEN_DEATH_CYCLES, SURVIVE_BONUS, WATER_LEVEL, WIND_MAX } from '../src/shared/constants'
import { botAim, botBanter, botDrive, botGear } from '../src/shared/bot'
import { LEVELS, levelActions, stars } from '../src/shared/campaign'
import { currentPlayerId, DEFAULT_RULES, MAPS, SYSTEM, apply, applyModeDefaults, createMatch, mapPhysics, publicView, settlePicks, type Effect, type Match } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { muzzle, resolveShot, type World } from '../src/shared/sim'
import { flatTerrain, generateTerrain, heightAt } from '../src/shared/terrain'
import type { Aim, SimEvent, Struct } from '../src/shared/types'
import { BODIES, DIRECT_CASH, DIRECT_DAMAGE, SHIELD_POINTS, TRACK_FUEL, UPGRADES, WEAPONS, arcShare } from '../src/shared/weapons'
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

it('applies the room balance to shop purchases, refunds, tank upgrades and shots', () => {
  const m = lobby('a', 'b')
  const a = m.players[0]
  a.member = true
  m.config.prices = 200
  m.config.balance = {
    weapons: { heavy: { price: 25, pack: 5, dmg: 90, blast: 10, dig: 0 } },
    upgrades: { armour: { price1: 75, step: 25 } },
  }
  apply(m, 'a', { a: 'start' }, T0)
  expect(m.phase).toBe('shop')
  const cash = a.money, ammo = a.ammo.heavy
  apply(m, 'a', { a: 'buy', item: 'heavy' }, T0)
  expect(a.money).toBe(cash - 50)
  expect(a.ammo.heavy).toBe(ammo + 5)
  apply(m, 'a', { a: 'undo' }, T0)
  expect(a.money).toBe(cash)
  expect(a.ammo.heavy).toBe(ammo)
  apply(m, 'a', { a: 'buy', item: 'armour' }, T0)
  expect(a.money).toBe(cash - 150)
  apply(m, SYSTEM, { a: 'timeout' }, T0)
  expect(m.world!.tanks.find(t => t.id === 'a')!.hp).toBe(BODIES[a.body].hp + 25)

  const shot = aim('heavy', 50)
  const world = flatWorld(['a', -65, 0])
  const landing = resolveShot(world, 'a', shot, makeRng(1)).find(e => e.k === 'blast')!
  const plain = flatWorld(['a', -65, 0], ['b', landing.pos.x, 0])
  const tuned = { ...flatWorld(['a', -65, 0], ['b', landing.pos.x, 0]), balance: m.world!.balance }
  const events = resolveShot(tuned, 'a', shot, makeRng(1))
  resolveShot(plain, 'a', shot, makeRng(1))
  expect(events.find(e => e.k === 'blast')).toMatchObject({ r: 10 })
  expect(events.some(e => e.k === 'terrain')).toBe(false)
  expect(tuned.tanks[1].hp).toBeLessThan(plain.tanks[1].hp)
})

it('applies configured gear to purchases, refunds, round setup and active turns', () => {
  const m = lobby('a', 'b'), a = m.players[0]
  a.member = true
  a.body = 0
  m.config.prices = 200
  m.config.balance = { gear: {
    shield: { price: 30, points: 27 },
    fuel: { price: 20, units: 16 },
    repair: { price: 10, pack: 2, points: 18, threshold: 25 },
    cell: { price: 35, points: 55 },
    calm: { percent: 50 },
  } }
  apply(m, 'a', { a: 'start' }, T0)
  const cash = a.money
  apply(m, 'a', { a: 'buy', item: 'fuel' }, T0)
  expect(a.money).toBe(cash - 40)
  expect(a.items.fuel).toBe(16)
  apply(m, 'a', { a: 'undo' }, T0)
  expect(a.money).toBe(cash)
  expect(a.items.fuel).toBe(0)
  for (const item of ['shield', 'fuel', 'repair', 'cell'] as const) apply(m, 'a', { a: 'buy', item }, T0)
  expect(a.money).toBe(cash - 190)
  expect(a.items.repair).toBe(2)
  apply(m, SYSTEM, { a: 'timeout' }, T0)
  const tank = m.world!.tanks.find(t => t.id === 'a')!
  expect(tank).toMatchObject({ fuel: 16, shield: 27 })
  arena(m, 'b', { a: [-30, 0], b: [30, 0] })
  tank.hp = tank.max! - 30
  apply(m, SYSTEM, { a: 'timeout' }, T0 + 1000)
  expect(tank.hp).toBe(tank.max! - 12)
  expect(a.items.repair).toBe(1)
  apply(m, 'a', { a: 'use', item: 'cell' }, T0 + 1000)
  expect(tank.shield).toBe(55)
  a.items.calm = 1
  m.world!.wind = { x: 8, y: 0, z: 4 }
  apply(m, 'a', { a: 'use', item: 'calm' }, T0 + 1000)
  expect(m.world!.wind).toEqual({ x: 4, y: 0, z: 2 })
})

it('enforces the configured spotting limit without ending the turn', () => {
  const m = lobby('a', 'b'), a = m.players[0]
  m.config.balance = { gear: { spotting: { limit: 2 } } }
  apply(m, 'a', { a: 'start' }, T0)
  arena(m, 'a', { a: [-30, 0], b: [30, 0] })
  a.items.spotting = 3
  const spot = () => apply(m, 'a', { a: 'use', item: 'spotting' }, T0)
  expect(spot().some(e => e.e === 'shot')).toBe(true)
  apply(m, SYSTEM, { a: 'resolved' }, T0 + 1000)
  expect(publicView(m, T0 + 1000, false).spotLimitReached).toBe(false)
  expect(spot().some(e => e.e === 'shot')).toBe(true)
  apply(m, SYSTEM, { a: 'resolved' }, T0 + 2000)
  expect(currentPlayerId(m)).toBe('a')
  expect(publicView(m, T0 + 2000, false).spotLimitReached).toBe(true)
  expect(spot()).toEqual([{ e: 'reject', to: 'a', why: 'spotting limit reached' }])
  expect(a.items.spotting).toBe(1)
})

it('uses configured tank stats each round and keeps campaign defaults', () => {
  const m = lobby('a', 'b'), a = m.players[0]
  a.body = 0
  a.items.shield = 1
  a.upgrades = { armour: 1, ward: 1 }
  m.config.balance = { tanks: { wedge: { hp: 125, fuel: 29, shield: 15, chutes: 2, mend: 6 } } }
  apply(m, 'a', { a: 'start' }, T0)
  const tank = m.world!.tanks.find(t => t.id === 'a')!
  expect(tank).toMatchObject({ hp: 137, max: 137, fuel: 29, shield: 95, chutes: 3 })
  arena(m, 'b', { a: [-30, 0], b: [30, 0] })
  tank.hp = 100
  apply(m, SYSTEM, { a: 'timeout' }, T0 + 1000)
  expect(tank.hp).toBe(106)

  const campaign = lobby('a', 'b')
  campaign.config.balance = m.config.balance
  campaign.config.campaign = 0
  apply(campaign, 'a', { a: 'start' }, T0)
  expect(campaign.world!.tanks.find(t => t.id === 'a')).toMatchObject({ hp: 100, shield: 0, fuel: 0, chutes: 1 })
})

it('uses the selected map’s gravity and wind settings with the host presets', () => {
  const m = lobby('a', 'b')
  m.config.map = 'canyon'
  m.config.balance = { maps: { canyon: { gravity: 20, windMax: 2.5, windGust: 0 } } }
  m.config.rules = { ...DEFAULT_RULES, gravity: 'low', wind: 'wild' }
  apply(m, 'a', { a: 'start' }, T0)
  const force = ({ x, z }: { x: number; z: number }) => Math.hypot(x, z)
  expect(m.world!.gravity).toBe(12)
  expect(force(m.world!.wind)).toBeGreaterThan(0)
  expect(force(m.world!.wind)).toBeLessThanOrEqual(4)
  const initial = force(m.world!.wind)
  for (let i = 1; i <= 3; i++) {
    apply(m, SYSTEM, { a: 'timeout' }, T0 + i * 1000)
    expect(force(m.world!.wind)).toBeCloseTo(initial)
  }
  expect(mapPhysics({ ...m.config, map: 'hills' }).gravity).toBe(18)
  expect(mapPhysics({ ...m.config, custom: true }).gravity).toBe(18)
  expect(mapPhysics({ ...m.config, campaign: 0 }).gravity).toBe(18)
  expect(mapPhysics({ ...m.config, rules: { ...DEFAULT_RULES, wind: 'none' } }).windMax).toBe(0)
})

it('applies mode presets to seated players and restores ordinary settings when leaving the mode', () => {
  const m = lobby('a', 'b')
  m.config.cash = 800
  m.config.balance = { modes: { classic: { rounds: 1, cash: 2300 }, hill: { rounds: 6, turnSecs: 125, cash: 0 } } }
  applyModeDefaults(m)
  expect(m.config).toMatchObject({ rounds: 1, turnSecs: 40, cash: 2300 })
  apply(m, 'a', { a: 'config', config: { mode: 'hill' } }, T0)
  expect(m.config).toMatchObject({ rounds: 6, turnSecs: 125, cash: 0 })
  expect(m.players.map(p => p.money)).toEqual([0, 0])
  apply(m, 'a', { a: 'config', config: { turnSecs: 60 } }, T0)
  apply(m, 'a', { a: 'config', config: { mode: 'flag' } }, T0)
  expect(m.config).toMatchObject({ rounds: 5, turnSecs: 60, cash: 800 })
  expect(m.players.map(p => p.money)).toEqual([800, 800])
  apply(m, 'a', { a: 'config', config: { mode: 'classic', campaign: 0 } }, T0)
  expect(m.config).toMatchObject({ rounds: 5, turnSecs: 60, cash: 800 })
})

it('pays the configured combat and round rewards and ends at the configured round count', () => {
  const m = lobby('a', 'b')
  m.config.balance = { modes: { classic: {
    rounds: 1, turnSecs: 120, cash: 800,
    damageCash: 2, directCash: 11, knockoutCash: 13, surviveCash: 17,
    knockoutScore: 23, surviveScore: 54, roundCash: 19, catchUpCash: 7,
  } } }
  applyModeDefaults(m)
  apply(m, 'a', { a: 'start' }, T0)
  expect(m.turnEndsAt).toBe(T0 + 120_000)
  arena(m, 'a', { a: [0, 0] })
  const x = landingX(m, 'a', 50)
  arena(m, 'a', { a: [0, 0], b: [x, 0] })
  m.world!.tanks.find(t => t.id === 'b')!.hp = 5
  apply(m, 'a', { a: 'fire', aim: aim('slug', 50) }, T0)
  apply(m, SYSTEM, { a: 'resolved' }, T0)
  const [a, b] = m.players
  expect(m.phase).toBe('over')
  expect(a.money).toBe(800 + a.roundDmg! * 2 + 11 + 13 + 17 + 19)
  expect(a.score).toBe(a.roundDmg! + 23 + 54)
  expect(b.money).toBe(800 + 19 + 7)
})
function started(...ids: string[]): Match {
  const m = lobby(...ids)
  apply(m, ids[0], { a: 'start' }, T0)
  return m
}
/** Flat calm arena with steady wind, tanks laid out by hand; `first` is to move. */
function arena(m: Match, first: string, at: Record<string, [number, number]>): void {
  const w = m.world!
  w.terrain = flatTerrain(10)
  w.structs = []
  w.wind = { x: 0, y: 0, z: 0 }
  m.nextWind = undefined
  m.crates = []
  w.structs = []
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
    expect(roundWith(1)).toMatchObject({ hp: 106, max: 106, fuel: 0 })
    expect(roundWith(2)).toMatchObject({ hp: 95, max: 95, fuel: 25 })
    expect(roundWith(3)).toMatchObject({ hp: 96, max: 96, chutes: plain.chutes + 1 })
    expect(roundWith(2, { fuel: 30 }).fuel).toBe(55)
    expect(BODIES).toHaveLength(8)
  })
  it('repairs a heavy tank up to its own full hull, not past it', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', body: 1 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    arena(m, 'b', { a: [0, 0], b: [100, 0] })
    player(m, 'a').items.repair = 1
    tank(m, 'a').hp = 60
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.order[m.turn]).toBe('a')
    expect(tank(m, 'a').hp).toBe(100)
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

describe('review fixes', () => {
  it('gives a body its free fuel and chute each round without it piling up', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', body: 2 }, T0)
    apply(m, 'b', { a: 'setup', body: 3 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const first = { fuel: tank(m, 'a').fuel, chutes: tank(m, 'b').chutes }
    for (let round = 0; round < 2; round++) {
      arena(m, 'a', { a: [0, 0], b: [100, 0] })
      tank(m, 'a').fuel = first.fuel
      tank(m, 'b').chutes = first.chutes
      apply(m, 'a', { a: 'fire', aim: slug(20, 45, Math.PI) }, T0)
      tank(m, 'b').alive = false
      apply(m, SYSTEM, { a: 'resolved' }, T0)
      expect(m.phase).toBe('shop')
      apply(m, SYSTEM, { a: 'timeout' }, T0 + 500_000)
      expect(m.phase).toBe('playing')
      expect(tank(m, 'a').fuel).toBe(first.fuel)
      expect(tank(m, 'b').chutes).toBe(first.chutes)
    }
  })
  it('forgets held lobby seats once they are too old to give back', () => {
    const m = lobby('a')
    for (let i = 0; i < 5; i++) {
      apply(m, SYSTEM, { a: 'join', id: `x${i}`, name: 'X' }, T0)
      apply(m, SYSTEM, { a: 'connected', id: `x${i}`, on: false }, T0)
    }
    expect(Object.keys(m.held ?? {})).toHaveLength(5)
    apply(m, SYSTEM, { a: 'join', id: 'late', name: 'L' }, T0 + SEAT_HOLD_MS + 1)
    expect(Object.keys(m.held ?? {})).toHaveLength(0)
  })
})

describe('custom rules', () => {
  function withRules(rules: Record<string, unknown>, ...ids: string[]) {
    const m = lobby(...(ids.length ? ids : ['a', 'b']))
    expect(rejects(apply(m, 'a', { a: 'config', config: { rules } as never }, T0))).toBe(0)
    apply(m, 'a', { a: 'start' }, T0)
    return m
  }
  it('makes a shell fly further in low gravity and shorter in high', () => {
    const reach = (gravity: string) => {
      const m = withRules({ gravity })
      arena(m, 'a', { a: [0, 0], b: [0, 100] })
      const fx = apply(m, 'a', { a: 'fire', aim: slug(40) }, T0)
      const shot = fx.find(e => e.e === 'shot') as Extract<Effect, { e: 'shot' }>
      return (shot.events.find(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>).pos.x
    }
    expect(reach('low')).toBeGreaterThan(reach('normal') * 1.3)
    expect(reach('high')).toBeLessThan(reach('normal') * 0.8)
  })
  it('has no wind at all, ever, when wind is switched off', () => {
    const m = withRules({ wind: 'none' })
    expect(Math.hypot(m.world!.wind.x, m.world!.wind.z)).toBe(0)
    for (let i = 0; i < 6; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(Math.hypot(m.world!.wind.x, m.world!.wind.z)).toBe(0)
  })
  it('drops no crates when crates are off, and more when there are many', () => {
    expect(withRules({ crates: 'none' }).crates).toHaveLength(0)
    expect(withRules({ crates: 'many' }).crates!.length).toBeGreaterThan(withRules({}).crates!.length)
  })
  it('never raises the sea when sudden death is off, and raises it sooner when early', () => {
    const turns = (sudden: string) => {
      const m = withRules({ sudden })
      arena(m, 'a', { a: [0, 0], b: [100, 0] })
      for (let i = 0; i < 40; i++) { apply(m, SYSTEM, { a: 'timeout' }, T0); if ((m.world!.water ?? WATER_LEVEL) > WATER_LEVEL) return i }
      return Infinity
    }
    expect(turns('off')).toBe(Infinity)
    expect(turns('early')).toBeLessThan(turns('normal'))
  })
  it("takes banned shells out of the starting kit, the shop and what bots buy", () => {
    const m = withRules({ banned: ['heavy', 'sunfall', 'slug', 'nonsense'] })
    expect(m.config.rules!.banned).toEqual(['heavy', 'sunfall'])
    expect(player(m, 'a').ammo.heavy).toBe(0)
    expect(player(m, 'a').ammo.slug).toBeGreaterThan(0)
    m.phase = 'shop'
    player(m, 'a').money = 9000
    expect(rejects(apply(m, 'a', { a: 'buy', item: 'heavy' }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'buy', item: 'lance' }, T0))).toBe(0)
  })
  it('does not let a loader bring banned Heavy Slugs in, and does not sell one where they are banned', () => {
    const m = withRules({ banned: ['heavy'] })
    m.phase = 'shop'
    player(m, 'a').money = 9000
    expect(rejects(apply(m, 'a', { a: 'buy', item: 'loader' }, T0))).toBe(1)
    player(m, 'a').upgrades = { loader: 2 }
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 500_000)
    expect(m.phase).toBe('playing')
    expect(player(m, 'a').ammo.heavy).toBe(0)
    player(m, 'a').ammo.heavy = 1
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    expect(rejects(apply(m, 'a', { a: 'fire', aim: { ...slug(50), weapon: 'heavy' } }, T0))).toBe(1)
  })
  it('refuses rule values it does not know and keeps the old ones', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { rules: { gravity: 'high' } } as never }, T0)
    apply(m, 'a', { a: 'config', config: { rules: { gravity: 'sideways', wind: 7 } } as never }, T0)
    expect(m.config.rules).toMatchObject({ gravity: 'high', wind: 'normal' })
  })
})

describe('tank upgrades', () => {
  function shopping(...ids: string[]) {
    const m = lobby(...(ids.length ? ids : ['a', 'b']))
    apply(m, 'a', { a: 'start' }, T0)
    m.phase = 'shop'
    for (const p of m.players) p.money = 9000
    return m
  }
  const nextRound = (m: Match) => { apply(m, SYSTEM, { a: 'timeout' }, T0 + 500_000); expect(m.phase).toBe('playing') }

  it('sells each upgrade three times at rising prices and no more', () => {
    const m = shopping()
    for (const price of UPGRADES.armour.prices) {
      const before = player(m, 'a').money
      expect(rejects(apply(m, 'a', { a: 'buy', item: 'armour' }, T0))).toBe(0)
      expect(before - player(m, 'a').money).toBe(price)
    }
    expect(player(m, 'a').upgrades!.armour).toBe(3)
    expect(rejects(apply(m, 'a', { a: 'buy', item: 'armour' }, T0))).toBe(1)
  })
  it('gives armour as extra hull in every later round', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'armour' }, T0)
    apply(m, 'a', { a: 'buy', item: 'armour' }, T0)
    nextRound(m)
    expect(tank(m, 'a').hp).toBe(BODIES[player(m, 'a').body].hp + 2 * UPGRADES.armour.step)
    expect(tank(m, 'a').max).toBe(tank(m, 'a').hp)
  })
  it('throws a shell further from a longer barrel', () => {
    const reach = (levels: number) => {
      const m = shopping()
      for (let i = 0; i < levels; i++) apply(m, 'a', { a: 'buy', item: 'barrel' }, T0)
      nextRound(m)
      arena(m, 'a', { a: [0, 0], b: [0, 100] })
      const fx = apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
      const shot = fx.find(e => e.e === 'shot') as Extract<Effect, { e: 'shot' }>
      return (shot.events.find(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>).pos.x
    }
    expect(reach(3)).toBeGreaterThan(reach(0) * 1.2)
  })
  it('burns less fuel on better tracks', () => {
    const burnt = (levels: number) => {
      const m = shopping()
      for (let i = 0; i < levels; i++) apply(m, 'a', { a: 'buy', item: 'tracks' }, T0)
      apply(m, 'a', { a: 'buy', item: 'fuel' }, T0)
      nextRound(m)
      arena(m, 'a', { a: [0, 0], b: [100, 0] })
      const before = tank(m, 'a').fuel
      expect(rejects(apply(m, 'a', { a: 'drive', dx: 2, dz: 0 }, T0))).toBe(0)
      return before - tank(m, 'a').fuel
    }
    expect(burnt(2)).toBeLessThan(burnt(0) * 0.7)
  })
  it('hands a free Heavy Slug each round for every loader level, at full shop prices', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'loader' }, T0)
    apply(m, 'a', { a: 'buy', item: 'loader' }, T0)
    const before = player(m, 'a').money, had = player(m, 'a').ammo.heavy
    apply(m, 'a', { a: 'buy', item: 'heavy' }, T0)
    expect(before - player(m, 'a').money).toBe(WEAPONS.heavy.price)
    nextRound(m)
    expect(player(m, 'a').ammo.heavy).toBe(had + WEAPONS.heavy.pack + 2)
    expect(player(m, 'b').ammo.heavy).toBe(had)
  })
  it('puts a little fuel in the tank each round for every level of tracks', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'tracks' }, T0)
    apply(m, 'a', { a: 'buy', item: 'tracks' }, T0)
    nextRound(m)
    expect(tank(m, 'a').fuel - tank(m, 'b').fuel).toBe(2 * TRACK_FUEL)
  })
  it('makes a shield soak up more with a capacitor', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'ward' }, T0)
    apply(m, 'a', { a: 'buy', item: 'ward' }, T0)
    apply(m, 'a', { a: 'buy', item: 'shield' }, T0)
    apply(m, 'b', { a: 'buy', item: 'shield' }, T0)
    nextRound(m)
    expect(tank(m, 'b').shield).toBe(SHIELD_POINTS)
    expect(tank(m, 'a').shield).toBe(SHIELD_POINTS + 2 * UPGRADES.ward.step)
  })
  it('has the capacitor add to the shield a Bulwark raises by itself, and once only when one is bought as well', () => {
    const bulwark = BODIES.findIndex(b => b.name === 'Bulwark')
    const m = shopping()
    player(m, 'a').body = bulwark
    player(m, 'b').body = bulwark
    apply(m, 'a', { a: 'buy', item: 'ward' }, T0)
    apply(m, 'a', { a: 'buy', item: 'ward' }, T0)
    nextRound(m)
    expect(tank(m, 'b').shield).toBe(BODIES[bulwark].shield)
    expect(tank(m, 'a').shield).toBe(BODIES[bulwark].shield + 2 * UPGRADES.ward.step)
    const n = shopping()
    player(n, 'a').body = bulwark
    apply(n, 'a', { a: 'buy', item: 'ward' }, T0)
    apply(n, 'a', { a: 'buy', item: 'shield' }, T0)
    nextRound(n)
    expect(tank(n, 'a').shield).toBe(SHIELD_POINTS + BODIES[bulwark].shield + UPGRADES.ward.step)
  })
  it('gives a tank with a capacitor and no shield at all nothing', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'ward' }, T0)
    nextRound(m)
    expect(tank(m, 'a').shield).toBe(0)
  })
  it('mends a few hull points at the start of each of your turns, never past full', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'mender' }, T0)
    apply(m, 'a', { a: 'buy', item: 'mender' }, T0)
    nextRound(m)
    arena(m, 'b', { a: [0, 0], b: [100, 0] })
    const full = tank(m, 'a').max!
    tank(m, 'a').hp = 50
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 600_000)
    expect(m.order[m.turn]).toBe('a')
    expect(tank(m, 'a').hp).toBe(50 + 2 * UPGRADES.mender.step)
    tank(m, 'a').hp = full - 1
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 700_000)
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 800_000)
    expect(tank(m, 'a').hp).toBe(full)
  })
  it('shows more of the arc with a rangefinder', () => {
    expect(arcShare(0)).toBeCloseTo(0.15)
    expect(arcShare(3)).toBeGreaterThan(0.4)
    expect(arcShare(3)).toBeLessThan(0.6)
  })
  it('takes back the last thing bought, in turn, until you are ready', () => {
    const m = shopping()
    const start = player(m, 'a').money, heavy = player(m, 'a').ammo.heavy
    apply(m, 'a', { a: 'buy', item: 'heavy' }, T0)
    apply(m, 'a', { a: 'buy', item: 'armour' }, T0)
    apply(m, 'a', { a: 'buy', item: 'fuel' }, T0)
    expect(rejects(apply(m, 'a', { a: 'undo' }, T0))).toBe(0)
    expect(player(m, 'a').items.fuel ?? 0).toBe(0)
    expect(rejects(apply(m, 'a', { a: 'undo' }, T0))).toBe(0)
    expect(player(m, 'a').upgrades?.armour ?? 0).toBe(0)
    expect(rejects(apply(m, 'a', { a: 'undo' }, T0))).toBe(0)
    expect(player(m, 'a').ammo.heavy).toBe(heavy)
    expect(player(m, 'a').money).toBe(start)
    expect(rejects(apply(m, 'a', { a: 'undo' }, T0))).toBe(1)
    apply(m, 'a', { a: 'buy', item: 'heavy' }, T0)
    apply(m, 'a', { a: 'ready' }, T0)
    expect(rejects(apply(m, 'a', { a: 'undo' }, T0))).toBe(1)
  })
  it('does not take back what was bought at an earlier stop', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'armour' }, T0)
    nextRound(m)
    m.phase = 'shop'
    m.ready = []
    expect(player(m, 'a').bought ?? []).toEqual([])
    expect(rejects(apply(m, 'a', { a: 'undo' }, T0))).toBe(1)
  })
  it('keeps upgrades for the match and clears them for a rematch', () => {
    const m = shopping()
    apply(m, 'a', { a: 'buy', item: 'armour' }, T0)
    nextRound(m)
    expect(player(m, 'a').upgrades!.armour).toBe(1)
    m.phase = 'over'
    apply(m, 'a', { a: 'rematch' }, T0)
    expect(player(m, 'a').upgrades?.armour ?? 0).toBe(0)
  })
})

describe('direct hits', () => {
  const shotAt = (offset: number) => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [0, 100] })
    tank(m, 'b').pos.x = landingX(m, 'a', 50) + offset
    tank(m, 'b').pos.z = 0
    const before = player(m, 'a').money
    const fx = apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    const shot = fx.find(e => e.e === 'shot') as Extract<Effect, { e: 'shot' }>
    const hit = shot.events.find(e => e.k === 'hit') as Extract<SimEvent, { k: 'hit' }>
    // the crater it leaves can drop the tank a little, which pays at the plain rate
    const all = (shot.events.filter(e => e.k === 'hit') as Extract<SimEvent, { k: 'hit' }>[]).reduce((s, e) => s + e.dmg, 0)
    return { hit, all, earned: player(m, 'a').money - before }
  }
  it('hurts more and pays a bonus when the shell lands on the tank itself', () => {
    const { hit, all, earned } = shotAt(0)
    expect(hit.direct).toBe(true)
    expect(hit.dmg).toBe(Math.round(WEAPONS.slug.dmg * DIRECT_DAMAGE))
    expect(earned).toBe(all * MONEY_PER_DMG + DIRECT_CASH)
  })
  it('pays the plain rate for a near miss', () => {
    const { hit, all, earned } = shotAt(4.5)
    expect(hit.direct).toBeUndefined()
    expect(hit.dmg).toBeLessThan(WEAPONS.slug.dmg)
    expect(earned).toBe(all * MONEY_PER_DMG)
  })
  it('gives fragments no such bonus', () => {
    const w = flatWorld(['a', 0, 0], ['b', 0, 100])
    const top = resolveShot(flatWorld(['a', 0, 0], ['b', 0, 100]), 'a', aim('airburst', 50), makeRng(1)).filter(e => e.k === 'blast')
    w.tanks[1].pos = { x: top[top.length - 1].k === 'blast' ? (top[top.length - 1] as Extract<SimEvent, { k: 'blast' }>).pos.x : 0, y: 10, z: (top[top.length - 1] as Extract<SimEvent, { k: 'blast' }>).pos.z }
    const hits = resolveShot(w, 'a', aim('airburst', 50), makeRng(1)).filter(e => e.k === 'hit') as Extract<SimEvent, { k: 'hit' }>[]
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some(h => h.direct)).toBe(false)
  })
})

describe('phase one shells', () => {
  const blastOf = (ev: SimEvent[]) => ev.find(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>
  const give = (m: Match, id: string, weapon: Aim['weapon']) => { player(m, id).ammo[weapon] = 3 }

  it('lays a napalm strip of fire along the way the shell was flying', () => {
    const w = flatWorld(['a', 0, 0], ['b', 0, 100])
    const ev = resolveShot(w, 'a', aim('napalm', 50), makeRng(1))
    const fire = ev.find(e => e.k === 'fire') as Extract<SimEvent, { k: 'fire' }>
    const n = w.terrain.n
    const xs = new Set(fire.cells.map(c => c % n)), zs = new Set(fire.cells.map(c => Math.floor(c / n)))
    expect(xs.size).toBeGreaterThanOrEqual(8)
    expect(zs.size).toBeLessThanOrEqual(3)
  })
  it('sends a mole underground to come up beneath a tank it landed short of', () => {
    const short = (weapon: Aim['weapon']) => {
      const w = flatWorld(['a', 0, 0], ['b', 0, 0])
      w.tanks[1].pos.x = simLanding(flatWorld(['a', 0, 0])) + 14
      const ev = resolveShot(w, 'a', aim(weapon, 50), makeRng(1))
      return { hurt: 100 - w.tanks[1].hp, at: blastOf(ev).pos.x, target: w.tanks[1].pos.x }
    }
    expect(short('slug').hurt).toBe(0)
    const mole = short('mole')
    expect(mole.hurt).toBeGreaterThan(15)
    expect(Math.abs(mole.at - mole.target)).toBeLessThan(2)
  })
  it('lets a mole give up and blow where it is when nothing is in reach', () => {
    const w = flatWorld(['a', 0, 0], ['b', -100, 100])
    const ev = resolveShot(w, 'a', aim('mole', 50), makeRng(1))
    expect(blastOf(ev)).toBeTruthy()
    expect(w.tanks[1].hp).toBe(100)
  })
  it('bends a passing shell toward a magnet', () => {
    const land = (magnets?: World['magnets']) => {
      const w: World = { ...flatWorld(['a', 0, 0], ['b', 0, 100]), magnets }
      return blastOf(resolveShot(w, 'a', aim('slug', 50), makeRng(1))).pos
    }
    const x = simLanding(flatWorld(['a', 0, 0]))
    expect(Math.abs(land().z)).toBeLessThan(0.01)
    expect(land([{ x: x * 0.8, y: 10, z: 12 }]).z).toBeGreaterThan(2.5)
    // one too far away does nothing
    expect(Math.abs(land([{ x: x * 0.5, y: 10, z: 90 }]).z)).toBeLessThan(0.01)
  })
  it('plants a magnet that lasts three times round and then goes', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [0, 100] })
    give(m, 'a', 'magnet')
    apply(m, 'a', { a: 'fire', aim: { ...slug(50), weapon: 'magnet' } }, T0)
    expect(tank(m, 'b').hp).toBe(tank(m, 'b').max ?? 100)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.fields).toHaveLength(1)
    expect(m.fields![0].kind).toBe('magnet')
    expect(m.world!.magnets).toHaveLength(1)
    expect(publicView(m, T0, false).fields).toHaveLength(1)
    for (let i = 0; i < 5; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.fields).toHaveLength(1)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.fields).toHaveLength(0)
    expect(m.world!.magnets ?? []).toHaveLength(0)
  })
  it('puts down smoke that hurts nobody and clears after two times round', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [landingX(m, 'a', 50), 0] })
    give(m, 'a', 'smoke')
    const hp = tank(m, 'b').hp
    apply(m, 'a', { a: 'fire', aim: { ...slug(50), weapon: 'smoke' } }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(tank(m, 'b').hp).toBe(hp)
    expect(m.fields!.map(f => f.kind)).toEqual(['smoke'])
    for (let i = 0; i < 3; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.fields).toHaveLength(1)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.fields).toHaveLength(0)
  })
  it('makes a bot shoot worse at a tank standing in smoke', () => {
    const spread = (smoked: boolean) => {
      const m = lobby('a')
      apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
      apply(m, 'a', { a: 'start' }, T0)
      const bot = m.players.find(p => p.bot)!.id
      arena(m, bot, { a: [60, 0], [bot]: [0, 0] })
      tank(m, bot).shots = 9
      if (smoked) m.fields = [{ kind: 'smoke', x: 60, y: 10, z: 0, r: 12, turnsLeft: 4 }]
      const powers = Array.from({ length: 40 }, (_, i) => botAim(m, bot, makeRng(i + 1)).power)
      const mean = powers.reduce((s, p) => s + p, 0) / powers.length
      return Math.sqrt(powers.reduce((s, p) => s + (p - mean) ** 2, 0) / powers.length)
    }
    expect(spread(true)).toBeGreaterThan(spread(false) * 2)
  })
})

describe('weather', () => {
  function inWeather(weather: string, ...ids: string[]) {
    const m = lobby(...(ids.length ? ids : ['a', 'b']))
    expect(rejects(apply(m, 'a', { a: 'config', config: { rules: { weather } } as never }, T0))).toBe(0)
    apply(m, 'a', { a: 'start' }, T0)
    return m
  }
  it('is whatever the host fixed, and varies when left mixed', () => {
    expect(inWeather('rain').weather).toBe('rain')
    expect(inWeather('fog').weather).toBe('fog')
    const seen = new Set<string>()
    for (let seed = 1; seed <= 60; seed++) {
      const m = createMatch('ABCDE', seed)
      for (const id of ['a', 'b']) apply(m, SYSTEM, { a: 'join', id, name: id }, T0)
      apply(m, 'a', { a: 'start' }, T0)
      seen.add(m.weather!)
    }
    expect(seen.size).toBe(4)
    expect(publicView(inWeather('storm'), T0, false).weather).toBe('storm')
  })
  it('puts fires out a turn sooner in rain', () => {
    const turns = (weather: string) => {
      const m = inWeather(weather, 'a', 'b', 'c')
      arena(m, 'a', { a: [0, 0], b: [0, 100], c: [0, -100] })
      player(m, 'a').ammo.ember = 1
      apply(m, 'a', { a: 'fire', aim: { ...slug(50), weapon: 'ember' } }, T0)
      return m.fires[0].turnsLeft
    }
    expect(turns('rain')).toBe(turns('clear') - 1)
  })
  it('makes a slope too slippery to drive in rain that is fine when dry', () => {
    const drive = (weather: string) => {
      const m = inWeather(weather)
      arena(m, 'a', { a: [0, 0], b: [100, 0] })
      const tr = m.world!.terrain
      for (let i = 0; i < tr.h.length; i++) tr.h[i] = 10 + (i % tr.n) * 2
      for (const t of m.world!.tanks) t.pos.y = heightAt(tr, t.pos.x, t.pos.z)
      tank(m, 'a').fuel = 30
      return rejects(apply(m, 'a', { a: 'drive', dx: 2, dz: 0 }, T0))
    }
    expect(drive('clear')).toBe(0)
    expect(drive('rain')).toBe(1)
  })
  it('warns of a lightning strike on the highest ground a turn ahead, then strikes', () => {
    const m = inWeather('storm')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    const tr = m.world!.terrain, peak = 40 * tr.n + 90
    tr.h[peak] = 30
    let warned = false, struck = false
    for (let i = 0; i < 12 && !struck; i++) {
      if (m.bolt && !warned) {
        warned = true
        expect(publicView(m, T0, false).bolt).toEqual(m.bolt)
        // park a tank on the marked spot
        tank(m, 'b').pos = { x: m.bolt.x, y: heightAt(tr, m.bolt.x, m.bolt.z), z: m.bolt.z }
        const hp = tank(m, 'b').hp
        const fx = apply(m, SYSTEM, { a: 'timeout' }, T0)
        expect(tank(m, 'b').hp).toBeLessThan(hp)
        expect(fx.some(e => e.e === 'burn' && e.events.some(ev => ev.k === 'bolt'))).toBe(true)
        expect(tr.h[peak]).toBeLessThan(30)
        struck = true
      } else apply(m, SYSTEM, { a: 'timeout' }, T0)
    }
    expect(struck).toBe(true)
    expect(inWeather('clear').bolt).toBeUndefined()
  })
  it('makes a bot less sure of a far target in fog', () => {
    const spread = (weather: string) => {
      const m = lobby('a')
      apply(m, 'a', { a: 'config', config: { rules: { weather } } as never }, T0)
      apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
      apply(m, 'a', { a: 'start' }, T0)
      const bot = m.players.find(p => p.bot)!.id
      arena(m, bot, { a: [90, 0], [bot]: [0, 0] })
      tank(m, bot).shots = 9
      const powers = Array.from({ length: 40 }, (_, i) => botAim(m, bot, makeRng(i + 1)).power)
      const mean = powers.reduce((s, p) => s + p, 0) / powers.length
      return Math.sqrt(powers.reduce((s, p) => s + (p - mean) ** 2, 0) / powers.length)
    }
    expect(spread('fog')).toBeGreaterThan(spread('clear') * 1.4)
  })
})

describe('buildings', () => {
  const tower = (x: number, z = 0, hp = 60): Struct => ({ id: 1, kind: 'tower', x, z, y: 10, w: 6, d: 6, h: 14, hp, max: 60 })
  it('stops a shell that flies into a tower, and the tank behind it is safe', () => {
    const open = flatWorld(['a', 0, 0], ['b', 0, 0])
    const x = simLanding(flatWorld(['a', 0, 0]))
    open.tanks[1].pos.x = x
    resolveShot(open, 'a', aim('slug', 50, 20), makeRng(1))
    const w: World = { ...flatWorld(['a', 0, 0], ['b', x, 0]), structs: [tower(12)] }
    const ev = resolveShot(w, 'a', aim('slug', 50, 20), makeRng(1))
    const blast = ev.find(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>
    expect(blast.pos.x).toBeLessThan(16)
    expect(w.tanks[1].hp).toBe(100)
    expect(w.structs![0].hp).toBeLessThan(60)
    expect(ev.some(e => e.k === 'struct' && e.id === 1)).toBe(true)
  })
  it('brings a tower down once it has taken enough, and then shells pass', () => {
    const w: World = { ...flatWorld(['a', 0, 0], ['b', 0, 100]), structs: [tower(12, 0, 5)] }
    const ev = resolveShot(w, 'a', aim('slug', 50, 20), makeRng(1))
    expect(ev.some(e => e.k === 'collapse' && e.id === 1)).toBe(true)
    expect(w.structs).toHaveLength(0)
    const next = resolveShot(w, 'a', aim('slug', 50, 20), makeRng(1)).find(e => e.k === 'blast') as Extract<SimEvent, { k: 'blast' }>
    expect(next.pos.x).toBeGreaterThan(20)
  })
  it('will not let a tank drive into a building', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    tank(m, 'a').fuel = 30
    m.world!.structs = [tower(5)]
    expect(rejects(apply(m, 'a', { a: 'drive', dx: 2.5, dz: 0 }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'drive', dx: -2.5, dz: 0 }, T0))).toBe(0)
  })
  it('puts a few buildings on each map, on dry ground and clear of every tank', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const m = createMatch('ABCDE', seed)
      for (const id of ['a', 'b', 'c', 'd']) apply(m, SYSTEM, { a: 'join', id, name: id }, T0)
      apply(m, 'a', { a: 'config', config: { map: MAPS[seed % MAPS.length] } }, T0)
      apply(m, 'a', { a: 'start' }, T0)
      const w = m.world!
      expect(w.structs!.length).toBeGreaterThanOrEqual(1)
      for (const s of w.structs!) {
        expect(s.y).toBeGreaterThan(WATER_LEVEL + 0.5)
        for (const t of w.tanks) expect(Math.hypot(t.pos.x - s.x, t.pos.z - s.z)).toBeGreaterThan(12)
      }
      expect(publicView(m, T0, false).structs).toEqual(w.structs)
    }
  })
  it('leaves the map bare when the host turns buildings off', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { rules: { buildings: 'off' } } as never }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    expect(m.world!.structs ?? []).toHaveLength(0)
  })
})

describe('game modes', () => {
  function inMode(mode: string, ...ids: string[]) {
    const m = lobby(...(ids.length ? ids : ['a', 'b']))
    expect(rejects(apply(m, 'a', { a: 'config', config: { mode } as never }, T0))).toBe(0)
    apply(m, 'a', { a: 'start' }, T0)
    return m
  }
  it('takes only the modes it knows', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { mode: 'hill' } }, T0)
    apply(m, 'a', { a: 'config', config: { mode: 'chess' } as never }, T0)
    expect(m.config.mode).toBe('hill')
  })
  it('marks a hill on dry ground in king of the hill, and gives everyone fuel to reach it', () => {
    for (const map of MAPS) {
      const m = lobby('a', 'b')
      apply(m, 'a', { a: 'config', config: { mode: 'hill', map } }, T0)
      apply(m, 'a', { a: 'start' }, T0)
      expect(heightAt(m.world!.terrain, m.hill!.x, m.hill!.z)).toBeGreaterThan(WATER_LEVEL + 1)
      expect(publicView(m, T0, false).hill).toEqual(m.hill)
      for (const t of m.world!.tanks) expect(t.fuel).toBeGreaterThanOrEqual(HILL_FUEL)
    }
    expect(inMode('classic').hill).toBeUndefined()
  })
  it('pays a tank that starts its turn on the hill, and nobody else', () => {
    const m = inMode('hill')
    arena(m, 'a', { a: [50, 50], b: [0, 0] })
    m.hill = { x: 0, z: 0, r: 14 }
    const before = { a: player(m, 'a').score, b: player(m, 'b').score }
    apply(m, SYSTEM, { a: 'timeout' }, T0) // b's turn begins, on the hill
    expect(player(m, 'b').score).toBe(before.b + HILL_POINTS)
    apply(m, SYSTEM, { a: 'timeout' }, T0) // a's turn begins, off it
    expect(player(m, 'a').score).toBe(before.a)
  })
  it('drives a bot toward the hill when it has the fuel', () => {
    const m = lobby('a')
    apply(m, 'a', { a: 'config', config: { mode: 'hill' } }, T0)
    apply(m, 'a', { a: 'addBot', skill: 2 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players.find(p => p.bot)!.id
    arena(m, bot, { a: [90, 90], [bot]: [40, 0] })
    m.hill = { x: 0, z: 0, r: 14 }
    tank(m, bot).fuel = 20
    const step = botDrive(m, bot)!
    expect(step.dx).toBeLessThan(-1)
    tank(m, bot).pos.x = 3
    expect(botDrive(m, bot)).toBeNull()
  })
  it('skips the shop in a bare-knuckle match and hands out the same kit every round', () => {
    const m = inMode('bare')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    player(m, 'a').ammo.heavy = 0
    apply(m, 'a', { a: 'fire', aim: slug(20, 45, Math.PI) }, T0)
    tank(m, 'b').alive = false
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('playing')
    expect(m.round).toBe(1)
    expect(player(m, 'a').ammo.heavy).toBe(2)
    expect(rejects(apply(m, 'a', { a: 'buy', item: 'heavy' }, T0))).toBe(1)
  })
})

describe('campaign', () => {
  it('has ten levels and sets each one up as described, ready to play', () => {
    expect(LEVELS).toHaveLength(10)
    LEVELS.forEach((level, i) => {
      const m = lobby('a')
      for (const act of levelActions(i)) expect(rejects(apply(m, 'a', act, T0))).toBe(0)
      expect(m.phase).toBe('playing')
      expect(m.config.campaign).toBe(i)
      expect(m.players.filter(p => p.bot).map(p => p.bot)).toEqual(level.bots)
      expect(m.config.map).toBe(level.config.map)
      expect(m.config.mode ?? 'classic').toBe(level.config.mode ?? 'classic')
      if (level.rules?.weather) expect(m.weather).toBe(level.rules.weather)
    })
  })
  it('forgets the campaign level when the host changes it by hand', () => {
    const m = lobby('a')
    apply(m, 'a', { a: 'config', config: { campaign: 3 } }, T0)
    apply(m, 'a', { a: 'config', config: { campaign: 99 } }, T0)
    expect(m.config.campaign).toBe(3)
    apply(m, 'a', { a: 'config', config: { campaign: null } }, T0)
    expect(m.config.campaign ?? null).toBeNull()
  })
  it('gives stars for winning, for winning by a street, and for shooting straight', () => {
    const p = (id: string, score: number, shots: number, hits: number) => ({ id, score, stats: { shots, hits, dmg: 0, best: 0, crates: 0 } }) as Match['players'][number]
    expect(stars({ players: [p('a', 100, 10, 1), p('b', 300, 10, 9)] }, 'a')).toBe(0)
    expect(stars({ players: [p('a', 310, 10, 1), p('b', 300, 10, 9)] }, 'a')).toBe(1)
    expect(stars({ players: [p('a', 510, 10, 1), p('b', 300, 10, 9)] }, 'a')).toBe(2)
    expect(stars({ players: [p('a', 510, 10, 4), p('b', 300, 10, 9)] }, 'a')).toBe(3)
  })
})

describe('target range', () => {
  function range() {
    const m = lobby('a')
    expect(rejects(apply(m, 'a', { a: 'config', config: { mode: 'range' } }, T0))).toBe(0)
    expect(rejects(apply(m, 'a', { a: 'start' }, T0))).toBe(0)
    return m
  }
  const targets = (m: Match) => m.world!.tanks.filter(t => t.target)
  it('is for one player alone', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { mode: 'range' } }, T0)
    expect(rejects(apply(m, 'a', { a: 'start' }, T0))).toBe(1)
    const solo = lobby('a')
    expect(rejects(apply(solo, 'a', { a: 'start' }, T0))).toBe(1) // any other mode still needs two
  })
  it('sets out five targets on dry ground at a spread of ranges', () => {
    const m = range()
    expect(m.phase).toBe('playing')
    expect(targets(m)).toHaveLength(RANGE_TARGETS)
    const me = tank(m, 'a')
    for (const t of targets(m)) {
      const d = Math.hypot(t.pos.x - me.pos.x, t.pos.z - me.pos.z)
      expect(d).toBeGreaterThan(20)
      expect(t.pos.y).toBeGreaterThan(WATER_LEVEL)
    }
    expect(publicView(m, T0, false).tanks.filter(t => t.target)).toHaveLength(RANGE_TARGETS)
  })
  it('keeps the turn with the player after a miss and counts the shot', () => {
    const m = range()
    arena(m, 'a', { a: [0, 0] })
    for (const [i, t] of targets(m).entries()) t.pos = { x: -60, y: 10, z: i * 12 }
    apply(m, 'a', { a: 'fire', aim: slug(30) }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('playing')
    expect(m.order[m.turn]).toBe('a')
    expect(m.rangeShots).toBe(1)
  })
  it('scores a knocked-out target and ends the round when the last one goes, paying for shots saved', () => {
    const m = range()
    arena(m, 'a', { a: [0, 0] })
    const x = landingX(m, 'a', 50)
    for (const t of targets(m)) { t.pos = { x, y: 10, z: 0 }; t.hp = 1 }
    const before = player(m, 'a').score
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(targets(m).filter(t => t.alive)).toHaveLength(0)
    expect(m.phase).toBe('shop')
    expect(player(m, 'a').score).toBeGreaterThanOrEqual(before + RANGE_TARGETS * RANGE_TARGET_POINTS + (RANGE_SHOTS - 1) * RANGE_SHOT_BONUS)
  })
  it('ends the round when the shots run out', () => {
    const m = range()
    arena(m, 'a', { a: [0, 0] })
    for (const [i, t] of targets(m).entries()) t.pos = { x: -60, y: 10, z: i * 12 }
    for (let i = 0; i < RANGE_SHOTS; i++) {
      expect(m.phase).toBe('playing')
      apply(m, 'a', { a: 'fire', aim: slug(30) }, T0)
      apply(m, SYSTEM, { a: 'resolved' }, T0)
    }
    expect(m.phase).toBe('shop')
  })
})

describe('capture the crate', () => {
  function flagMatch() {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { mode: 'flag' } }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    return m
  }
  it('puts a prize on dry ground, remembers where everyone started, and gives fuel', () => {
    const m = flagMatch()
    expect(heightAt(m.world!.terrain, m.prize!.x, m.prize!.z)).toBeGreaterThan(WATER_LEVEL + 1)
    expect(m.prize!.holder).toBeNull()
    for (const t of m.world!.tanks) {
      expect(m.bases![t.id]).toEqual({ x: t.pos.x, z: t.pos.z })
      expect(t.fuel).toBeGreaterThanOrEqual(HILL_FUEL)
    }
    expect(publicView(m, T0, false).prize).toEqual(m.prize)
    expect(publicView(m, T0, false).bases).toEqual(m.bases)
  })
  it('hands the prize to a tank that drives onto it', () => {
    const m = flagMatch()
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    m.prize = { x: 4, z: 0, holder: null }
    tank(m, 'a').fuel = 20
    apply(m, 'a', { a: 'drive', dx: 2.5, dz: 0 }, T0)
    expect(m.prize.holder).toBe('a')
  })
  it('makes a carrier who is hit drop it where they stand', () => {
    const m = flagMatch()
    arena(m, 'b', { a: [60, 0], b: [0, 0] })
    tank(m, 'a').pos.x = landingX(m, 'b', 50)
    m.prize = { x: 0, z: 0, holder: 'a' }
    apply(m, 'b', { a: 'fire', aim: slug(50) }, T0)
    expect(m.prize.holder).toBeNull()
    expect(Math.hypot(m.prize.x - tank(m, 'a').pos.x, m.prize.z - tank(m, 'a').pos.z)).toBeLessThan(6)
  })
  it('scores when the carrier begins a turn at their own base, and sets out a new prize', () => {
    const m = flagMatch()
    arena(m, 'b', { a: [0, 0], b: [100, 0] })
    m.bases = { a: { x: 3, z: 0 }, b: { x: 100, z: 0 } }
    m.prize = { x: 0, z: 0, holder: 'a' }
    const before = player(m, 'a').score
    apply(m, SYSTEM, { a: 'timeout' }, T0) // a's turn begins
    expect(player(m, 'a').score).toBe(before + CAPTURE_POINTS)
    expect(m.prize.holder).toBeNull()
    expect(Math.hypot(m.prize.x, m.prize.z)).toBeGreaterThan(0)
  })
  it('sends a bot for the prize, and home with it', () => {
    const m = lobby('a')
    apply(m, 'a', { a: 'config', config: { mode: 'flag' } }, T0)
    apply(m, 'a', { a: 'addBot', skill: 2 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players.find(p => p.bot)!.id
    arena(m, bot, { a: [90, 90], [bot]: [0, 0] })
    tank(m, bot).fuel = 20
    m.bases = { a: { x: 90, z: 90 }, [bot]: { x: -40, z: 0 } }
    m.prize = { x: 30, z: 0, holder: null }
    expect(botDrive(m, bot)!.dx).toBeGreaterThan(1)
    m.prize = { x: 0, z: 0, holder: bot }
    expect(botDrive(m, bot)!.dx).toBeLessThan(-1)
  })
})

describe('bots and buildings', () => {
  it('lobs a shell over a tower that stands between a sharp bot and its target', () => {
    const m = lobby('a')
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players.find(p => p.bot)!.id
    arena(m, bot, { a: [70, 0], [bot]: [0, 0] })
    tank(m, bot).shots = 12
    player(m, bot).ammo = { ...player(m, bot).ammo, heavy: 0, mud: 0, skipper: 0 }
    m.world!.structs = [{ id: 1, kind: 'tower', x: 35, z: 0, y: 9, w: 6, d: 6, h: 15, hp: 60, max: 60 }]
    const aimed = botAim(m, bot, makeRng(3))
    resolveShot(m.world!, bot, aimed, makeRng(1))
    expect(m.world!.structs![0].hp).toBe(60)
    expect(aimed.elevation).toBeGreaterThanOrEqual(50)
  })
})

describe('whole matches in every mode', () => {
  it('plays hill, crate and bare knuckle matches to the end with bots', () => {
    for (const [i, mode] of (['hill', 'flag', 'bare'] as const).entries()) {
      let now = T0
      const m = createMatch('ABCDE', 900 + i * 53)
      apply(m, SYSTEM, { a: 'join', id: 'h', name: 'H' }, now)
      for (let k = 0; k < 3; k++) apply(m, 'h', { a: 'addBot', skill: ((k % 3) + 1) as 1 | 2 | 3 }, now)
      apply(m, 'h', { a: 'config', config: { mode, rounds: 3 } }, now)
      m.players[0].bot = 2
      apply(m, 'h', { a: 'start' }, now)
      let guard = 0
      while (m.phase !== 'over' && guard++ < 3000) {
        now += 1000
        if (m.phase === 'playing') {
          const id = m.order[m.turn]
          for (let s = 0; s < 6; s++) {
            const move = m.phase === 'playing' && m.order[m.turn] === id ? botDrive(m, id) : null
            if (!move || rejects(apply(m, id, move, now))) break
          }
          if (m.phase !== 'playing' || m.order[m.turn] !== id) continue
          const fx = apply(m, id, { a: 'fire', aim: botAim(m, id, makeRng(guard * 7)) }, now)
          if (rejects(fx)) apply(m, SYSTEM, { a: 'timeout' }, now)
          expect(JSON.stringify(fx)).not.toMatch(/NaN|null,null/)
        } else if (m.phase === 'resolving') apply(m, SYSTEM, { a: 'resolved' }, now)
        else if (m.phase === 'shop') { now += 200_000; apply(m, SYSTEM, { a: 'timeout' }, now) }
      }
      expect(m.phase, `mode ${mode}`).toBe('over')
      if (mode === 'flag') expect(m.prize, 'a prize is always out').toBeTruthy()
    }
  })
})

describe('bots that play the mode', () => {
  const setup = () => {
    const m = lobby('a', 'c')
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    const bot = m.players.find(p => p.bot)!.id
    // a is close to the west, c is far to the east
    arena(m, bot, { a: [-50, 0], c: [110, 0], [bot]: [0, 0] })
    m.crates = []
    return { m, bot }
  }
  const eastShots = (m: Match, bot: string) => {
    let east = 0
    for (let i = 0; i < 40; i++) if (Math.cos(botAim(m, bot, makeRng(i + 1)).heading) > 0.5) east++
    return east
  }
  it('goes for the near tank when nothing else is at stake', () => {
    const { m, bot } = setup()
    expect(eastShots(m, bot)).toBeLessThan(8)
  })
  it('shoots at whoever is carrying the prize, even when someone else is nearer', () => {
    const { m, bot } = setup()
    m.prize = { x: 110, z: 0, holder: 'c' }
    expect(eastShots(m, bot)).toBeGreaterThan(30)
  })
  it('shoots at whoever is standing on the hill, even when someone else is nearer', () => {
    const { m, bot } = setup()
    m.hill = { x: 110, z: 0, r: 12 }
    expect(eastShots(m, bot)).toBeGreaterThan(30)
  })
})

describe('friendly fire rule', () => {
  it('reaches the round only in a team match, and refuses a made-up value', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { teams: true, rules: { friendly: 'off' } as never } }, T0)
    apply(m, 'a', { a: 'config', config: { rules: { friendly: 'sometimes' } as never } }, T0)
    apply(m, 'a', { a: 'start' }, T0)
    expect(m.world!.friendly).toBe(0)
    expect(Object.keys(m.world!.sides ?? {}).sort()).toEqual(['a', 'b'])
    const solo = lobby('a', 'b')
    apply(solo, 'a', { a: 'config', config: { rules: { friendly: 'off' } as never } }, T0)
    apply(solo, 'a', { a: 'start' }, T0)
    expect(solo.world!.sides).toBeUndefined()
  })
})

describe('spectator predictions', () => {
  const watched = () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [60, 0] })
    return m
  }
  const reject = (fx: Effect[]) => (fx.some(e => e.e === 'reject') ? 'refused' : null)
  it('lets someone watching name the round winner once, before the first shot', () => {
    const m = watched()
    expect(reject(apply(m, 'w', { a: 'pick', target: 'a', name: 'Wendy' }, T0))).toBeNull()
    expect(publicView(m, T0, false, 'w').picked).toBe('a')
    expect(publicView(m, T0, false, 'a').picked ?? null).toBeNull()
    expect(reject(apply(m, 'w', { a: 'pick', target: 'b', name: 'Wendy' }, T0))).not.toBeNull()
    expect(reject(apply(m, 'a', { a: 'pick', target: 'a', name: 'A' }, T0))).not.toBeNull()
    expect(reject(apply(m, 'x', { a: 'pick', target: 'nobody', name: 'X' }, T0))).not.toBeNull()
    // the first turn is over: too late
    m.turnsThisRound = 2
    expect(reject(apply(m, 'y', { a: 'pick', target: 'a', name: 'Y' }, T0))).not.toBeNull()
  })
  it('gives a point for a right call and nothing for a wrong one, and starts afresh next round', () => {
    const m = watched()
    apply(m, 'w', { a: 'pick', target: 'a', name: 'Wendy' }, T0)
    apply(m, 'v', { a: 'pick', target: 'b', name: 'Vic' }, T0)
    m.lastSurvivor = 'a'
    settlePicks(m)
    const list = publicView(m, T0, false).watchers!
    expect(list.find(k => k.name === 'Wendy')!.points).toBe(1)
    expect(list.find(k => k.name === 'Vic')!.points).toBe(0)
    expect(publicView(m, T0, false, 'w').picked ?? null).toBeNull()
  })
  it('never tells the room who called what: only the watcher is told their own call', () => {
    const m = watched()
    apply(m, 'w', { a: 'pick', target: 'a', name: 'Wendy' }, T0)
    const everyone = JSON.stringify(publicView(m, T0, false))
    expect(everyone).not.toContain('"picks"')
    expect(everyone).not.toContain('"w"')
  })
  it('makes room for a newcomer by dropping a watcher with no points and no call, so the list cannot be jammed', () => {
    const m = watched()
    for (let i = 0; i < 30; i++) apply(m, 'idle' + i, { a: 'pick', target: 'a', name: 'I' + i }, T0)
    m.lastSurvivor = 'b'
    settlePicks(m)
    expect(reject(apply(m, 'fresh', { a: 'pick', target: 'a', name: 'Fresh' }, T0))).toBeNull()
    expect(Object.keys(m.watchers!).length).toBe(30)
    expect(m.watchers!.fresh).toBeTruthy()
  })
  it('keeps the list of watchers short and their names clean', () => {
    const m = watched()
    for (let i = 0; i < 60; i++) apply(m, 'w' + i, { a: 'pick', target: 'a', name: 'N\u0000ame' + 'x'.repeat(50) }, T0)
    const list = publicView(m, T0, false).watchers!
    expect(list.length).toBeLessThanOrEqual(30)
    expect(list[0].name.length).toBeLessThanOrEqual(16)
    expect(list[0].name).not.toMatch(/[\u0000-\u001f]/)
  })
})

describe('fuel in the modes that are about getting somewhere', () => {
  const started = (mode: string) => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'config', config: { mode } as never }, T0)
    m.players[0].items.fuel = 10
    apply(m, 'a', { a: 'start' }, T0)
    return m
  }
  /** passes turns until it is this player's again */
  const round = (m: Match, id: string) => { do apply(m, SYSTEM, { a: 'timeout' }, T0); while (currentPlayerId(m) !== id) }
  for (const mode of ['hill', 'flag']) {
    it(`gives a fresh share of fuel every turn in ${mode} mode, up to what the round began with`, () => {
      const m = started(mode), t = tank(m, 'a'), full = t.fuel
      t.fuel = 3
      round(m, 'a')
      expect(t.fuel).toBe(3 + HILL_FUEL)
      round(m, 'a')
      expect(t.fuel).toBe(full)
    })
  }
  it('leaves the other modes with one tank of fuel a round', () => {
    const m = started('classic'), t = tank(m, 'a')
    t.fuel = 3
    round(m, 'a')
    expect(t.fuel).toBe(3)
  })
})
