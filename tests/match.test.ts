import { CATCH_UP, CRATES_PER_ROUND, CRATE_MAX, CRATE_SCORE, ROUND_STIPEND, WATER_LEVEL } from '../src/shared/constants'
import { describe, expect, it } from 'vitest'
import { GRAVITY, KILL_BONUS, MAX_SPEED, MONEY_PER_DMG, START_MONEY, SURVIVE_BONUS } from '../src/shared/constants'
import { botAim } from '../src/shared/bot'
import { SYSTEM, apply, createMatch, currentPlayerId, publicView, type Effect, type Match } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { muzzle } from '../src/shared/sim'
import { flatTerrain, heightAt } from '../src/shared/terrain'
import type { Aim, SimEvent } from '../src/shared/types'

const T0 = 1_000_000
const slug = (power = 50, elevation = 45, heading = 0): Aim => ({ weapon: 'slug', power, elevation, heading })

function lobby(...ids: string[]): Match {
  const m = createMatch('ABCDE', 123)
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  // every tank the plain all-rounder, so hull numbers in these tests do not depend on the seat
  for (const p of m.players) p.body = 0
  return m
}
function started(...ids: string[]): Match {
  const m = lobby(...ids)
  apply(m, ids[0], { a: 'start' }, T0)
  return m
}
/** Flat calm arena with tanks laid out by hand; `first` is to move. */
function arena(m: Match, first: string, at: Record<string, [number, number]>): void {
  const w = m.world!
  w.terrain = flatTerrain(10)
  w.structs = []
  w.wind = { x: 0, y: 0, z: 0 }
  m.nextWind = undefined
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
const shotOf = (fx: Effect[]) => fx.find(e => e.e === 'shot') as Extract<Effect, { e: 'shot' }> | undefined
const snapshot = (m: Match) => JSON.stringify(publicView(m, T0, true))

describe('lobby', () => {
  it('makes the first player host and lets only the host start', () => {
    const m = lobby('a', 'b')
    expect(m.hostId).toBe('a')
    expect(rejects(apply(m, 'b', { a: 'start' }, T0))).toBe(1)
    expect(m.phase).toBe('lobby')
    apply(m, 'a', { a: 'start' }, T0)
    expect(m.phase).toBe('playing')
  })
  it('will not start with one player', () => {
    const m = lobby('a')
    expect(rejects(apply(m, 'a', { a: 'start' }, T0))).toBe(1)
    expect(m.phase).toBe('lobby')
  })
  it('holds at most eight players', () => {
    const m = lobby('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')
    expect(rejects(apply(m, SYSTEM, { a: 'join', id: 'i', name: 'I' }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'addBot', skill: 2 }, T0))).toBe(1)
    expect(m.players).toHaveLength(8)
    expect(new Set(m.players.map(p => p.color)).size).toBe(8)
  })
  it('lets the host add and kick bots and change settings, within limits', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'addBot', skill: 3 }, T0)
    expect(m.players).toHaveLength(3)
    expect(m.players[2].bot).toBe(3)
    expect(rejects(apply(m, 'b', { a: 'kick', target: m.players[2].id }, T0))).toBe(1)
    apply(m, 'a', { a: 'kick', target: m.players[2].id }, T0)
    expect(m.players).toHaveLength(2)
    apply(m, 'a', { a: 'config', config: { rounds: 99, turnSecs: 1 } }, T0)
    expect(m.config).toMatchObject({ rounds: 10, turnSecs: 15 })
    apply(m, 'a', { a: 'config', config: { rounds: NaN as number } }, T0)
    expect(m.config.rounds).toBe(10)
    expect(rejects(apply(m, 'b', { a: 'config', config: { rounds: 3 } }, T0))).toBe(1)
  })
  it('trims names and refuses a taken colour', () => {
    const m = lobby('a', 'b')
    apply(m, 'a', { a: 'setup', name: '   A very long name indeed, far too long   ', body: 3 }, T0)
    expect(m.players[0].name).toBe('A very long name')
    expect(m.players[0].body).toBe(3)
    expect(rejects(apply(m, 'a', { a: 'setup', color: m.players[1].color }, T0))).toBe(1)
    expect(rejects(apply(m, 'a', { a: 'setup', body: 9 }, T0))).toBe(1)
  })
  it('passes host on when the host leaves', () => {
    const m = lobby('a', 'b')
    apply(m, SYSTEM, { a: 'leave', id: 'a' }, T0)
    expect(m.hostId).toBe('b')
    expect(m.players.map(p => p.id)).toEqual(['b'])
  })
  it('ignores room-only actions sent by a player', () => {
    const m = lobby('a', 'b')
    expect(rejects(apply(m, 'b', { a: 'leave', id: 'a' }, T0))).toBe(1)
    expect(rejects(apply(m, 'b', { a: 'join', id: 'z', name: 'Z' }, T0))).toBe(1)
    expect(m.players).toHaveLength(2)
  })
})

describe('a round', () => {
  it('starts with every tank alive, on the ground and inside the map', () => {
    const m = started('a', 'b', 'c')
    const w = m.world!
    expect(w.tanks).toHaveLength(3)
    for (const t of w.tanks) {
      expect(t.alive).toBe(true)
      expect(t.pos.y).toBeCloseTo(heightAt(w.terrain, t.pos.x, t.pos.z), 3)
      expect(Math.hypot(t.pos.x, t.pos.z)).toBeLessThan(110)
    }
    expect(m.order.slice().sort()).toEqual(['a', 'b', 'c'])
    expect(m.turnEndsAt).toBe(T0 + m.config.turnSecs * 1000)
    expect(m.players[0].money).toBe(START_MONEY)
  })
  it('rejects a shot from someone whose turn it is not', () => {
    const m = started('a', 'b')
    const other = m.order[(m.turn + 1) % 2]
    const before = snapshot(m)
    expect(rejects(apply(m, other, { a: 'fire', aim: slug() }, T0))).toBe(1)
    expect(snapshot(m)).toBe(before)
  })
  it('rejects nonsense aims and weapons the player does not own', () => {
    const m = started('a', 'b')
    const me = currentPlayerId(m)!
    const before = snapshot(m)
    const bad: Aim[] = [
      slug(9999), slug(-1), slug(50, 200), slug(50, 45, NaN), slug(NaN),
      { ...slug(), weapon: 'sunfall' }, { ...slug(), weapon: 'nope' as never },
    ]
    for (const aim of bad) expect(rejects(apply(m, me, { a: 'fire', aim }, T0))).toBe(1)
    expect(rejects(apply(m, me, { a: 'fire' } as never, T0))).toBe(1)
    expect(rejects(apply(m, me, null as never, T0))).toBe(1)
    expect(snapshot(m)).toBe(before)
  })
  it('plays a valid shot, then passes the turn once it has resolved', () => {
    const m = started('a', 'b')
    const me = currentPlayerId(m)!
    const fx = apply(m, me, { a: 'fire', aim: slug(20) }, T0)
    const shot = shotOf(fx)!
    expect(shot.shooter).toBe(me)
    expect(shot.events.length).toBeGreaterThan(0)
    expect(shot.duration).toBeGreaterThan(1.5)
    expect(m.phase).toBe('resolving')
    expect(m.turnEndsAt).toBe(T0 + Math.round(shot.duration * 1000))
    expect(rejects(apply(m, me, { a: 'fire', aim: slug(20) }, T0))).toBe(1)
    apply(m, SYSTEM, { a: 'resolved' }, T0 + 5000)
    expect(m.phase).toBe('playing')
    expect(currentPlayerId(m)).not.toBe(me)
    expect(m.turnEndsAt).toBe(T0 + 5000 + m.config.turnSecs * 1000)
  })
  it('spends ammo for bought weapons but never for the slug', () => {
    const m = started('a', 'b')
    const me = currentPlayerId(m)!
    const p = m.players.find(k => k.id === me)!
    const had = p.ammo.heavy
    expect(had).toBeGreaterThan(0)
    apply(m, me, { a: 'fire', aim: { ...slug(20), weapon: 'heavy' } }, T0)
    expect(p.ammo.heavy).toBe(had - 1)
    const slugs = p.ammo.slug
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    apply(m, me, { a: 'fire', aim: slug(20) }, T0)
    expect(p.ammo.slug).toBe(slugs)
  })
  it('skips the turn on timeout without a shot', () => {
    const m = started('a', 'b')
    const me = currentPlayerId(m)!
    const fx = apply(m, SYSTEM, { a: 'timeout' }, T0 + 40000)
    expect(shotOf(fx)).toBeUndefined()
    expect(m.phase).toBe('playing')
    expect(currentPlayerId(m)).not.toBe(me)
  })
  it('gives a player who drops on their turn a short grace to come back', () => {
    const m = started('a', 'b', 'c')
    const me = currentPlayerId(m)!
    m.turnEndsAt = T0 + 40000
    apply(m, SYSTEM, { a: 'connected', id: me, on: false }, T0)
    expect(currentPlayerId(m)).toBe(me)
    expect(m.turnEndsAt).toBe(T0 + 12000)
    apply(m, SYSTEM, { a: 'connected', id: me, on: true }, T0 + 2000)
    expect(currentPlayerId(m)).toBe(me)
  })
  it('does not lengthen a nearly finished turn when its player drops', () => {
    const m = started('a', 'b', 'c')
    m.turnEndsAt = T0 + 3000
    apply(m, SYSTEM, { a: 'connected', id: currentPlayerId(m)!, on: false }, T0)
    expect(m.turnEndsAt).toBe(T0 + 3000)
  })
  it('skips a player who stays disconnected, on this turn and afterwards', () => {
    const m = started('a', 'b', 'c')
    const me = currentPlayerId(m)!
    apply(m, SYSTEM, { a: 'connected', id: me, on: false }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 12000)
    const next = currentPlayerId(m)!
    expect(next).not.toBe(me)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(currentPlayerId(m)).toBe(next)
    apply(m, SYSTEM, { a: 'connected', id: me, on: true }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(currentPlayerId(m)).toBe(me)
  })
  it('hands host to another human when the host drops mid-match', () => {
    const m = started('a', 'b')
    apply(m, SYSTEM, { a: 'connected', id: 'a', on: false }, T0)
    expect(m.hostId).toBe('b')
    expect(m.players).toHaveLength(2)
  })
  it('shows aim changes and driving only for the player to move', () => {
    const m = started('a', 'b')
    const me = currentPlayerId(m)!, other = m.order.find(i => i !== me)!
    arena(m, me, { [me]: [0, 0], [other]: [60, 0] })
    expect(apply(m, me, { a: 'aim', aim: slug(33, 50, 1) }, T0)[0]).toMatchObject({ e: 'aim', id: me })
    expect(m.world!.tanks.find(t => t.id === me)!.power).toBe(33)
    expect(rejects(apply(m, other, { a: 'aim', aim: slug(33) }, T0))).toBe(1)
    expect(rejects(apply(m, me, { a: 'drive', dx: 2, dz: 0 }, T0))).toBe(1) // no fuel
    m.world!.tanks.find(t => t.id === me)!.fuel = 10
    expect(apply(m, me, { a: 'drive', dx: 2, dz: 0 }, T0)[0]).toMatchObject({ e: 'moved', id: me, pos: { x: 2 } })
  })
})

describe('when everyone drops', () => {
  it('pauses instead of ending rounds while no human is connected, and resumes on return', () => {
    const m = started('a', 'b')
    apply(m, SYSTEM, { a: 'connected', id: 'b', on: false }, T0)
    apply(m, SYSTEM, { a: 'connected', id: 'a', on: false }, T0)
    expect(m.phase).toBe('playing')
    expect(m.round).toBe(0)
    expect(m.world!.tanks.every(t => t.alive)).toBe(true)
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 60000)
    expect(m.phase).toBe('playing')
    expect(m.round).toBe(0)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0 + 90000)
    expect(m.phase).toBe('playing')
    expect(currentPlayerId(m)).toBe('a')
    expect(m.turnEndsAt).toBe(T0 + 90000 + m.config.turnSecs * 1000)
  })
  it('keeps the shop open while no human is connected', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x, 0] })
    m.world!.tanks.find(t => t.id === 'b')!.hp = 5
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('shop')
    apply(m, SYSTEM, { a: 'connected', id: 'a', on: false }, T0)
    apply(m, SYSTEM, { a: 'connected', id: 'b', on: false }, T0)
    expect(m.phase).toBe('shop')
    expect(m.round).toBe(1)
  })
  it('refuses drive distances that are not numbers', () => {
    const m = started('a', 'b')
    const me = currentPlayerId(m)!
    const t = m.world!.tanks.find(k => k.id === me)!
    t.fuel = 30
    const before = { ...t.pos }
    expect(rejects(apply(m, me, { a: 'drive', dx: ' 1' as never, dz: ' 1' as never }, T0))).toBe(1)
    expect(rejects(apply(m, me, { a: 'drive', dx: [1] as never, dz: 0 }, T0))).toBe(1)
    expect(t.pos).toEqual(before)
    expect(t.fuel).toBe(30)
  })
})

describe('scoring and round end', () => {
  it('pays for damage, the kill and survival, then opens the shop', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x, 0] })
    m.world!.tanks.find(t => t.id === 'b')!.hp = 5
    const shot = shotOf(apply(m, 'a', { a: 'fire', aim: slug(50) }, T0))!
    const dealt = (shot.events.filter(e => e.k === 'hit') as Extract<SimEvent, { k: 'hit' }>[]).reduce((s, h) => s + h.dmg, 0)
    expect(dealt).toBeGreaterThan(0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('shop')
    expect(m.lastSurvivor).toBe('a')
    const a = m.players.find(p => p.id === 'a')!
    // the shell landed on the tank itself, which pays a little on top
    expect(a.money).toBe(START_MONEY + dealt * MONEY_PER_DMG + 150 + KILL_BONUS + SURVIVE_BONUS + ROUND_STIPEND)
    expect(a.kills).toBe(1)
    expect(a.score).toBeGreaterThan(100)
    // everyone is paid something, and whoever is behind gets a little more to catch up with
    const b = m.players.find(p => p.id === 'b')!
    expect(b.money).toBe(START_MONEY + ROUND_STIPEND + CATCH_UP)
    // the shop can show what the round was worth to each player
    expect(a.roundDmg).toBe(dealt)
    expect(a.roundKills).toBe(1)
    expect(a.roundEarned).toBe(a.money - START_MONEY)
    expect(b.roundEarned).toBe(ROUND_STIPEND + CATCH_UP)
  })
  it('ends in a draw with no survivor bonus when the last two die together', () => {
    const m = started('a', 'b', 'c')
    arena(m, 'a', { a: [0, 0], b: [6, 0], c: [-100, 0] })
    const tanks = m.world!.tanks
    tanks.find(t => t.id === 'c')!.alive = false
    tanks.find(t => t.id === 'a')!.hp = 5
    tanks.find(t => t.id === 'b')!.hp = 5
    m.players.find(p => p.id === 'a')!.ammo.sunfall = 1
    const before = m.players.map(p => p.money)
    apply(m, 'a', { a: 'fire', aim: { weapon: 'sunfall', power: 12, elevation: 80, heading: 0 } }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(m.phase).toBe('shop')
    expect(m.lastSurvivor).toBeNull()
    // only the round pay that everyone gets: nobody collects for surviving
    for (const i of [1, 2]) {
      const gain = m.players[i].money - before[i]
      expect(gain).toBeGreaterThanOrEqual(ROUND_STIPEND)
      expect(gain).toBeLessThanOrEqual(ROUND_STIPEND + 2 * CATCH_UP)
    }
    expect(m.round).toBe(1)
  })
  it('charges the shooter for hurting themselves and never goes below zero', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    const a = m.players.find(p => p.id === 'a')!
    a.ammo.sunfall = 1; a.money = 20
    apply(m, 'a', { a: 'fire', aim: { weapon: 'sunfall', power: 12, elevation: 80, heading: Math.PI } }, T0)
    expect(a.money).toBe(0)
    expect(a.score).toBeLessThan(0)
  })
  it('burns a tank that starts its turn standing in fire', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x + 4, 0] })
    m.players.find(p => p.id === 'a')!.ammo.ember = 1
    apply(m, 'a', { a: 'fire', aim: { ...slug(50), weapon: 'ember' } }, T0)
    const b = m.world!.tanks.find(t => t.id === 'b')!
    expect(b.hp).toBe(82)
    expect(m.fires).toHaveLength(1)
    const fx = apply(m, SYSTEM, { a: 'resolved' }, T0)
    expect(fx.some(e => e.e === 'burn')).toBe(true)
    expect(b.hp).toBe(64)
    expect(currentPlayerId(m)).toBe('b')
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.fires).toHaveLength(0)
    expect(b.hp).toBe(64)
  })
})

describe('shop and match end', () => {
  function inShop(): Match {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0] })
    const x = landingX(m, 'a', 50)
    arena(m, 'a', { a: [0, 0], b: [x, 0] })
    m.world!.tanks.find(t => t.id === 'b')!.hp = 5
    apply(m, 'a', { a: 'fire', aim: slug(50) }, T0)
    apply(m, SYSTEM, { a: 'resolved' }, T0)
    return m
  }
  it('sells what the player can afford and nothing else', () => {
    const m = inShop()
    const b = m.players.find(p => p.id === 'b')!
    const heavy = b.ammo.heavy, had = b.money
    apply(m, 'b', { a: 'buy', item: 'heavy' }, T0)
    expect(b.ammo.heavy).toBe(heavy + 3)
    expect(b.money).toBe(had - 500)
    apply(m, 'b', { a: 'buy', item: 'chute' }, T0)
    expect(b.items.chute).toBeGreaterThanOrEqual(2)
    const before = JSON.stringify(b)
    expect(rejects(apply(m, 'b', { a: 'buy', item: 'sunfall' }, T0))).toBe(1)
    expect(rejects(apply(m, 'b', { a: 'buy', item: 'slug' }, T0))).toBe(1)
    expect(rejects(apply(m, 'b', { a: 'buy', item: 'gold' as never }, T0))).toBe(1)
    expect(JSON.stringify(b)).toBe(before)
  })
  it('refuses purchases outside the shop', () => {
    const m = started('a', 'b')
    expect(rejects(apply(m, 'a', { a: 'buy', item: 'heavy' }, T0))).toBe(1)
  })
  it('starts the next round on new ground when everyone is ready', () => {
    const m = inShop()
    const old = Array.from(m.world!.terrain.h)
    apply(m, 'a', { a: 'ready' }, T0)
    expect(m.phase).toBe('shop')
    const fx = apply(m, 'b', { a: 'ready' }, T0)
    expect(m.phase).toBe('playing')
    expect(m.round).toBe(1)
    expect(Array.from(m.world!.terrain.h)).not.toEqual(old)
    expect(m.world!.tanks.every(t => t.alive && t.hp === 100)).toBe(true)
    expect(fx.some(e => e.e === 'state' && e.terrain)).toBe(true)
  })
  it('starts the next round when the shop clock runs out', () => {
    const m = inShop()
    expect(m.turnEndsAt).toBe(T0 + 45000)
    apply(m, SYSTEM, { a: 'timeout' }, T0 + 45000)
    expect(m.phase).toBe('playing')
  })
  it('carries bought shields, parachutes and fuel into the round', () => {
    const m = inShop()
    for (const item of ['shield', 'fuel', 'chute'] as const) apply(m, 'b', { a: 'buy', item }, T0)
    apply(m, 'a', { a: 'ready' }, T0)
    apply(m, 'b', { a: 'ready' }, T0)
    const t = m.world!.tanks.find(k => k.id === 'b')!
    expect(t.shield).toBe(60)
    expect(t.fuel).toBe(30)
    expect(t.chutes).toBeGreaterThanOrEqual(1)
    expect(m.players.find(p => p.id === 'b')!.items.shield).toBe(0)
  })
  it('hides the seed from clients and sends terrain only when asked', () => {
    const m = started('a', 'b')
    const lean = publicView(m, T0, false), full = publicView(m, T0, true)
    expect(JSON.stringify(lean)).not.toContain('rngState')
    expect(JSON.stringify(lean)).not.toContain('"seed"')
    expect(lean.terrain).toBeUndefined()
    expect(full.terrain).toHaveLength(129 * 129)
    expect(lean.turn).toBe(currentPlayerId(m))
  })
  it('plays a whole match between bots to a finish, then allows a rematch', () => {
    const m = lobby('h')
    apply(m, 'h', { a: 'config', config: { rounds: 3 } }, T0)
    for (let i = 0; i < 3; i++) apply(m, 'h', { a: 'addBot', skill: 3 }, T0)
    apply(m, 'h', { a: 'start' }, T0)
    const rng = makeRng(99)
    let turns = 0
    while (m.phase !== 'over' && turns < 400) {
      if (m.phase === 'playing') {
        const id = currentPlayerId(m)!
        const fx = apply(m, id, { a: 'fire', aim: botAim(m, id, rng) }, T0)
        expect(rejects(fx)).toBe(0)
        apply(m, SYSTEM, { a: 'resolved' }, T0)
        turns++
      } else if (m.phase === 'shop') apply(m, 'h', { a: 'ready' }, T0)
      else throw new Error('stuck in ' + m.phase)
    }
    expect(m.phase).toBe('over')
    expect(m.round).toBe(3)
    expect(turns).toBeLessThan(400)
    expect(Math.max(...m.players.map(p => p.score))).toBeGreaterThan(0)
    expect(JSON.stringify(publicView(m, T0, true))).not.toMatch(/NaN|null,null/)
    expect(rejects(apply(m, m.players[1].id, { a: 'rematch' }, T0))).toBe(1)
    apply(m, 'h', { a: 'rematch' }, T0)
    expect(m.phase).toBe('lobby')
    expect(m.players.every(p => p.score === 0 && p.money === START_MONEY)).toBe(true)
  })
})

describe('supply crates', () => {
  it('drops crates on dry land, clear of every tank, when a round starts', () => {
    const m = started('a', 'b', 'c')
    expect(m.crates).toHaveLength(CRATES_PER_ROUND)
    for (const c of m.crates) {
      expect(heightAt(m.world!.terrain, c.x, c.z)).toBeGreaterThan(WATER_LEVEL + 1)
      for (const t of m.world!.tanks) expect(Math.hypot(t.pos.x - c.x, t.pos.z - c.z)).toBeGreaterThan(12)
    }
    const seen = publicView(m, T0, false).crates
    expect(seen).toHaveLength(CRATES_PER_ROUND)
    expect(seen[0].y).toBeCloseTo(heightAt(m.world!.terrain, seen[0].x, seen[0].z), 3)
  })
  it('gives the crate to whoever lands a shell on it', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [-100, 0] })
    const x = landingX(m, 'a', 50)
    m.crates = [{ id: 7, x: x + 1, z: 0 }, { id: 8, x: -60, z: 60 }]
    const a = m.players.find(p => p.id === 'a')!
    const before = JSON.stringify([a, m.world!.tanks.find(t => t.id === 'a')])
    const score = a.score
    const shot = shotOf(apply(m, 'a', { a: 'fire', aim: slug(50) }, T0))!
    expect(shot.pickups).toHaveLength(1)
    expect(shot.pickups![0]).toMatchObject({ id: 7, by: 'a' })
    expect(shot.pickups![0].text.length).toBeGreaterThan(1)
    expect(shot.pickups![0].t).toBeGreaterThan(0)
    expect(m.crates.map(c => c.id)).toEqual([8])
    expect(JSON.stringify([a, m.world!.tanks.find(t => t.id === 'a')])).not.toBe(before)
    expect(a.score).toBe(score + CRATE_SCORE)
  })
  it('leaves crates alone when the shell lands elsewhere', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [-100, 0] })
    m.crates = [{ id: 7, x: landingX(m, 'a', 50) + 30, z: 0 }]
    const shot = shotOf(apply(m, 'a', { a: 'fire', aim: slug(50) }, T0))!
    expect(shot.pickups ?? []).toHaveLength(0)
    expect(m.crates).toHaveLength(1)
  })
  it('never holds more than the limit however long the round runs', () => {
    const m = started('a', 'b')
    arena(m, 'a', { a: [0, 0], b: [100, 0] })
    for (let i = 0; i < 10; i++) apply(m, SYSTEM, { a: 'timeout' }, T0)
    expect(m.phase).toBe('playing')
    expect(m.crates.length).toBeGreaterThan(CRATES_PER_ROUND - 1)
    expect(m.crates.length).toBeLessThanOrEqual(CRATE_MAX)
  })
})
