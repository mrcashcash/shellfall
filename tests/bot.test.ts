import { describe, expect, it } from 'vitest'
import { ELEV_MAX, ELEV_MIN, HALF, POWER_MAX, POWER_MIN } from '../src/shared/constants'
import { botAim, botShop } from '../src/shared/bot'
import { SYSTEM, apply, createMatch, currentPlayerId } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { predictLanding } from '../src/shared/sim'
import { flatTerrain } from '../src/shared/terrain'
import { ITEMS, WEAPONS } from '../src/shared/weapons'

function duel(windX = 0) {
  const m = createMatch('ABCDE', 5)
  apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, 0)
  apply(m, 'a', { a: 'addBot', skill: 3 }, 0)
  apply(m, 'a', { a: 'start' }, 0)
  const w = m.world!
  w.terrain = flatTerrain(10)
  w.structs = []
  m.crates = [] // these tests are about hitting a tank
  w.wind = { x: windX, y: 0, z: windX / 2 }
  const bot = m.players[1]
  for (const k of Object.keys(bot.ammo) as (keyof typeof bot.ammo)[]) if (k !== 'slug') bot.ammo[k] = 0
  const me = w.tanks.find(t => t.id === bot.id)!, foe = w.tanks.find(t => t.id === 'a')!
  me.pos = { x: -50, y: 10, z: 0 }
  foe.pos = { x: 50, y: 10, z: 0 }
  return { m, bot, me, foe }
}

describe('bots', () => {
  it('lands a shot close to a target 100 units away', () => {
    const { m, bot, me, foe } = duel()
    const aim = botAim(m, bot.id, makeRng(1))
    const land = predictLanding(m.world!, me, aim)!
    expect(Math.hypot(land.x - foe.pos.x, land.z - foe.pos.z)).toBeLessThan(12)
  })
  it('ranges in: after a few shots it lands much closer than its first try can', () => {
    const { m, bot, me, foe } = duel()
    me.shots = 6
    for (let seed = 1; seed <= 8; seed++) {
      const land = predictLanding(m.world!, me, botAim(m, bot.id, makeRng(seed)))!
      expect(Math.hypot(land.x - foe.pos.x, land.z - foe.pos.z)).toBeLessThan(3.5)
    }
  })
  it('lobs over a high ridge that a flatter shot would hit, on medium skill too', () => {
    const { m, bot, me, foe } = duel()
    bot.bot = 2
    me.shots = 9
    const t = m.world!.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (Math.abs(-HALF + x * t.cell - 25) < 5) t.h[z * t.n + x] = 50
    for (let seed = 1; seed <= 8; seed++) {
      const land = predictLanding(m.world!, me, botAim(m, bot.id, makeRng(seed)))!
      expect(Math.hypot(land.x - foe.pos.x, land.z - foe.pos.z)).toBeLessThan(8)
    }
  })
  it('allows for the wind', () => {
    const { m, bot, me, foe } = duel(6)
    const land = predictLanding(m.world!, me, botAim(m, bot.id, makeRng(2)))!
    expect(Math.hypot(land.x - foe.pos.x, land.z - foe.pos.z)).toBeLessThan(10)
  })
  it('always returns a legal aim with a weapon it owns', () => {
    const { m, bot } = duel(-8)
    const rng = makeRng(3)
    for (let i = 0; i < 50; i++) {
      const a = botAim(m, bot.id, rng)
      expect(a.power).toBeGreaterThanOrEqual(POWER_MIN)
      expect(a.power).toBeLessThanOrEqual(POWER_MAX)
      expect(a.elevation).toBeGreaterThanOrEqual(ELEV_MIN)
      expect(a.elevation).toBeLessThanOrEqual(ELEV_MAX)
      expect(Number.isFinite(a.heading)).toBe(true)
      expect(a.weapon).toBe('slug')
    }
    expect(currentPlayerId(m)).toBeTruthy()
  })
  /** the landing points of the bot's shots with a given weapon, over many throws of the dice */
  const drops = (weapon: 'smoke' | 'magnet', set: (d: ReturnType<typeof duel>) => void) => {
    const d = duel(4)
    d.bot.ammo[weapon] = 2
    set(d)
    const out: { x: number; z: number }[] = []
    for (let s = 1; s <= 120; s++) {
      const aim = botAim(d.m, d.bot.id, makeRng(s))
      if (aim.weapon === weapon) out.push(predictLanding(d.m.world!, d.me, aim)!)
    }
    return { out, ...d }
  }
  it('drops smoke on itself when hurt, close enough to stand in it', () => {
    const { out, me } = drops('smoke', d => { d.me.hp = 30 })
    expect(out.length).toBeGreaterThan(10)
    for (const p of out) expect(Math.hypot(p.x - me.pos.x, p.z - me.pos.z)).toBeLessThan(WEAPONS.smoke.blast - 2)
  })
  it('never spends smoke while healthy, or when it already stands in some', () => {
    expect(drops('smoke', () => {}).out).toHaveLength(0)
    expect(drops('smoke', d => { d.me.hp = 30; d.m.fields = [{ kind: 'smoke', x: -50, y: 10, z: 0, r: 12, turnsLeft: 3 }] }).out).toHaveLength(0)
  })
  it('sets a magnet beside itself, near enough to guard it and not on top of it', () => {
    const { out, me } = drops('magnet', d => { d.me.hp = 60 })
    expect(out.length).toBeGreaterThan(5)
    for (const p of out) {
      const d = Math.hypot(p.x - me.pos.x, p.z - me.pos.z)
      expect(d).toBeGreaterThan(8)
      expect(d).toBeLessThan(WEAPONS.magnet.blast)
    }
  })
  it('goes for the kill instead of hiding when the target is nearly finished', () => {
    expect(drops('smoke', d => { d.me.hp = 30; d.foe.hp = 15 }).out).toHaveLength(0)
  })
  it('buys smoke or a magnet now and then', () => {
    const { m, bot } = duel()
    const seen = new Set<string>()
    for (let round = 1; round <= 8; round++) { m.round = round; bot.money = 6000; for (const id of botShop(m, bot.id)) seen.add(id) }
    expect(seen.has('smoke')).toBe(true)
    expect(seen.has('magnet')).toBe(true)
  })
  it('shops within its budget', () => {
    const { m, bot } = duel()
    bot.money = 2000
    const list = botShop(m, bot.id)
    expect(list.length).toBeGreaterThan(0)
    const cost = list.reduce((s, id) => s + (id in WEAPONS ? WEAPONS[id as keyof typeof WEAPONS].price : ITEMS[id as keyof typeof ITEMS].price), 0)
    expect(cost).toBeLessThanOrEqual(2000)
    bot.money = 0
    expect(botShop(m, bot.id)).toEqual([])
  })
})
