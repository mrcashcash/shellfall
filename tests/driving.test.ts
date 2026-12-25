import { describe, expect, it } from 'vitest'
import { botDrive } from '../src/shared/bot'
import { HILL_FUEL, WATER_LEVEL } from '../src/shared/constants'
import { SYSTEM, apply, createMatch, type Action, type Match } from '../src/shared/match'
import { canDrive, driveCost, driveSlope, driveTank } from '../src/shared/sim'
import { flatTerrain, heightAt } from '../src/shared/terrain'
import { BODIES, FUEL_UNITS, TRACK_FUEL } from '../src/shared/weapons'
import { printHeading } from '../src/client/scene/wear'
import { flatWorld } from './helpers'

const HOVER = BODIES.findIndex(b => b.name === 'Hover')

/**
 * Two people, a and b, in a match on flat ground with no crates, weather or wind. `a` moves first in every round.
 * `next` ends the round (a knocks b out), lets `shop` buy, and begins the next one on flat ground again.
 */
function duel(o: { body?: number; mode?: 'classic' | 'hill' | 'flag' } = {}) {
  const m = createMatch('ABCDE', 7)
  let now = 1000
  const act = (by: string, action: Action) => apply(m, by, action, (now += 1000))
  const ok = (by: string, action: Action) => expect(act(by, action).filter(e => e.e === 'reject')).toEqual([])
  for (const id of ['a', 'b']) ok(SYSTEM, { a: 'join', id, name: id.toUpperCase() })
  ok('a', { a: 'config', config: { rounds: 5, mode: o.mode ?? 'classic', rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } })
  if (o.body !== undefined) ok('a', { a: 'setup', body: o.body })
  const tank = (id: string) => m.world!.tanks.find(t => t.id === id)!
  const player = (id: string) => m.players.find(p => p.id === id)!
  const level = () => {
    const w = m.world!
    w.terrain = flatTerrain(10)
    m.order = ['a', 'b']
    m.turn = 0
    tank('a').pos = { x: 0, y: 10, z: 0 }
    tank('b').pos = { x: 60, y: 10, z: 0 }
    if (m.hill) m.hill = { x: 0, z: 100, r: 5 }
    if (m.prize) m.prize = { x: 0, z: 100, holder: null }
  }
  ok('a', { a: 'start' })
  level()
  const next = (shop: () => void = () => {}) => {
    // the round ends as it would in play: the last enemy is gone when the turn changes
    tank('b').alive = false
    ok(SYSTEM, { a: 'timeout' })
    expect(m.phase).toBe('shop')
    shop()
    ok('a', { a: 'ready' })
    ok('b', { a: 'ready' })
    expect(m.phase).toBe('playing')
    level()
  }
  return { m, act, ok, tank, player, next }
}

describe('fuel from one round to the next', () => {
  it('burns the fuel a body brings before the fuel that was bought', () => {
    const g = duel({ body: HOVER })
    const free = BODIES[HOVER].fuel
    expect(g.tank('a').fuel).toBe(free)
    g.next(() => g.ok('a', { a: 'buy', item: 'fuel' }))
    expect(g.tank('a').fuel).toBe(free + FUEL_UNITS)
    for (let i = 0; i < 5; i++) g.ok('a', { a: 'drive', dx: 2, dz: 0 })
    expect(g.tank('a').fuel).toBe(free + FUEL_UNITS - 10)
    g.next()
    // ten units driven came out of the free twenty-five: all thirty bought are still there
    expect(g.player('a').items.fuel).toBe(FUEL_UNITS)
    expect(g.tank('a').fuel).toBe(free + FUEL_UNITS)
  })
  it('takes from the bought fuel only what was driven beyond the free fuel', () => {
    const g = duel({ body: HOVER })
    g.next(() => g.ok('a', { a: 'buy', item: 'fuel' }))
    for (let i = 0; i < 20; i++) g.ok('a', { a: 'drive', dx: i < 10 ? 2 : -2, dz: 0 })
    expect(g.tank('a').fuel).toBe(15)
    g.next()
    expect(g.player('a').items.fuel).toBe(15)
    expect(g.tank('a').fuel).toBe(BODIES[HOVER].fuel + 15)
  })
  it('gives wide tracks the same fuel every round, driven or not', () => {
    const g = duel()
    g.player('a').upgrades = { tracks: 1 }
    g.next()
    expect(g.tank('a').fuel).toBe(TRACK_FUEL)
    g.next()
    expect(g.player('a').items.fuel).toBe(0)
    expect(g.tank('a').fuel).toBe(TRACK_FUEL)
    g.ok('a', { a: 'drive', dx: 2, dz: 0 })
    g.next()
    expect(g.tank('a').fuel).toBe(TRACK_FUEL)
  })
  it('keeps no free fuel on a body with none, and never makes fuel from nothing', () => {
    const g = duel()
    g.next()
    expect(g.player('a').items.fuel).toBe(0)
    expect(g.tank('a').fuel).toBe(0)
  })
  for (const mode of ['hill', 'flag'] as const) it(`in ${mode} mode the fuel everyone is given is not kept, and bought fuel is`, () => {
    const g = duel({ mode })
    expect(g.tank('a').fuel).toBe(HILL_FUEL)
    g.next(() => g.ok('a', { a: 'buy', item: 'fuel' }))
    expect(g.tank('a').fuel).toBe(HILL_FUEL + FUEL_UNITS)
    // nothing driven: the round's gift is gone and the thirty bought remain
    g.next()
    expect(g.player('a').items.fuel).toBe(FUEL_UNITS)
    expect(g.tank('a').fuel).toBe(HILL_FUEL + FUEL_UNITS)
    // driven down to less than was bought: that is what is left of it
    for (let i = 0; i < 20; i++) g.ok('a', { a: 'drive', dx: i < 10 ? 2 : -2, dz: 0 })
    expect(g.tank('a').fuel).toBe(HILL_FUEL + FUEL_UNITS - 40)
    g.next()
    expect(g.player('a').items.fuel).toBe(HILL_FUEL + FUEL_UNITS - 40)
  })
})

describe('a step of driving', () => {
  it('costs exactly its length whichever way the tank points: thirty fuel is fifteen steps of two at every heading', () => {
    for (let deg = 0; deg < 360; deg++) {
      const w = flatWorld(['a', 0, 0]), t = w.tanks[0], a = (deg * Math.PI) / 180
      t.fuel = 30
      let steps = 0
      while (steps < 40 && driveTank(w, 'a', Math.cos(a) * 2, Math.sin(a) * 2)) steps++
      expect(steps, `heading ${deg}`).toBe(15)
      expect(t.fuel, `heading ${deg}`).toBe(0)
    }
  })
  it('costs a quarter less for each level of wide tracks, to the last drop', () => {
    expect([0, 1, 2, 3].map(k => driveCost(2, k))).toEqual([2, 1.5, 1, 0.5])
    for (let deg = 0; deg < 360; deg += 7) {
      const w = flatWorld(['a', 0, 0]), t = w.tanks[0], a = (deg * Math.PI) / 180
      Object.assign(t, { fuel: 30, tracks: 1 })
      let steps = 0
      while (steps < 40 && driveTank(w, 'a', Math.cos(a) * 2, Math.sin(a) * 2)) steps++
      expect(steps, `heading ${deg}`).toBe(20)
      expect(t.fuel).toBe(0)
    }
  })
  it('is refused when it is too short to be one', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks[0].fuel = 30
    for (const d of [1e-320, 1e-9, 0.005, 0]) expect(driveTank(w, 'a', d, 0), String(d)).toBe(false)
    expect(w.tanks[0]).toMatchObject({ fuel: 30, pos: { x: 0, z: 0 } })
    expect(w.tanks[0].moved).toBeUndefined()
    expect(driveTank(w, 'a', 0.5, 0)).toBe(true)
    expect(w.tanks[0].fuel).toBe(29.5)
  })
  it('is refused through the rules too, and for anything that is not a number', () => {
    const g = duel({ body: HOVER })
    for (const [dx, dz] of [[1e-320, 0], [NaN, 0], [Infinity, 0], ['2', 0], [4, 0]]) expect(g.act('a', { a: 'drive', dx: dx as number, dz: dz as number })).toEqual([{ e: 'reject', to: 'a', why: 'cannot drive there' }])
    expect(g.tank('a').fuel).toBe(BODIES[HOVER].fuel)
  })
  it('can be asked about without being taken', () => {
    const w = flatWorld(['a', 0, 0], ['b', 4.5, 0])
    w.tanks[0].fuel = 2
    expect(canDrive(w, w.tanks[0], 0, 2)).toBe(true)
    // into another tank
    expect(canDrive(w, w.tanks[0], 2, 0)).toBe(false)
    expect(w.tanks[0]).toMatchObject({ fuel: 2, pos: { x: 0, z: 0 } })
    w.tanks[0].fuel = 1.9
    expect(canDrive(w, w.tanks[0], 0, 2)).toBe(false)
    w.tanks[0].tracks = 1
    expect(canDrive(w, w.tanks[0], 0, 2)).toBe(true)
  })
  it('climbs less in the wet and more on wide tracks', () => {
    expect(driveSlope({})).toBeCloseTo(1.2)
    expect(driveSlope({ wet: true })).toBeCloseTo(0.72)
    expect(driveSlope({ wet: true }, 2)).toBeCloseTo(1.02)
  })
})

describe('a bot that drives', () => {
  /** a bot with wet feet on a shore: a bank to the east that is climbable when dry but not in the rain, and a gentle rise to the north */
  function shore(wet: boolean, tracks = 0): { m: Match; bot: string } {
    const m = createMatch('ABCDE', 11)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, 0)
    apply(m, 'a', { a: 'addBot', skill: 3 }, 0)
    apply(m, 'a', { a: 'config', config: { rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: wet ? 'rain' : 'clear', wind: 'none' } as never } }, 0)
    apply(m, 'a', { a: 'start' }, 0)
    const w = m.world!, bot = m.players[1].id, n = w.terrain.n, cell = w.terrain.cell, mid = (n - 1) / 2
    expect(!!w.wet).toBe(wet)
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const x = (ix - mid) * cell, z = (iz - mid) * cell
      w.terrain.h[iz * n + ix] = WATER_LEVEL + 1 + Math.max(0, x) * 0.9 + Math.max(0, z) * 0.2
    }
    const put = (id: string, x: number, z: number) => { const t = w.tanks.find(k => k.id === id)!; t.pos = { x, y: heightAt(w.terrain, x, z), z } }
    put('a', -80, -80)
    put(bot, 0, 0)
    Object.assign(w.tanks.find(k => k.id === bot)!, { fuel: 20, ...(tracks ? { tracks } : {}) })
    m.order = [bot, 'a']
    m.turn = 0
    return { m, bot }
  }
  it('asks only for steps the rules will take: up the gentle rise in the rain, not the bank it cannot grip', () => {
    const { m, bot } = shore(true)
    const step = botDrive(m, bot)!
    expect(step).not.toBeNull()
    // straight up the bank is the highest ground, and the one step the rain rules out
    expect(step.dx).toBeLessThan(1.9)
    const before = m.world!.tanks.find(t => t.id === bot)!.pos.y
    expect(apply(m, bot, step, 5000).filter(e => e.e === 'reject')).toEqual([])
    expect(m.world!.tanks.find(t => t.id === bot)!.pos.y).toBeGreaterThan(before)
  })
  it('takes the steep bank when it is dry, and in the rain on wide tracks', () => {
    for (const s of [shore(false), shore(true, 2)]) {
      const step = botDrive(s.m, s.bot)!
      expect(step.dx).toBeGreaterThan(1)
      expect(apply(s.m, s.bot, step, 5000).filter(e => e.e === 'reject')).toEqual([])
    }
  })
  it('drives on the last of its fuel when wide tracks make a step cheaper, and not without them', () => {
    const cheap = shore(false, 1), dear = shore(false)
    for (const s of [cheap, dear]) s.m.world!.tanks.find(t => t.id === s.bot)!.fuel = 1.5
    expect(botDrive(dear.m, dear.bot)).toBeNull()
    const step = botDrive(cheap.m, cheap.bot)!
    expect(apply(cheap.m, cheap.bot, step, 5000).filter(e => e.e === 'reject')).toEqual([])
    expect(cheap.m.world!.tanks.find(t => t.id === cheap.bot)!.fuel).toBe(0)
  })
  it('does not ask to drive through a building on its way to the hill', () => {
    const m = createMatch('ABCDE', 11)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, 0)
    apply(m, 'a', { a: 'addBot', skill: 3 }, 0)
    apply(m, 'a', { a: 'config', config: { mode: 'hill', rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } }, 0)
    apply(m, 'a', { a: 'start' }, 0)
    const w = m.world!, bot = m.players[1].id, me = w.tanks.find(t => t.id === bot)!
    w.terrain = flatTerrain(10)
    w.tanks.find(t => t.id === 'a')!.pos = { x: -80, y: 10, z: -80 }
    me.pos = { x: 0, y: 10, z: 0 }
    me.fuel = 40
    m.hill = { x: 40, z: 0, r: 6 }
    m.order = [bot, 'a']
    m.turn = 0
    // a wall right across the straight way there
    w.structs = [{ id: 1, kind: 'wall', x: 4, z: 0, y: 9, w: 3, d: 16, h: 7, hp: 45, max: 45 }]
    for (let i = 0; i < 10; i++) {
      const step = botDrive(m, bot)
      if (!step) break
      expect(apply(m, bot, step, 5000 + i).filter(e => e.e === 'reject'), `step ${i}`).toEqual([])
    }
  })
})

describe('the marks a tank leaves', () => {
  it('point the way travelled for tracks, wheels and a hover, forward or back', () => {
    for (const drive of [0, 1, 2]) {
      expect(printHeading(drive, 0, 0)).toBe(0)
      expect(printHeading(drive, 0, Math.PI)).toBe(Math.PI)
    }
  })
  it('point where the hull faces for legs, so backing up leaves prints that face forward', () => {
    expect(printHeading(3, 0.1, 0.1)).toBeCloseTo(0.1)
    // travelling the opposite way to the nose: the prints still face the nose's way
    expect(Math.cos(printHeading(3, 0, Math.PI))).toBeCloseTo(1)
    expect(Math.cos(printHeading(3, 1, 1 + Math.PI) - 1)).toBeCloseTo(1)
  })
})
