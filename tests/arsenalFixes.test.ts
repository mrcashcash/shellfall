import { describe, expect, it } from 'vitest'
import { botDrive, botGear } from '../src/shared/bot'
import { HALF, MINE_DAMAGE } from '../src/shared/constants'
import { CRATE_SHELLS, DROP_GRACE_MS, SYSTEM, apply, createMatch, currentPlayerId, publicView, type Action, type Effect } from '../src/shared/match'
import type { ClientMsg, ServerMsg } from '../src/shared/protocol'
import { matchFingerprint } from '../src/shared/replay'
import { placeProblem } from '../src/shared/placing'
import { makeRng } from '../src/shared/rng'
import { predictLanding, type World } from '../src/shared/sim'
import { flatTerrain, heightAt } from '../src/shared/terrain'
import type { Aim, Mine, Struct, Tank, WeaponId } from '../src/shared/types'
import { WEAPONS } from '../src/shared/weapons'
import { RoomCore } from '../src/server/core'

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
 * list says, moving in the order they are listed.
 */
function table(spots: [number, number][], o: { bots?: number; skill?: 1 | 2 | 3; crates?: 'none' | 'normal' } = {}) {
  const m = createMatch('ABCDE', 7), people = spots.length - (o.bots ?? 0)
  const ids = 'abcdefgh'.slice(0, people).split('')
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, 0)
  for (let i = 0; i < (o.bots ?? 0); i++) apply(m, 'a', { a: 'addBot', skill: o.skill ?? 3 }, 0)
  apply(m, 'a', { a: 'config', config: { rounds: 3, rules: { crates: o.crates ?? 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } }, 0)
  expect(apply(m, 'a', { a: 'start' }, 0).some(e => e.e === 'reject')).toBe(false)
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
    p.items.repair = 0
    for (const k of Object.keys(p.ammo) as WeaponId[]) if (k !== 'slug') p.ammo[k] = 0
  })
  const clock = { now: 1000 }
  const tankOf = (id: string) => w.tanks.find(t => t.id === id)!
  const player = (id: string) => m.players.find(p => p.id === id)!
  const act = (by: string, action: Action): Effect[] => apply(m, by, action, (clock.now += 1000))
  /** fires a shell from whoever is to move onto a place, and returns the shot's effect; the turn has not passed yet */
  const fire = (weapon: WeaponId, x: number, z: number) => {
    const id = m.order[m.turn]
    player(id).ammo[weapon] = Math.max(1, player(id).ammo[weapon])
    const fx = act(id, { a: 'fire', aim: aimAt(w, tankOf(id), x, z, weapon) })
    const shot = fx.find(e => e.e === 'shot')
    if (!shot || shot.e !== 'shot') throw new Error(`refused: ${JSON.stringify(fx)}`)
    return shot
  }
  const pass = () => act(SYSTEM, { a: 'resolved' })
  return { m, w, clock, tankOf, player, act, fire, pass }
}
const no = (why: string, to = 'a'): Effect[] => [{ e: 'reject', to, why }]

describe('a Spotting Round fired by someone whose connection then goes', () => {
  it('leaves them the short clock while they are away, and the rest of their turn if they are back in time', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.turnEndsAt = g.clock.now + 31_000
    g.player('a').items.spotting = 1
    expect(g.act('a', { a: 'use', item: 'spotting' }).some(e => e.e === 'reject')).toBe(false)
    const left = g.m.spotting!.left
    expect(left).toBe(30_000)
    g.act(SYSTEM, { a: 'connected', id: 'a', on: false })
    g.pass()
    const down = g.clock.now
    expect(g.m.phase).toBe('playing')
    expect(currentPlayerId(g.m)).toBe('a')
    expect(g.m.turnEndsAt).toBe(down + DROP_GRACE_MS)
    g.act(SYSTEM, { a: 'connected', id: 'a', on: true })
    expect(g.m.turnEndsAt).toBe(down + left)
    expect(g.m.turnWas).toBeUndefined()
  })
  it('gives back no more than the turn had left', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.turnEndsAt = g.clock.now + 6000
    g.player('a').items.spotting = 1
    g.act('a', { a: 'use', item: 'spotting' })
    g.act(SYSTEM, { a: 'connected', id: 'a', on: false })
    g.pass()
    const down = g.clock.now
    expect(g.m.turnEndsAt).toBe(down + 5000)
    g.act(SYSTEM, { a: 'connected', id: 'a', on: true })
    expect(g.m.turnEndsAt).toBe(down + 5000)
  })
  it('tells every screen that the round is used, and how much clock is held while it flies', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.turnEndsAt = g.clock.now + 21_000
    g.player('a').items.spotting = 2
    expect(publicView(g.m, g.clock.now, false, 'a').spotted).toBeUndefined()
    g.act('a', { a: 'use', item: 'spotting' })
    const flying = publicView(g.m, g.clock.now, false, 'b')
    expect(flying).toMatchObject({ phase: 'resolving', spotted: true, held: 20_000 })
    g.pass()
    const back = publicView(g.m, g.clock.now, false, 'a')
    expect(back.spotted).toBe(true)
    expect(back.held).toBeUndefined()
    expect(back.turnEndsAt).toBe(g.clock.now + 20_000)
    // the next turn starts clean
    g.fire('slug', 0, 70)
    g.pass()
    expect(publicView(g.m, g.clock.now, false, 'b').spotted).toBeUndefined()
  })
})

describe('crates where shells are banned', () => {
  /** opens a crate beside the far tank many times over, with the dice set differently each time, and says what was in them */
  const opened = (banned: WeaponId[]) => {
    const texts = new Set<string>(), kit = new Set<WeaponId>()
    for (let seed = 1; seed <= 150; seed++) {
      const g = table([[0, 0], [80, 60]], { crates: 'normal' })
      g.m.config.rules = { ...g.m.config.rules!, banned }
      g.m.crates = [{ id: 1, x: 50, z: 0 }]
      g.m.crateRng = seed * 7919
      const shot = g.fire('slug', 50, 0)
      expect(shot.pickups).toHaveLength(1)
      texts.add(shot.pickups![0].text)
      for (const id of CRATE_SHELLS) if (g.player('a').ammo[id] > 0) kit.add(id)
    }
    return { texts, kit }
  }
  it('hold only the shells that are allowed', () => {
    const free = opened([])
    expect(free.kit.size).toBeGreaterThan(8)
    const some = opened(CRATE_SHELLS.filter(id => id !== 'mire' && id !== 'lance'))
    expect([...some.kit].sort()).toEqual(['lance', 'mire'])
  })
  it('hold money instead when every shell a crate could hold is banned', () => {
    const none = opened([...CRATE_SHELLS])
    expect(none.kit.size).toBe(0)
    expect([...none.texts].some(t => t.endsWith('shells'))).toBe(false)
    expect(none.texts.has('$400')).toBe(true)
  })
})

describe('a Slow Fuse that goes off', () => {
  it('is counted in its owner\'s shooting for the end of the match: a hit, its damage, and their best if it is', () => {
    const g = table([[0, 0], [60, 0]])
    g.tankOf('b').max = 100
    g.fire('slowfuse', 60, 0)
    g.pass()
    const st = g.player('a').stats!
    expect(st).toMatchObject({ shots: 1, hits: 0, dmg: 0, best: 0 })
    g.fire('slug', 60, 80)
    const burns = g.pass().flatMap(e => (e.e === 'burn' ? e.events : []))
    const dealt = burns.reduce((sum, e) => sum + (e.k === 'hit' && e.tank === 'b' ? e.dmg : 0), 0)
    expect(dealt).toBeGreaterThan(30)
    expect(st).toMatchObject({ shots: 1, hits: 1, dmg: dealt, best: dealt })
  })
  it('adds nothing for what it does to its owner', () => {
    const g = table([[0, 0], [60, 0]])
    g.m.charges = [{ id: 1, x: 2, z: 0, r: 14, by: 'a' }]
    g.m.turn = 1
    g.fire('slug', 60, 80)
    g.pass()
    expect(g.tankOf('a').hp).toBeLessThan(100)
    expect(g.player('a').stats).toMatchObject({ hits: 0, dmg: 0, best: 0 })
  })
})

describe('putting a tank or a dummy down by hand', () => {
  const tower: Struct = { id: 1, kind: 'tower', x: 20, z: 0, y: 9, w: 6, d: 6, h: 15, hp: 60, max: 60 }
  it('is refused inside a building or hard against one, for a teleport, a decoy and a flare alike', () => {
    const g = table([[0, 0], [80, 0]], { crates: 'normal' })
    g.w.structs = [tower]
    Object.assign(g.player('a').items, { teleport: 2, decoy: 2, flare: 2 })
    expect(g.act('a', { a: 'use', item: 'teleport', x: 20, z: 0 })).toEqual(no('cannot land there'))
    expect(g.act('a', { a: 'use', item: 'teleport', x: 23.5, z: 1 })).toEqual(no('cannot land there'))
    expect(g.act('a', { a: 'use', item: 'decoy', x: 21, z: -2 })).toEqual(no('too far away, or not open ground'))
    expect(g.act('a', { a: 'use', item: 'flare', x: 19, z: 2 })).toEqual(no('too far away, or not open ground'))
    expect(g.player('a').items).toMatchObject({ teleport: 2, decoy: 2, flare: 2 })
    // beside it is as good as anywhere
    expect(g.act('a', { a: 'use', item: 'decoy', x: 26, z: 0 }).some(e => e.e === 'reject')).toBe(false)
    expect(g.act('a', { a: 'use', item: 'teleport', x: 20, z: 6 }).some(e => e.e === 'reject')).toBe(false)
    expect(g.tankOf('a').pos).toMatchObject({ x: 20, z: 6 })
  })
  it('is never asked for by a bot where the rules would refuse it, on a field crowded with buildings', () => {
    let used = 0
    for (let seed = 1; seed <= 200; seed++) {
      const g = table([[0, 0], [30, 0]], { bots: 1, crates: 'normal' })
      const bot = g.m.players.find(p => p.bot)!
      g.m.order = [bot.id, 'a']
      g.m.turn = 0
      // walls every 16 units over the whole map, with room between them
      const structs: Struct[] = []
      for (let x = -HALF + 20; x < HALF - 20; x += 16) for (let z = -HALF + 20; z < HALF - 20; z += 16) {
        if (Math.hypot(x - 30, z) < 8 || Math.hypot(x, z) < 8) continue
        structs.push({ id: structs.length + 1, kind: 'wall', x, z, y: 9, w: 10, d: 10, h: 7, hp: 45, max: 45 })
      }
      g.w.structs = structs
      const kind = (['teleport', 'decoy', 'flare'] as const)[seed % 3]
      bot.items[kind] = 1
      g.tankOf(bot.id).hp = 30
      const gear = botGear(g.m, bot.id, makeRng(seed))
      if (!gear) continue
      used++
      expect(g.act(bot.id, gear)).not.toEqual(expect.arrayContaining([expect.objectContaining({ e: 'reject' })]))
    }
    // it still finds places, for all the buildings
    expect(used).toBeGreaterThan(60)
  })
})

describe('what a screen says of a spot before it asks for it', () => {
  it('is what the rules then say: every spot it passes is taken, and every one it stops is refused', () => {
    const g = table([[0, 0], [30, 10]], { crates: 'normal' })
    g.w.structs = [{ id: 1, kind: 'wall', x: -20, z: 10, y: 9, w: 16, d: 3, h: 7, hp: 45, max: 45 }]
    // a pond to the south
    const t = g.w.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (Math.hypot(-HALF + x * t.cell - 10, -HALF + z * t.cell + 30) < 12) t.h[z * t.n + x] = 0
    g.m.crates = [{ id: 1, x: 12, z: 20 }]
    Object.assign(g.player('a').items, { teleport: 1, decoy: 1, flare: 1 })
    const seen = new Set<string>()
    for (const item of ['teleport', 'decoy', 'flare'] as const) for (let x = -HALF + 1; x < HALF; x += 3.5) for (let z = -HALF + 1; z < HALF; z += 3.5) {
      const said = placeProblem(item, 'a', x, z, { terrain: g.w.terrain, water: g.w.water, structs: g.w.structs, tanks: g.w.tanks, crates: g.m.crates })
      const taken = !apply(structuredClone(g.m), 'a', { a: 'use', item, x, z }, 5000).some(e => e.e === 'reject')
      expect(`${item} ${x},${z}: ${said === null}`).toBe(`${item} ${x},${z}: ${taken}`)
      seen.add(`${item}:${said}`)
    }
    // and every reason came up for something
    expect([...seen].sort()).toEqual(['decoy:building', 'decoy:edge', 'decoy:far', 'decoy:null', 'decoy:tank', 'decoy:wet', 'flare:building', 'flare:crate', 'flare:edge', 'flare:far', 'flare:null', 'flare:tank', 'flare:wet', 'teleport:building', 'teleport:edge', 'teleport:null', 'teleport:tank', 'teleport:wet'])
  })
})

describe('a bot with wet feet beside a Slow Fuse', () => {
  it('does not climb into the ring only to drive out of it again', () => {
    const g = table([[60, 0], [-50, 0]], { bots: 1 })
    const bot = g.m.players.find(p => p.bot)!, me = g.tankOf(bot.id)
    g.m.order = [bot.id, 'a']
    g.m.turn = 0
    // ground that climbs to the east from where the bot stands, with the sea at its feet
    const t = g.w.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) t.h[z * t.n + x] = 10 + Math.max(0, -HALF + x * t.cell + 50) * 0.15
    me.pos.y = heightAt(t, me.pos.x, me.pos.z)
    g.w.water = 8.5
    me.fuel = 60
    // with no fuse it climbs
    expect(botDrive(g.m, bot.id)).toMatchObject({ a: 'drive' })
    g.m.charges = [{ id: 1, x: -34, z: 0, r: 14, by: 'a' }]
    const inRing = () => Math.hypot(me.pos.x + 34, me.pos.z) < 15
    expect(inRing()).toBe(false)
    let steps = 0
    for (; steps < 12; steps++) {
      const step = botDrive(g.m, bot.id)
      if (!step) break
      expect(g.act(bot.id, step).some(e => e.e === 'reject')).toBe(false)
      expect(inRing()).toBe(false)
    }
    // every step it took was a climb: none was spent going in and out
    expect(me.fuel).toBeGreaterThanOrEqual(60 - steps * 2 - 0.01)
    expect(me.pos.y).toBeGreaterThanOrEqual(10)
  })
})

describe('the mark of how a match stands', () => {
  it('changes with what a player holds: shells, gear and upgrades', () => {
    const g = table([[0, 0], [80, 0]])
    const was = matchFingerprint(g.m)
    g.player('a').ammo.heavy++
    const shells = matchFingerprint(g.m)
    expect(shells).not.toBe(was)
    g.player('b').items.mine = 2
    const gear = matchFingerprint(g.m)
    expect(gear).not.toBe(shells)
    g.player('b').upgrades = { armour: 1 }
    expect(matchFingerprint(g.m)).not.toBe(gear)
    // and not with the order the kit was filled in
    const one = table([[0, 0], [80, 0]]), two = table([[0, 0], [80, 0]])
    one.player('a').upgrades = { armour: 1, barrel: 2 }
    two.player('a').upgrades = { barrel: 2, armour: 1 }
    expect(matchFingerprint(one.m)).toBe(matchFingerprint(two.m))
  })
})

describe('the room, when a mine goes off under a tank that drives or jumps onto it', () => {
  let sent: { to: string; msg: ServerMsg }[] = [], now = 1_000_000
  const transport = {
    send: (to: string, msg: ServerMsg) => { sent.push({ to, msg }) }, broadcast: (msg: ServerMsg) => { sent.push({ to: '*', msg }) },
    setAlarm: () => {}, save: () => {},
  }
  const room = () => {
    sent = []; now = 1_000_000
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
    const player = m.players.find(p => p.id === me)!
    /** puts mines in the ground and has the room tell of them, as it does when one is laid */
    const lay = (list: Mine[]) => { m.mines = list; player.items.calm = 1; say(me, { a: 'use', item: 'calm' }); sent = [] }
    return { core, m, me, foe, say, lay, tank: m.world!.tanks.find(t => t.id === me)!, player }
  }
  const mines = (to: string) => sent.filter(s => s.msg.t === 'mines' && s.to === to).map(s => (s.msg as Extract<ServerMsg, { t: 'mines' }>).mines)
  it('tells the one who laid it that it is gone, there and then', () => {
    const r = room()
    r.tank.fuel = 20
    r.lay([{ id: 1, x: 5, z: 0, by: r.foe }, { id: 2, x: 60, z: 0, by: r.foe }])
    // a step that trips nothing says nothing about mines
    r.say(r.me, { a: 'drive', dx: 1, dz: 0 })
    expect(mines(r.foe)).toEqual([])
    r.say(r.me, { a: 'drive', dx: 2, dz: 0 })
    expect(r.tank.hp).toBeLessThan(100)
    expect(r.tank.hp).toBeGreaterThanOrEqual(100 - MINE_DAMAGE)
    expect(currentPlayerId(r.m)).toBe(r.me)
    expect(sent.some(s => s.msg.t === 'state')).toBe(false)
    expect(mines(r.foe)).toEqual([[{ id: 2, x: 60, z: 0, by: r.foe }]])
    // the driver is shown none of the other side's, before or after
    expect(mines(r.me)).toEqual([[]])
  })
  it('does the same for a teleport onto one', () => {
    const r = room()
    r.player.items.teleport = 1
    r.lay([{ id: 1, x: 40, z: 0, by: r.foe }])
    r.say(r.me, { a: 'use', item: 'teleport', x: 41, z: 0 })
    expect(r.tank.hp).toBeLessThan(100)
    expect(mines(r.foe).at(-1)).toEqual([])
  })
})

describe('the Minelayer and what everyone is sent', () => {
  it('says nothing of the way the shell flew, in the shot or in what the other side is shown', () => {
    const g = table([[0, 0], [80, 60]])
    const shot = g.fire('minelayer', 50, 20)
    expect(g.m.mines).toHaveLength(3)
    const drop = shot.events.find(e => e.k === 'drop')!
    expect(Object.keys(drop).sort()).toEqual(['k', 'kind', 'pos', 'r', 't'])
    expect(publicView(g.m, 0, false, 'b').mines).toEqual([])
    expect(publicView(g.m, 0, false, 'a').mines).toHaveLength(3)
    expect(WEAPONS.minelayer.blast).toBe(8)
  })
})
