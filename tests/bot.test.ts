import { describe, expect, it } from 'vitest'
import { ELEV_MAX, ELEV_MIN, HALF, POWER_MAX, POWER_MIN } from '../src/shared/constants'
import { botAim, botDrive, botGear, botShop } from '../src/shared/bot'
import { SYSTEM, apply, createMatch, currentPlayerId } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { predictLanding } from '../src/shared/sim'
import { flatTerrain } from '../src/shared/terrain'
import { ITEMS, UPGRADE_IDS, WEAPONS } from '../src/shared/weapons'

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
  it('uses the selected difficulty’s configured spread and attack shell preferences', () => {
    const { m, bot } = duel()
    m.weather = 'clear'
    bot.ammo.heavy = 3
    m.config.balance = { bots: { sharp: {
      initialError: 0, minError: 0, shellChance: 100, shellHull: 0, premiumChance: 100, premiumHull: 0,
    } } }
    const first = botAim(m, bot.id, makeRng(1))
    expect(first.weapon).toBe('heavy')
    expect(botAim(m, bot.id, makeRng(2))).toEqual(first)
    m.config.balance.bots!.sharp!.shellChance = 0
    expect(botAim(m, bot.id, makeRng(1)).weapon).toBe('slug')
    m.config.campaign = 0
    expect(botAim(m, bot.id, makeRng(1))).not.toEqual(botAim(m, bot.id, makeRng(2)))
  })

  it('limits shopping to the configured share of its cash and skips disabled shell purchases', () => {
    const { m, bot } = duel()
    bot.money = 4000
    bot.items.chute = 0
    m.config.balance = { bots: { sharp: { budget: 10, buyShells: 0, repairCash: -1, upgradeCash: -1, gearCash: -1 } } }
    const items = botShop(m, bot.id)
    expect(items).toContain('chute')
    expect(items.every(id => Object.hasOwn(ITEMS, id))).toBe(true)
    const cost = items.reduce((sum, id) => sum + ITEMS[id as keyof typeof ITEMS].price, 0)
    expect(cost).toBeLessThanOrEqual(400)
    m.config.balance.bots!.sharp!.budget = 0
    expect(botShop(m, bot.id)).toEqual([])
  })

  it('checks the configured hull and wind thresholds before using gear', () => {
    const { m, bot, me } = duel(4)
    bot.items.calm = 1
    bot.items.cell = 1
    me.hp = 65
    m.config.balance = { bots: { sharp: { calmWind: 3.5, cellHull: 70 } } }
    expect(botGear(m, bot.id, makeRng(1))).toEqual({ a: 'use', item: 'cell' })
    m.config.balance.bots!.sharp!.cellHull = 0
    expect(botGear(m, bot.id, makeRng(1))).toEqual({ a: 'use', item: 'calm' })
    m.config.balance.bots!.sharp!.calmWind = -1
    expect(botGear(m, bot.id, makeRng(1))).toBeNull()
  })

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
  it('buys a quake and every kind of upgrade but the mine detector somewhere along a long match', () => {
    const { m, bot } = duel()
    m.config.mode = 'hill'
    const seen = new Set<string>()
    for (let round = 1; round <= 14; round++) { m.round = round; bot.money = 9000; bot.upgrades = {}; for (const id of botShop(m, bot.id)) seen.add(id) }
    for (const id of ['quake', 'mud', ...UPGRADE_IDS.filter(k => k !== 'detector')]) expect(seen.has(id), id).toBe(true)
    // a bot is told nothing of mines it did not lay, and ranges in by its own shots
    expect(seen.has('detector')).toBe(false)
    expect(seen.has('spotting')).toBe(false)
  })
  it('does not always fire its dearest shell at a healthy target', () => {
    const { m, bot } = duel()
    bot.ammo.sunfall = 9; bot.ammo.heavy = 9; bot.ammo.lance = 9
    const fired = new Set<string>()
    for (let s = 1; s <= 80; s++) fired.add(botAim(m, bot.id, makeRng(s)).weapon)
    expect(fired.has('sunfall')).toBe(true)
    expect(fired.size).toBeGreaterThanOrEqual(3)
  })
  it('throws up a wall of mud toward its enemy when hurt, well clear of itself', () => {
    const d = duel()
    d.bot.ammo.mud = 2
    d.me.hp = 35
    const out: { x: number; z: number }[] = []
    for (let s = 1; s <= 120; s++) {
      const aim = botAim(d.m, d.bot.id, makeRng(s))
      if (aim.weapon === 'mud') out.push(predictLanding(d.m.world!, d.me, aim)!)
    }
    expect(out.length).toBeGreaterThan(8)
    for (const p of out) {
      expect(p.x - d.me.pos.x).toBeGreaterThan(8)
      expect(p.x - d.me.pos.x).toBeLessThan(24)
    }
    d.me.hp = 100
    for (let s = 1; s <= 60; s++) expect(botAim(d.m, d.bot.id, makeRng(s)).weapon).not.toBe('mud')
  })
  it('does not buy a loader where Heavy Slugs are banned', () => {
    const { m, bot } = duel()
    m.config.rules = { ...m.config.rules!, banned: ['heavy'] } as typeof m.config.rules
    for (let round = 1; round <= 14; round++) { m.round = round; bot.money = 9000; bot.upgrades = {}; expect(botShop(m, bot.id)).not.toContain('loader') }
  })
  it('shops within its budget', () => {
    const { m, bot } = duel()
    bot.money = 2000
    const list = botShop(m, bot.id)
    expect(list.length).toBeGreaterThan(0)
    const cost = list.reduce((s, id) => s + (id in WEAPONS ? WEAPONS[id as keyof typeof WEAPONS].price : id in ITEMS ? ITEMS[id as keyof typeof ITEMS].price : 0), 0)
    expect(cost).toBeLessThanOrEqual(2000)
    bot.money = 0
    expect(botShop(m, bot.id)).toEqual([])
  })
})

describe('bots in the modes that are about getting somewhere', () => {
  /** plays bot-only matches; how often a turn starts on the hill, or with the prize in someone's hands */
  const busy = (mode: 'hill' | 'flag') => {
    let turns = 0, good = 0
    for (let g = 0; g < 6; g++) {
      const m = createMatch('ABCDE', 1000 + g * 7919)
      let now = 1_000_000
      apply(m, SYSTEM, { a: 'join', id: 'h', name: 'H' }, now)
      for (let i = 0; i < 3; i++) apply(m, 'h', { a: 'addBot', skill: 2 }, now)
      m.players[0].bot = 2
      apply(m, 'h', { a: 'config', config: { mode, rounds: 3 } }, now)
      apply(m, 'h', { a: 'start' }, now)
      for (let guard = 0; m.phase !== 'over' && guard < 2000; guard++) {
        now += 1000
        if (m.phase === 'shop') now += 120_000
        if (m.phase !== 'playing') { apply(m, SYSTEM, { a: m.phase === 'resolving' ? 'resolved' : 'timeout' }, now); continue }
        const id = currentPlayerId(m)!, me = m.world!.tanks.find(t => t.id === id)!
        turns++
        if (m.prize?.holder || (m.hill && Math.hypot(me.pos.x - m.hill.x, me.pos.z - m.hill.z) <= m.hill.r)) good++
        for (let i = 0; i < 12 && currentPlayerId(m) === id; i++) { const step = botDrive(m, id); if (!step) break; apply(m, id, step, now) }
        if (currentPlayerId(m) === id && apply(m, id, { a: 'fire', aim: botAim(m, id, makeRng(guard + g)) }, now).some(e => e.e === 'reject')) apply(m, SYSTEM, { a: 'timeout' }, now)
      }
    }
    return good / turns
  }
  it('take and hold the hill', () => { expect(busy('hill')).toBeGreaterThan(0.12) })
  it('pick up the prize and run with it', () => { expect(busy('flag')).toBeGreaterThan(0.1) })
})
