import { describe, expect, it } from 'vitest'
import { ELEV_MAX, ELEV_MIN, POWER_MAX, POWER_MIN } from '../src/shared/constants'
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
