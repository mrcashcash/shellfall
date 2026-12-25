import { describe, expect, it } from 'vitest'
import { botGear, botShop } from '../src/shared/bot'
import { CRATE_MAX, FLARE_RANGE, SMOKE_ROUNDS } from '../src/shared/constants'
import { DROP_GRACE_MS, SYSTEM, apply, createMatch, crateCap, currentPlayerId, minesFor, publicView, purchase, GEAR, PLACED, type Action, type Effect } from '../src/shared/match'
import { matchFingerprint } from '../src/shared/replay'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'
import { RoomCore } from '../src/server/core'
import { makeRng } from '../src/shared/rng'
import { cellOf, fireDamage, predictLanding, resolveShot, spotShot, type World } from '../src/shared/sim'
import { flatTerrain } from '../src/shared/terrain'
import type { Aim, SimEvent, Tank, WeaponId } from '../src/shared/types'
import { CELL_POINTS, FIRE_DAMAGE, INSURANCE_PAYOUT, ITEMS, ITEM_IDS, UPGRADES, WEAPONS } from '../src/shared/weapons'
import { aim, flatWorld } from './helpers'

type Ev<K extends SimEvent['k']> = Extract<SimEvent, { k: K }>
const of = <K extends SimEvent['k']>(evs: SimEvent[], k: K) => evs.filter(e => e.k === k) as Ev<K>[]
const no = (why: string, to = 'a'): Effect[] => [{ e: 'reject', to, why }]

/** The aim, at 45 degrees, that lands this shell on a place: found by trying powers. */
function aimAt(w: World, from: Tank, x: number, z: number, weapon: WeaponId): Aim {
  const heading = Math.atan2(z - from.pos.z, x - from.pos.x), want = Math.hypot(x - from.pos.x, z - from.pos.z)
  let lo = 5, hi = 100
  for (let i = 0; i < 40; i++) {
    const power = (lo + hi) / 2, land = predictLanding(w, from, { heading, elevation: 45, power, weapon })
    if (!land || Math.hypot(land.x - from.pos.x, land.z - from.pos.z) > want) hi = power
    else lo = power
  }
  return { heading, elevation: 45, power: (lo + hi) / 2, weapon }
}

/**
 * A match under way on flat, empty ground in still, clear weather: people a, b, c... and then bots, each put where the
 * list says, moving in the order they are listed. No crate lies about unless a test puts one there.
 */
function table(spots: [number, number][], o: { bots?: number; teams?: boolean; mode?: 'classic' | 'hill' | 'flag' | 'range'; skill?: 1 | 2 | 3; crates?: 'none' | 'normal' | 'many' } = {}) {
  const m = createMatch('ABCDE', 7), people = spots.length - (o.bots ?? 0)
  const ids = 'abcdefgh'.slice(0, people).split('')
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, 0)
  for (let i = 0; i < (o.bots ?? 0); i++) apply(m, 'a', { a: 'addBot', skill: o.skill ?? 3 }, 0)
  apply(m, 'a', { a: 'config', config: { rounds: 3, teams: !!o.teams, mode: o.mode ?? 'classic', rules: { crates: o.crates ?? 'normal', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } }, 0)
  expect(apply(m, 'a', { a: 'start' }, 0).some(e => e.e === 'reject')).toBe(false)
  let now = 1000
  /** flat ground and everyone in place: done again whenever a round begins */
  const level = () => {
    const w = m.world!
    w.terrain = flatTerrain(10)
    m.order = m.players.map(p => p.id)
    m.turn = 0
    m.nextWind = { x: 0, y: 0, z: 0 }
    w.wind = { x: 0, y: 0, z: 0 }
    m.crates = []
    // no crate drops of its own accord while a test is looking
    m.crateRng = 1
    m.players.forEach((p, i) => {
      const t = w.tanks.find(k => k.id === p.id)!
      t.pos = { x: spots[i][0], y: 10, z: spots[i][1] }
      Object.assign(t, { hp: 100, max: 100, shield: 0, chutes: 0, fuel: 0 })
    })
    if (m.hill) m.hill = { x: 0, z: 0, r: m.hill.r }
  }
  level()
  for (const p of m.players) { p.items.repair = 0; for (const k of Object.keys(p.ammo) as WeaponId[]) if (k !== 'slug') p.ammo[k] = 0 }
  const tankOf = (id: string) => m.world!.tanks.find(t => t.id === id)!
  const player = (id: string) => m.players.find(p => p.id === id)!
  const act = (by: string, action: Action): Effect[] => apply(m, by, action, (now += 1000))
  const ok = (by: string, action: Action): Effect[] => { const fx = act(by, action); expect(fx.filter(e => e.e === 'reject')).toEqual([]); return fx }
  /** fires a shell from whoever is to move onto a place, and returns the shot; the turn has not passed yet */
  const fire = (weapon: WeaponId, x: number, z: number) => {
    const id = m.order[m.turn]
    player(id).ammo[weapon] = Math.max(1, player(id).ammo[weapon])
    const fx = act(id, { a: 'fire', aim: aimAt(m.world!, tankOf(id), x, z, weapon) })
    const shot = fx.find(e => e.e === 'shot')
    if (!shot || shot.e !== 'shot') throw new Error(`refused: ${JSON.stringify(fx)}`)
    return shot.events
  }
  /** the shot has been watched: the turn passes, or goes back after a Spotting Round */
  const pass = () => act(SYSTEM, { a: 'resolved' })
  /** a wasted turn: a slug into the corner of the map, then on */
  const idle = () => { const id = m.order[m.turn], t = tankOf(id); fire('slug', t.pos.x + (t.pos.x > 0 ? 30 : -30), t.pos.z + 70); return pass() }
  /** gives someone gear without a trip to the shop */
  const give = (id: string, item: keyof typeof ITEMS, n = 1) => { player(id).items[item] = n }
  /** through the shop and into the next round, on flat ground again */
  const nextRound = (shop: () => void = () => {}) => {
    expect(m.phase).toBe('shop')
    shop()
    for (const p of m.players) if (!p.bot) ok(p.id, { a: 'ready' })
    expect(m.phase).toBe('playing')
    level()
  }
  return { m, get w() { return m.world! }, tankOf, player, act, ok, fire, pass, idle, give, nextRound, level, turn: () => m.order[m.turn], clock: () => now }
}

describe('the gear, items and upgrades of the third batch, in the tables', () => {
  it('have the prices, packs and words the plan gives', () => {
    expect(ITEMS.flare).toMatchObject({ name: 'Supply Flare', price: 450, pack: 1, desc: 'Calls a crate down near you. Anyone can shoot it open.' })
    expect(ITEMS.discharger).toMatchObject({ name: 'Smoke Discharger', price: 250, pack: 1, desc: 'Smoke on your own position. Does not end your turn.' })
    expect(ITEMS.cell).toMatchObject({ name: 'Shield Cell', price: 450, pack: 1, desc: 'Raises a fresh 40-point shield on your turn. Does not end it.' })
    expect(ITEMS.insurance).toMatchObject({ name: 'Insurance', price: 300, pack: 1, desc: 'Pays $600 if you are knocked out this round. Lapses either way.' })
    expect(ITEMS.spotting).toMatchObject({ name: 'Spotting Round', price: 200, pack: 2, desc: 'One harmless shell to see where it lands. Does not end your turn.' })
    expect(UPGRADES.lining).toMatchObject({ name: 'Heat lining', prices: [300, 500, 800], step: 5 })
    expect(UPGRADES.detector).toMatchObject({ name: 'Mine detector', prices: [350, 600], step: 30 })
    expect([CELL_POINTS, INSURANCE_PAYOUT, FLARE_RANGE]).toEqual([40, 600, 40])
  })
  it('make gear of everything that is used by hand, and leave Insurance to work by itself', () => {
    for (const id of ['flare', 'discharger', 'cell', 'spotting'] as const) expect(GEAR.includes(id), id).toBe(true)
    expect((GEAR as string[]).includes('insurance')).toBe(false)
    expect(PLACED).toEqual(['teleport', 'decoy', 'flare'])
    for (const id of GEAR) expect(ITEM_IDS.includes(id), id).toBe(true)
  })
  it('give every new player a kit with a place for each of them', () => {
    const g = table([[0, 0], [80, 0]])
    for (const id of ITEM_IDS) expect(typeof g.player('a').items[id], id).toBe('number')
  })
  it('can be bought, a pack at a time, and a discharger not where smoke is banned', () => {
    const g = table([[0, 0], [80, 0]]), p = g.player('a')
    p.money = 5000
    for (const id of ['flare', 'discharger', 'cell', 'insurance', 'spotting', 'lining', 'detector']) expect(purchase(p, id), id).toBe(true)
    expect(p.items).toMatchObject({ flare: 1, discharger: 1, cell: 1, insurance: 1, spotting: 2 })
    expect(p.upgrades).toMatchObject({ lining: 1, detector: 1 })
    expect(p.money).toBe(5000 - 450 - 250 - 450 - 300 - 200 - 300 - 350)
    expect(purchase(p, 'discharger', ['smoke'])).toBe(false)
    expect(purchase(p, 'detector')).toBe(true)
    expect(purchase(p, 'detector')).toBe(false)
  })
})

describe('using gear: what the server checks for every piece', () => {
  const NEW = ['flare', 'discharger', 'cell', 'spotting'] as const
  it('is refused when it is not your turn, when you hold none, and for a thing that is not gear', () => {
    const g = table([[0, 0], [80, 0]])
    for (const item of NEW) {
      expect(g.act('a', { a: 'use', item, x: 10, z: 0 }), item).toEqual(no('you have none of those'))
      g.give('b', item)
      expect(g.act('b', { a: 'use', item, x: 70, z: 0 }), item).toEqual(no('not your turn', 'b'))
    }
    g.give('a', 'insurance')
    for (const item of ['insurance', 'shield', 'lining', '__proto__', 7, null, undefined]) expect(g.act('a', { a: 'use', item: item as never }), String(item)).toEqual(no('no such gear'))
    expect(g.act('zz', { a: 'use', item: 'cell' })).toEqual(no('not your turn', 'zz'))
  })
  it('is refused once the shot has been fired, and while it is in the air', () => {
    const g = table([[0, 0], [80, 0]])
    for (const item of NEW) g.give('a', item)
    g.fire('slug', 30, 70)
    for (const item of NEW) expect(g.act('a', { a: 'use', item, x: 10, z: 0 }), item).toEqual(no('not your turn'))
    expect(g.player('a').items).toMatchObject({ flare: 1, discharger: 1, cell: 1, spotting: 1 })
  })
  it('is refused to a tank that is out, whatever the turn says', () => {
    const g = table([[0, 0], [80, 0]])
    for (const item of NEW) g.give('a', item)
    g.tankOf('a').alive = false
    for (const item of NEW) expect(g.act('a', { a: 'use', item, x: 10, z: 0 }), item).toEqual(no('not your turn'))
  })
})

describe('Supply Flare', () => {
  it('puts a crate where it was thrown, at once, and the turn goes on', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'flare')
    g.ok('a', { a: 'use', item: 'flare', x: 20, z: 15 })
    expect(g.m.crates).toEqual([{ id: expect.any(Number), x: 20, z: 15 }])
    expect(g.player('a').items.flare).toBe(0)
    expect(g.m.phase).toBe('playing')
    expect(g.turn()).toBe('a')
    expect(publicView(g.m, 0, false, 'b').crates).toEqual([expect.objectContaining({ x: 20, z: 15, y: 10 })])
  })
  it('calls down a crate that anyone can shoot open', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'flare')
    g.ok('a', { a: 'use', item: 'flare', x: 30, z: 0 })
    g.idle()
    const before = g.player('b').score
    const fx = g.act('b', { a: 'fire', aim: aimAt(g.w, g.tankOf('b'), 30, 0, 'slug') })
    const shot = fx.find(e => e.e === 'shot')
    expect(shot && shot.e === 'shot' && shot.pickups?.length).toBe(1)
    expect(g.m.crates).toEqual([])
    expect(g.player('b').score).toBeGreaterThan(before)
  })
  it('is refused where crates are switched off, with the flare kept', () => {
    const g = table([[0, 0], [80, 0]], { crates: 'none' })
    g.give('a', 'flare')
    expect(crateCap(g.m.config)).toBe(0)
    expect(g.act('a', { a: 'use', item: 'flare', x: 20, z: 0 })).toEqual(no('no crates in this match'))
    expect(g.player('a').items.flare).toBe(1)
    expect(g.m.crates).toEqual([])
  })
  it('is refused when as many crates are out as the rules allow', () => {
    for (const crates of ['normal', 'many'] as const) {
      const g = table([[0, 0], [80, 0]], { crates })
      const cap = crateCap(g.m.config)
      expect(cap).toBe(crates === 'normal' ? CRATE_MAX : 6)
      g.give('a', 'flare', 2)
      g.m.crates = Array.from({ length: cap - 1 }, (_, i) => ({ id: 100 + i, x: -60 + i * 15, z: -60 }))
      g.ok('a', { a: 'use', item: 'flare', x: 20, z: 0 })
      expect(g.m.crates.length).toBe(cap)
      expect(g.act('a', { a: 'use', item: 'flare', x: 20, z: 12 })).toEqual(no('as many crates are out as there can be'))
      expect(g.player('a').items.flare).toBe(1)
    }
  })
  it('is refused for a place that is too far, off the map, in the sea, on a tank, on a crate, in a building, or no place at all', () => {
    const g = table([[0, 0], [30, 0]])
    g.give('a', 'flare')
    const bad = no('too far away, or not open ground')
    const tryAt = (x: unknown, z: unknown) => g.act('a', { a: 'use', item: 'flare', x: x as number, z: z as number })
    expect(tryAt(FLARE_RANGE + 0.5, 0)).toEqual(bad)
    expect(tryAt(29, 29)).toEqual(bad)
    for (const [x, z] of [[NaN, 0], [Infinity, 0], [0, -Infinity], ['5', 5], [null, 5], [undefined, undefined], [{}, 1], [1e308, 1e308]]) expect(tryAt(x, z), `${String(x)},${String(z)}`).toEqual(bad)
    // on the other tank
    expect(tryAt(30, 2)).toEqual(bad)
    // on a crate that is there already
    g.m.crates = [{ id: 50, x: 10, z: 10 }]
    expect(tryAt(11, 11)).toEqual(bad)
    // in a building
    g.w.structs = [{ id: 1, kind: 'tower', x: -15, z: 0, y: 9, w: 6, d: 6, h: 15, hp: 60, max: 60 }]
    expect(tryAt(-15, 1)).toEqual(bad)
    // under water
    g.w.water = 11
    expect(tryAt(0, 20)).toEqual(bad)
    g.w.water = undefined
    expect(g.player('a').items.flare).toBe(1)
    expect(g.m.crates.length).toBe(1)
    // and off the map, from a tank near its edge
    g.tankOf('a').pos = { x: 120, y: 10, z: 0 }
    expect(tryAt(125, 0)).toEqual(bad)
    g.ok('a', { a: 'use', item: 'flare', x: 100, z: 0 })
  })
})

describe('Smoke Discharger', () => {
  it('lays smoke on its own tank, as wide and as lasting as the shell\'s, and does not end the turn', () => {
    const g = table([[0, 0], [80, 0], [0, 80]])
    g.give('a', 'discharger')
    g.ok('a', { a: 'use', item: 'discharger' })
    expect(g.m.fields).toEqual([{ kind: 'smoke', x: 0, y: 10, z: 0, r: WEAPONS.smoke.blast, turnsLeft: SMOKE_ROUNDS * 3 + 1 }])
    expect(g.player('a').items.discharger).toBe(0)
    expect(g.m.phase).toBe('playing')
    expect(g.turn()).toBe('a')
    // a smoke shell fired in the same turn lasts exactly as long
    g.fire('smoke', 40, 40)
    expect(g.m.fields!.map(f => f.turnsLeft)).toEqual([SMOKE_ROUNDS * 3 + 1, SMOKE_ROUNDS * 3 + 1])
    g.pass()
    expect(g.m.fields!.map(f => f.turnsLeft)).toEqual([SMOKE_ROUNDS * 3, SMOKE_ROUNDS * 3])
    // and is gone after two times round the table
    for (let i = 0; i < SMOKE_ROUNDS * 3 - 1; i++) g.idle()
    expect(g.m.fields!.length).toBe(2)
    g.idle()
    expect(g.m.fields).toEqual([])
  })
  it('takes no place from the browser: whatever is sent with it, the smoke is on the tank', () => {
    const g = table([[10, -20], [80, 0]])
    g.give('a', 'discharger')
    g.ok('a', { a: 'use', item: 'discharger', x: 80, z: 0 })
    expect(g.m.fields).toEqual([expect.objectContaining({ x: 10, z: -20 })])
  })
})

describe('Shield Cell', () => {
  it('raises the shield to 40 when it was less, never adds to it, and does not end the turn', () => {
    for (const had of [0, 1, 25, 39]) {
      const g = table([[0, 0], [80, 0]])
      g.give('a', 'cell')
      g.tankOf('a').shield = had
      g.ok('a', { a: 'use', item: 'cell' })
      expect(g.tankOf('a').shield, `from ${had}`).toBe(CELL_POINTS)
      expect(g.player('a').items.cell).toBe(0)
      expect(g.m.phase).toBe('playing')
      expect(g.turn()).toBe('a')
    }
  })
  it('is refused, and kept, when the shield is already that strong', () => {
    for (const had of [40, 60, 100]) {
      const g = table([[0, 0], [80, 0]])
      g.give('a', 'cell')
      g.tankOf('a').shield = had
      expect(g.act('a', { a: 'use', item: 'cell' })).toEqual(no('your shield is at least that strong already'))
      expect(g.tankOf('a').shield).toBe(had)
      expect(g.player('a').items.cell).toBe(1)
    }
  })
  it('is not made bigger by a shield capacitor', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'cell')
    g.player('a').upgrades = { ward: 3 }
    g.ok('a', { a: 'use', item: 'cell' })
    expect(g.tankOf('a').shield).toBe(40)
  })
})

describe('Insurance', () => {
  /** a is insured; `how` puts a out, then the round is played to its end. Returns what a got */
  const round = (how: (g: ReturnType<typeof table>) => void, policies = 1) => {
    const g = table([[0, 0], [60, 0], [0, 60]])
    g.give('a', 'insurance', policies)
    const before = g.player('a').money
    how(g)
    // whoever is left fights on until one stands
    for (let i = 0; i < 12 && g.m.phase !== 'shop'; i++) {
      if (g.m.phase === 'resolving') { g.pass(); continue }
      const foe = g.w.tanks.find(t => t.alive && t.id !== g.turn())!
      foe.hp = 1
      g.fire('slug', foe.pos.x, foe.pos.z)
      g.pass()
    }
    expect(g.m.phase).toBe('shop')
    return { g, got: g.player('a').money - before, a: g.player('a') }
  }
  it('pays $600 to a holder knocked out by someone else, and shows it with the round\'s money', () => {
    const plain = round(g => { g.idle(); g.tankOf('a').hp = 1; g.fire('slug', 0, 0); g.pass() }, 0)
    const { got, a } = round(g => { g.idle(); g.tankOf('a').hp = 1; g.fire('slug', 0, 0); g.pass() })
    expect(a.outBy).toBe('b')
    expect(a.roundPaid).toBe(INSURANCE_PAYOUT)
    expect(got - plain.got).toBe(INSURANCE_PAYOUT)
    expect(a.roundEarned).toBe(got)
    expect(a.items.insurance).toBe(0)
    expect(plain.a.roundPaid).toBeUndefined()
  })
  it('pays for an enemy\'s mine and for an enemy\'s fire, which are someone else\'s doing', () => {
    const mine = round(g => { g.m.mines = [{ id: 1, x: 2, z: 0, by: 'b' }]; g.tankOf('a').hp = 1; g.tankOf('a').fuel = 10; g.ok('a', { a: 'drive', dx: 1, dz: 0 }) })
    expect(mine.a.roundPaid).toBe(INSURANCE_PAYOUT)
    const fire = round(g => {
      g.idle(); g.idle(); g.tankOf('a').hp = 5
      g.m.fires = [{ cells: [cellOf(g.w.terrain, 0, 0)], turnsLeft: 9, by: 'c' }]
      g.idle()
      expect(g.tankOf('a').alive).toBe(false)
    })
    expect(fire.a.roundPaid).toBe(INSURANCE_PAYOUT)
  })
  it('pays nothing for a holder who put themselves out: their own shell, their own mine, a fall of their own making', () => {
    const shell = round(g => { g.tankOf('a').hp = 1; g.act('a', { a: 'fire', aim: { heading: 0, elevation: 89, power: 5, weapon: 'slug' } }); g.pass() })
    expect(shell.g.tankOf('a').alive).toBe(false)
    expect(shell.a.outBy).toBeUndefined()
    expect(shell.a.roundPaid).toBeUndefined()
    expect(shell.a.items.insurance).toBe(0)
    const mine = round(g => { g.m.mines = [{ id: 1, x: 0, z: 0, by: 'a' }]; g.tankOf('a').hp = 1; g.idle(); g.tankOf('b').pos = { x: 2, y: 10, z: 0 }; g.tankOf('b').fuel = 10; g.ok('b', { a: 'drive', dx: 0.5, dz: 0 }) })
    expect(mine.g.tankOf('a').alive).toBe(false)
    expect(mine.a.roundPaid).toBeUndefined()
  })
  it('pays nothing for the sea or the lightning, which are nobody', () => {
    const g = table([[0, 0], [60, 0], [0, 60]])
    g.give('a', 'insurance')
    g.m.weather = 'storm'
    g.m.bolt = { x: 60, z: 0 }
    g.tankOf('b').hp = 1
    g.give('b', 'insurance')
    g.idle()
    expect(g.tankOf('b').alive).toBe(false)
    expect(g.player('b').outBy).toBeUndefined()
  })
  it('lapses when the round ends for a holder who came through it, one policy a round', () => {
    const g = table([[0, 0], [60, 0]])
    g.give('a', 'insurance', 2)
    const before = g.player('b').money
    g.tankOf('b').hp = 1
    g.fire('slug', 60, 0)
    g.pass()
    expect(g.m.phase).toBe('shop')
    expect(g.player('a').items.insurance).toBe(1)
    expect(g.player('a').roundPaid).toBeUndefined()
    // b held none and gets none
    expect(g.player('b').roundPaid).toBeUndefined()
    expect(g.player('b').money - before).toBeLessThan(INSURANCE_PAYOUT)
    g.nextRound()
    expect(g.player('a').outBy).toBeUndefined()
    g.tankOf('b').hp = 1
    g.fire('slug', 60, 0)
    g.pass()
    expect(g.player('a').items.insurance).toBe(0)
  })
  it('pays a holder whose own team-mate put them out', () => {
    const g = table([[0, 0], [30, 0], [0, 80], [80, 80]], { teams: true })
    const mate = g.m.players.find(p => p.id !== 'a' && p.team === g.player('a').team)!
    g.give('a', 'insurance')
    g.m.order = [mate.id, ...g.m.players.filter(p => p !== mate).map(p => p.id)]
    g.tankOf('a').hp = 1
    g.fire('slug', 0, 0)
    g.pass()
    expect(g.tankOf('a').alive).toBe(false)
    expect(g.player('a').outBy).toBe(mate.id)
  })
})

describe('Spotting Round: the harmless shell', () => {
  it('flies the aim it is given and comes down where the real shell would, and that is all', () => {
    const w = flatWorld(['a', 0, 0], ['b', 90, 0])
    const evs = spotShot(w, 'a', aim('slug', 50))
    expect(evs.map(e => e.k)).toEqual(['path', 'spot'])
    const path = of(evs, 'path')[0], spot = of(evs, 'spot')[0]
    expect(path.kind).toBe('spotting')
    const real = predictLanding(w, w.tanks[0], aim('slug', 50))!
    expect(spot.pos.x).toBeCloseTo(real.x, 1)
    expect(spot.pos.z).toBeCloseTo(real.z, 1)
    expect(path.pts.slice(-3)).toEqual([spot.pos.x, spot.pos.y, spot.pos.z])
    expect(spot.t).toBeCloseTo((path.pts.length / 3 - 1) * path.dt, 0)
  })
  it('changes nothing in the world: not the ground, not a tank, not the gun', () => {
    const w = flatWorld(['a', 0, 0], ['b', 40, 0])
    w.tanks[0].heading = 1
    const before = JSON.stringify([w.tanks, Array.from(w.terrain.h.slice(0, 2000))])
    // straight onto b
    const evs = spotShot(w, 'a', aimAt(w, w.tanks[0], 40, 0, 'slug'))
    expect(of(evs, 'spot')[0].pos.x).toBeGreaterThan(36)
    expect(evs.some(e => e.k === 'hit' || e.k === 'blast' || e.k === 'terrain' || e.k === 'death' || e.k === 'fall')).toBe(false)
    expect(JSON.stringify([w.tanks, Array.from(w.terrain.h.slice(0, 2000))])).toBe(before)
  })
  it('flies as the chosen shell flies: a Lance goes further and flatter, a Dropshot falls short', () => {
    const w = flatWorld(['a', 0, 0])
    const land = (weapon: WeaponId, power: number) => of(spotShot(w, 'a', aim(weapon, power, 30)), 'spot')[0].pos.x
    expect(land('lance', 15)).toBeGreaterThan(land('slug', 15) * 1.5)
    expect(land('dropshot', 50)).toBeLessThan(land('slug', 50) * 0.7)
    for (const weapon of ['slug', 'lance', 'dropshot'] as const) expect(land(weapon, 15)).toBeCloseTo(predictLanding(w, w.tanks[0], aim(weapon, 15, 30))!.x, 1)
  })
  it('stops at a building, and is a miss when it leaves the map', () => {
    const w = flatWorld(['a', 0, 0])
    w.structs = [{ id: 1, kind: 'wall', x: 20, z: 0, y: 9, w: 3, d: 16, h: 30, hp: 45, max: 45 }]
    expect(of(spotShot(w, 'a', aim('slug', 50, 20)), 'spot')[0].pos.x).toBeLessThan(20)
    expect(w.structs[0].hp).toBe(45)
    const edge = flatWorld(['a', 120, 0])
    expect(spotShot(edge, 'a', aim('slug', 100)).map(e => e.k)).toEqual(['path', 'miss'])
  })
  it('is nothing from a tank that is out or is not there', () => {
    const w = flatWorld(['a', 0, 0])
    expect(spotShot(w, 'zz', aim('slug'))).toEqual([{ k: 'miss', t: 0 }])
    w.tanks[0].alive = false
    expect(spotShot(w, 'a', aim('slug'))).toEqual([{ k: 'miss', t: 0 }])
  })
})

describe('Spotting Round: in a match', () => {
  const spotAim = (g: ReturnType<typeof table>, x: number, z: number, weapon: WeaponId = 'slug') => g.ok(g.turn(), { a: 'aim', aim: aimAt(g.w, g.tankOf(g.turn()), x, z, weapon) })
  const spot = (g: ReturnType<typeof table>) => {
    const fx = g.ok(g.turn(), { a: 'use', item: 'spotting' })
    const shot = fx.find(e => e.e === 'shot')
    if (!shot || shot.e !== 'shot') throw new Error('no shot')
    return shot
  }
  it('fires the gun as it stands and gives the turn back, with the clock where it was', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting', 2)
    spotAim(g, 50, 20)
    const left = g.m.turnEndsAt - g.clock()
    const shot = spot(g)
    const used = g.clock()
    expect(shot).toMatchObject({ shooter: 'a', spot: true })
    expect(shot.final).toBeUndefined()
    expect(shot.pickups).toBeUndefined()
    expect(shot.events.map(e => e.k)).toEqual(['path', 'spot'])
    const at = of(shot.events, 'spot')[0].pos
    expect(Math.hypot(at.x - 50, at.z - 20)).toBeLessThan(1.5)
    expect(g.player('a').items.spotting).toBe(1)
    // in the air: nobody's turn, and the alarm is set for when it is down
    expect(g.m.phase).toBe('resolving')
    expect(g.m.turnEndsAt).toBe(used + Math.round(shot.duration * 1000))
    expect(shot.duration).toBeCloseTo(of(shot.events, 'spot')[0].t + 1, 1)
    const back = g.pass()
    expect(back).toEqual([{ e: 'state' }])
    expect(g.m.phase).toBe('playing')
    expect(g.turn()).toBe('a')
    // what was left of the turn when it was fired is what is left now: the flight cost nothing
    expect(g.m.turnEndsAt - g.clock()).toBe(left - 1000)
    expect(g.m.spotting).toBeUndefined()
  })
  it('comes back by the room\'s clock too, as a shot does', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting')
    spot(g)
    g.ok(SYSTEM, { a: 'timeout' })
    expect([g.m.phase, g.turn()]).toEqual(['playing', 'a'])
    // and the real shot can follow
    g.fire('slug', 50, 0)
    g.pass()
    expect(g.turn()).toBe('b')
  })
  it('lets nothing be done while it is in the air: no shot, no drive, no gear, no second round', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting', 2)
    g.give('a', 'cell')
    g.tankOf('a').fuel = 10
    spot(g)
    const mine = aimAt(g.w, g.tankOf('a'), 80, 0, 'slug')
    expect(g.act('a', { a: 'fire', aim: mine })).toEqual(no('not your turn'))
    expect(g.act('a', { a: 'aim', aim: mine })).toEqual(no('not your turn'))
    expect(g.act('a', { a: 'drive', dx: 2, dz: 0 })).toEqual(no('not your turn'))
    expect(g.act('a', { a: 'use', item: 'cell' })).toEqual(no('not your turn'))
    expect(g.act('a', { a: 'use', item: 'spotting' })).toEqual(no('not your turn'))
    expect(g.act('b', { a: 'fire', aim: mine })).toEqual(no('not your turn', 'b'))
    expect(g.tankOf('b').hp).toBe(100)
  })
  it('is one a turn: a second is refused and kept, and the next turn may fire one again', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting', 3)
    spot(g)
    g.pass()
    expect(g.act('a', { a: 'use', item: 'spotting' })).toEqual(no('one spotting round a turn'))
    expect(g.player('a').items.spotting).toBe(2)
    expect(g.m.phase).toBe('playing')
    g.idle()
    g.idle()
    expect(g.turn()).toBe('a')
    spot(g)
    g.pass()
    expect(g.player('a').items.spotting).toBe(1)
  })
  it('does nothing where it lands: no harm, no crater, no crate opened, no mine tripped, no prize shaken, no fuse set off', () => {
    const g = table([[0, 0], [50, 0]], { mode: 'flag' })
    g.give('a', 'spotting')
    g.m.crates = [{ id: 9, x: 50, z: 3 }]
    g.m.mines = [{ id: 1, x: 50, z: -3, by: 'b' }, { id: 2, x: 2, z: 0, by: 'b' }]
    g.m.charges = [{ id: 1, x: 50, z: 0, r: 14, by: 'b' }]
    g.m.prize = { x: 50, z: 0, holder: 'b' }
    g.tankOf('b').hp = 1
    const ground = Array.from(g.w.terrain.h).join()
    const score = g.player('a').score, money = g.player('a').money
    spotAim(g, 50, 0)
    const shot = spot(g)
    expect(of(shot.events, 'spot')[0].pos.x).toBeGreaterThan(46)
    g.pass()
    expect(g.tankOf('b')).toMatchObject({ alive: true, hp: 1, pos: { x: 50, y: 10, z: 0 } })
    expect(Array.from(g.w.terrain.h).join()).toBe(ground)
    expect(g.m.crates.length).toBe(1)
    expect(g.m.mines.length).toBe(2)
    expect(g.m.charges!.length).toBe(1)
    expect(g.m.prize).toMatchObject({ holder: 'b' })
    expect([g.player('a').score, g.player('a').money]).toEqual([score, money])
    expect(g.m.phase).toBe('playing')
  })
  it('counts for nothing: no shot in any record, no ranging, no dice rolled, and none of the range\'s ten shots', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting')
    const a = g.player('a'), dice = [g.m.rngState, g.m.crateRng]
    const stats = JSON.stringify(a.stats)
    spotAim(g, 80, 0)
    spot(g)
    g.pass()
    expect(JSON.stringify(a.stats)).toBe(stats)
    expect(a.shooting).toBeUndefined()
    expect(a.ranging).toBeUndefined()
    expect(g.tankOf('a').shots ?? 0).toBe(0)
    expect(g.m.rangeShots ?? 0).toBe(0)
    expect([g.m.rngState, g.m.crateRng]).toEqual(dice)
    expect(a.idle ?? 0).toBe(0)
    // the real shot that follows is the first of the round, and is counted as one
    g.fire('slug', 80, 0)
    expect(a.stats!.shots).toBe(1)
    expect(g.tankOf('a').shots).toBe(1)
  })
  it('leaves the turn to run out as it would have: a player who then does nothing is passed over on time', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting')
    spot(g)
    g.pass()
    g.ok(SYSTEM, { a: 'timeout' })
    expect(g.turn()).toBe('b')
    expect(g.player('a').idle).toBe(1)
  })
  it('gives a player who dropped out while it flew no more clock than a dropped player gets', () => {
    const g = table([[0, 0], [80, 0]])
    g.give('a', 'spotting')
    spot(g)
    g.ok(SYSTEM, { a: 'connected', id: 'a', on: false })
    g.pass()
    expect(g.m.phase).toBe('playing')
    expect(g.m.turnEndsAt - g.clock()).toBeLessThanOrEqual(DROP_GRACE_MS)
  })
  it('plays out the same when the match is run again from what was done', () => {
    const run = () => {
      const g = table([[0, 0], [80, 0]])
      g.give('a', 'spotting', 2)
      g.give('a', 'cell')
      g.give('a', 'discharger')
      g.give('a', 'flare')
      spotAim(g, 60, 10, 'slug')
      spot(g)
      g.pass()
      g.ok('a', { a: 'use', item: 'cell' })
      g.ok('a', { a: 'use', item: 'discharger' })
      g.ok('a', { a: 'use', item: 'flare', x: 20, z: 20 })
      g.fire('slug', 80, 0)
      g.pass()
      return [matchFingerprint(g.m), JSON.stringify([g.m.fields, g.m.crates, g.w.tanks])]
    }
    expect(run()).toEqual(run())
  })
})

describe('Heat lining', () => {
  it('takes 5 off what fire does for each level, and never makes fire mend', () => {
    const t = flatWorld(['a', 0, 0]).tanks[0]
    expect([0, 1, 2, 3, 4, 9].map(lining => fireDamage({ ...t, lining }))).toEqual([FIRE_DAMAGE, 13, 8, 3, 0, 0])
    expect(fireDamage(t)).toBe(18)
  })
  it('is on the tank of whoever bought it, from the next round on', () => {
    const g = table([[0, 0], [60, 0]])
    expect(g.tankOf('a').lining).toBeUndefined()
    g.tankOf('b').hp = 1
    g.fire('slug', 60, 0)
    g.pass()
    g.nextRound(() => { g.player('a').money = 2000; g.ok('a', { a: 'buy', item: 'lining' }); g.ok('a', { a: 'buy', item: 'lining' }) })
    expect(g.tankOf('a').lining).toBe(2)
    expect(g.tankOf('b').lining).toBeUndefined()
  })
  it('spares its tank where an Ember Pot lands and where a Napalm Strip runs', () => {
    for (const weapon of ['ember', 'napalm'] as const) {
      const burn = (lining: number) => {
        const w = flatWorld(['a', 0, 0], ['b', 40, 0])
        if (lining) w.tanks[1].lining = lining
        const evs = resolveShot(w, 'a', aimAt(w, w.tanks[0], 40, 0, weapon), makeRng(1))
        expect(of(evs, 'fire').length, weapon).toBe(1)
        return 100 - w.tanks[1].hp
      }
      const bare = burn(0)
      expect(bare, weapon).toBeGreaterThanOrEqual(FIRE_DAMAGE)
      expect(bare - burn(1), weapon).toBe(5)
      expect(bare - burn(3), weapon).toBe(15)
      // more lining than there is fire: the blast still hurts, the fire does not
      expect(bare - burn(9), weapon).toBe(FIRE_DAMAGE)
    }
  })
  it('spares its tank the fire it stands in as its turn begins', () => {
    const lost = (lining: number) => {
      const g = table([[0, 0], [60, 0]])
      if (lining) g.tankOf('b').lining = lining
      g.m.fires = [{ cells: [cellOf(g.w.terrain, 60, 0)], turnsLeft: 9, by: 'a' }]
      const money = g.player('a').money
      const fx = g.idle()
      return { lost: 100 - g.tankOf('b').hp, burns: fx.filter(e => e.e === 'burn').flatMap(e => (e.e === 'burn' ? e.events : [])), paid: g.player('a').money - money }
    }
    expect(lost(0).lost).toBe(18)
    expect(lost(1).lost).toBe(13)
    expect(lost(3).lost).toBe(3)
    const none = lost(4)
    expect(none.lost).toBe(0)
    expect(none.burns).toEqual([])
    // and nobody is paid for damage that was not done
    expect(lost(3).paid).toBeLessThan(lost(0).paid)
  })
})

describe('Mine detector', () => {
  const laid = (g: ReturnType<typeof table>) => { g.m.mines = [{ id: 1, x: 25, z: 0, by: 'b' }, { id: 2, x: 0, z: 45, by: 'b' }, { id: 3, x: 0, z: 70, by: 'b' }, { id: 4, x: 5, z: 5, by: 'a' }, { id: 5, x: -20, z: 0, by: 'b', armed: false }] }
  const seen = (g: ReturnType<typeof table>, who = 'a') => minesFor(g.m, who).map(k => k.id)
  it('shows nothing of the other side\'s mines to a tank without one', () => {
    const g = table([[0, 0], [80, 0]])
    laid(g)
    expect(seen(g)).toEqual([4])
    expect(seen(g, 'b')).toEqual([1, 2, 3, 5])
    expect(minesFor(g.m)).toEqual([])
    expect(minesFor(g.m, 'stranger')).toEqual([])
  })
  it('shows the other side\'s mines within 30 units of the tank for each level, armed or not, and marks them', () => {
    const g = table([[0, 0], [80, 0]])
    laid(g)
    g.player('a').upgrades = { detector: 1 }
    expect(seen(g)).toEqual([1, 4, 5])
    expect(minesFor(g.m, 'a')).toEqual([
      { id: 1, x: 25, z: 0, by: 'b', foe: true }, { id: 4, x: 5, z: 5, by: 'a' }, { id: 5, x: -20, z: 0, by: 'b', armed: false, foe: true },
    ])
    g.player('a').upgrades = { detector: 2 }
    expect(seen(g)).toEqual([1, 2, 4, 5])
    // the match's own list is not marked
    expect(g.m.mines.some(k => k.foe)).toBe(false)
    // it is each viewer's own: b learns nothing from a's detector
    expect(seen(g, 'b')).toEqual([1, 2, 3, 5])
    expect(publicView(g.m, 0, false, 'a').mines.map(k => k.id)).toEqual([1, 2, 4, 5])
    expect(publicView(g.m, 0, false).mines).toEqual([])
  })
  it('goes where the tank goes, and finds nothing once the tank is out', () => {
    const g = table([[0, 0], [80, 0]])
    laid(g)
    g.player('a').upgrades = { detector: 1 }
    g.tankOf('a').pos = { x: 0, y: 10, z: 50 }
    expect(seen(g)).toEqual([2, 3, 4])
    g.tankOf('a').alive = false
    expect(seen(g)).toEqual([4])
  })
  it('measures to the edge of its reach and no further', () => {
    const g = table([[0, 0], [80, 0]])
    g.player('a').upgrades = { detector: 1 }
    g.m.mines = [{ id: 1, x: 30, z: 0, by: 'b' }, { id: 2, x: 30.1, z: 0, by: 'b' }]
    expect(seen(g)).toEqual([1])
  })
  it('does not show a team-mate\'s mines as the other side\'s', () => {
    const g = table([[0, 0], [10, 0], [0, 80], [80, 80]], { teams: true })
    const mate = g.m.players.find(p => p.id !== 'a' && p.team === g.player('a').team)!, foe = g.m.players.find(p => p.team !== g.player('a').team)!
    g.player('a').upgrades = { detector: 2 }
    g.m.mines = [{ id: 1, x: 5, z: 0, by: mate.id }, { id: 2, x: 5, z: 5, by: foe.id }]
    expect(minesFor(g.m, 'a')).toEqual([{ id: 1, x: 5, z: 0, by: mate.id }, { id: 2, x: 5, z: 5, by: foe.id, foe: true }])
  })
})

describe('bots and the third batch', () => {
  const duel = (o: Parameters<typeof table>[1] = {}) => {
    const g = table([[0, 0], [80, 0]], { bots: 1, ...o }), bot = g.m.players[1]
    g.m.order = [bot.id, 'a']
    return { g, bot, me: g.tankOf(bot.id), use: (seed = 1) => botGear(g.m, bot.id, makeRng(seed)) }
  }
  it('raise a Shield Cell with no shield and under 60 hull, and not otherwise', () => {
    const d = duel()
    d.bot.items.cell = 1
    expect(d.use()).toBeNull()
    d.me.hp = 59
    expect(d.use()).toEqual({ a: 'use', item: 'cell' })
    expect(d.g.act(d.bot.id, d.use()!).filter(e => e.e === 'reject')).toEqual([])
    expect(d.me.shield).toBe(40)
    d.bot.items.cell = 1
    expect(d.use()).toBeNull()
  })
  it('lay smoke on themselves under 50 hull when not in smoke already', () => {
    const d = duel()
    d.bot.items.discharger = 2
    d.me.hp = 55
    expect(d.use()).toBeNull()
    d.me.hp = 45
    expect(d.use()).toEqual({ a: 'use', item: 'discharger' })
    expect(d.g.act(d.bot.id, d.use()!).filter(e => e.e === 'reject')).toEqual([])
    expect(d.use()).toBeNull()
  })
  it('call a crate down when none is within 60, to a place the rules accept, and never past the cap or where crates are off', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const d = duel()
      d.bot.items.flare = 1
      const step = d.use(seed)!
      expect(step).toMatchObject({ a: 'use', item: 'flare' })
      expect(Math.hypot(step.x! - d.me.pos.x, step.z! - d.me.pos.z)).toBeLessThanOrEqual(FLARE_RANGE)
      expect(d.g.act(d.bot.id, step).filter(e => e.e === 'reject'), `seed ${seed}`).toEqual([])
      expect(d.g.m.crates.length).toBe(1)
    }
    const near = duel()
    near.bot.items.flare = 1
    near.g.m.crates = [{ id: 5, x: 80 - 50, z: 30 }]
    expect(near.use()).toBeNull()
    const full = duel()
    full.bot.items.flare = 1
    full.g.m.crates = [0, 1, 2].map(i => ({ id: 5 + i, x: -100 + i * 20, z: -100 }))
    expect(full.use()).toBeNull()
    const off = duel({ crates: 'none' })
    off.bot.items.flare = 1
    expect(off.use()).toBeNull()
  })
  it('never fire a Spotting Round, whatever they hold', () => {
    const d = duel()
    d.bot.items.spotting = 5
    d.me.hp = 20
    for (let seed = 1; seed <= 40; seed++) expect(d.use(seed)?.item).not.toBe('spotting')
  })
  it('insure themselves when they are last on the table, at skill 2 and above', () => {
    const shop = (skill: 1 | 2 | 3, behind: boolean) => {
      const d = duel({ skill })
      d.bot.money = 6000
      d.g.player('a').score = behind ? 500 : 0
      d.bot.score = behind ? 100 : 500
      return botShop(d.g.m, d.bot.id)
    }
    expect(shop(2, true)).toContain('insurance')
    expect(shop(3, true)).toContain('insurance')
    expect(shop(1, true)).not.toContain('insurance')
    expect(shop(3, false)).not.toContain('insurance')
    // level with everyone, as when the match begins, is not last
    const d = duel()
    d.bot.money = 6000
    expect(botShop(d.g.m, d.bot.id)).not.toContain('insurance')
  })
  it('buy the newer gear turn about, a flare only where crates fall, and never a Spotting Round or a mine detector', () => {
    const seen = new Set<string>(), without = new Set<string>()
    for (const [set, o] of [[seen, {}], [without, { crates: 'none' }]] as const) {
      const d = duel(o)
      for (let round = 0; round < 12; round++) { d.g.m.round = round; d.bot.money = 9000; d.bot.upgrades = {}; for (const id of botShop(d.g.m, d.bot.id)) set.add(id) }
    }
    for (const id of ['cell', 'discharger', 'flare', 'lining']) expect(seen.has(id), id).toBe(true)
    expect(without.has('flare')).toBe(false)
    for (const set of [seen, without]) for (const id of ['spotting', 'detector']) expect(set.has(id), id).toBe(false)
  })
  it('do not buy a discharger where smoke is banned', () => {
    const d = duel()
    d.g.m.config.rules = { ...d.g.m.config.rules!, banned: ['smoke'] } as typeof d.g.m.config.rules
    for (let round = 0; round < 12; round++) { d.g.m.round = round; d.bot.money = 9000; expect(botShop(d.g.m, d.bot.id)).not.toContain('discharger') }
  })
})

describe('the room and the third batch', () => {
  let sent: { to: string; msg: ServerMsg }[] = [], alarm: number | null = null, now = 1_000_000
  const transport = {
    send: (to: string, msg: ServerMsg) => { sent.push({ to, msg }) }, broadcast: (msg: ServerMsg) => { sent.push({ to: '*', msg }) },
    setAlarm: (at: number | null) => { alarm = at }, save: () => {},
  }
  /** two people in a match on flat ground; `me` is whoever moves first, at the middle, with `foe` far off */
  const room = () => {
    sent = []; alarm = null; now = 1_000_000
    const core = new RoomCore(transport, { match: createMatch('ABCDE', 42), emptySince: now })
    core.hello('a', 'Ann', now)
    core.hello('b', 'Bob', now)
    const say = (id: string, action: Action) => core.receive(id, JSON.stringify({ t: 'act', action } satisfies ClientMsg), (now += 500))
    say('a', { a: 'config', config: { rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } })
    say('a', { a: 'start' })
    const m = core.match, me = currentPlayerId(m)!, foe = me === 'a' ? 'b' : 'a'
    m.world!.terrain = flatTerrain(10)
    m.world!.tanks.find(t => t.id === me)!.pos = { x: 0, y: 10, z: 0 }
    m.world!.tanks.find(t => t.id === foe)!.pos = { x: 100, y: 10, z: 0 }
    sent = []
    return { core, m, me, foe, say, tank: m.world!.tanks.find(t => t.id === me)!, player: m.players.find(p => p.id === me)! }
  }
  const mines = (to: string) => sent.filter(s => s.msg.t === 'mines' && s.to === to).map(s => (s.msg as Extract<ServerMsg, { t: 'mines' }>).mines)
  it('tells a player with a mine detector what it finds as their tank drives, and tells nobody else', () => {
    const r = room()
    r.player.upgrades = { detector: 1 }
    r.tank.fuel = 20
    r.m.mines = [{ id: 1, x: 33, z: 0, by: r.foe }]
    r.say(r.me, { a: 'drive', dx: 2, dz: 0 })
    expect(mines(r.me)).toEqual([[]])
    r.say(r.me, { a: 'drive', dx: 2, dz: 0 })
    expect(mines(r.me).at(-1)).toEqual([{ id: 1, x: 33, z: 0, by: r.foe, foe: true }])
    // the one who laid it was told nothing new by the driving, and no one without a detector is sent anything for it
    expect(mines(r.foe)).toEqual([])
    r.player.upgrades = {}
    sent = []
    r.say(r.me, { a: 'drive', dx: 2, dz: 0 })
    expect(mines(r.me)).toEqual([])
  })
  it('plays a Spotting Round to everyone and hands the turn back by its own clock', () => {
    const r = room()
    r.player.items.spotting = 1
    const ends = r.m.turnEndsAt
    r.say(r.me, { a: 'use', item: 'spotting' })
    const fx = sent.find(s => s.msg.t === 'fx' && s.msg.effect.e === 'shot')!.msg as Extract<ServerMsg, { t: 'fx' }>
    expect(fx.effect).toMatchObject({ e: 'shot', shooter: r.me, spot: true })
    expect('replay' in fx).toBe(false)
    expect(r.m.phase).toBe('resolving')
    const used = now, down = alarm!
    expect(down).toBe(r.m.turnEndsAt)
    // a shot fired before it is down is refused
    r.say(r.me, { a: 'fire', aim: { heading: 0, elevation: 45, power: 50, weapon: 'slug' } })
    expect(sent.at(-1)).toEqual({ to: r.me, msg: { t: 'error', why: 'not your turn' } })
    r.core.alarm((now = down))
    expect(r.m.phase).toBe('playing')
    expect(currentPlayerId(r.m)).toBe(r.me)
    expect(r.m.turnEndsAt).toBe(down + (ends - used))
    expect(sent.at(-1)!.msg).toMatchObject({ t: 'state', view: { phase: 'playing', turn: r.me } })
    // and the whole of it is written down, and plays out again
    r.say(r.me, { a: 'fire', aim: { heading: 0, elevation: 45, power: 50, weapon: 'slug' } })
    expect(r.m.phase).toBe('resolving')
  })
})
