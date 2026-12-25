import { describe, expect, it } from 'vitest'
import { BOG_ROUNDS, DECOY_HP, HALF, MINE_BLAST, MINE_DAMAGE } from '../src/shared/constants'
import { botAim, botDrive, botShop } from '../src/shared/bot'
import { SYSTEM, apply, createMatch, minesFor, publicView, type Action, type Effect, type Match } from '../src/shared/match'
import { matchFingerprint } from '../src/shared/replay'
import { makeRng } from '../src/shared/rng'
import { UNAIMED } from '../src/shared/shooting'
import { SHOVE_SECS, blastAt, bogged, cellOf, doused, driveTank, predictLanding, resolveShot, sowSpots, type World } from '../src/shared/sim'
import { flatTerrain } from '../src/shared/terrain'
import type { Aim, SimEvent, Struct, Tank, WeaponId } from '../src/shared/types'
import { PATCH_POINTS, SHUNT_SLIDE, SOWN_MINES, SOWN_RING, WEAPONS } from '../src/shared/weapons'
import { aim, flatWorld, tank } from './helpers'

type Ev<K extends SimEvent['k']> = Extract<SimEvent, { k: K }>
const of = <K extends SimEvent['k']>(evs: SimEvent[], k: K) => evs.filter(e => e.k === k) as Ev<K>[]
/** how far along x a plain 45-degree shot at half power comes down on flat ground, from a tank at the origin */
const REACH = (() => of(resolveShot(flatWorld(['a', 0, 0]), 'a', aim('slug', 50), makeRng(1)), 'blast')[0].pos.x)()
const SIX: WeaponId[] = ['shunt', 'slowfuse', 'sapper', 'minelayer', 'mire', 'patch']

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
function table(spots: [number, number][], o: { bots?: number; teams?: boolean; mode?: 'classic' | 'hill' | 'flag'; skill?: 1 | 2 | 3 } = {}) {
  const m = createMatch('ABCDE', 7), people = spots.length - (o.bots ?? 0)
  const ids = 'abcdefgh'.slice(0, people).split('')
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, 0)
  for (let i = 0; i < (o.bots ?? 0); i++) apply(m, 'a', { a: 'addBot', skill: o.skill ?? 3 }, 0)
  apply(m, 'a', { a: 'config', config: { rounds: 3, teams: !!o.teams, mode: o.mode ?? 'classic', rules: { crates: 'none', sudden: 'off', buildings: 'off', weather: 'clear', wind: 'none' } as never } }, 0)
  expect(apply(m, 'a', { a: 'start' }, 0).some(e => e.e === 'reject')).toBe(false)
  const w = m.world!
  w.terrain = flatTerrain(10)
  m.order = m.players.map(p => p.id)
  m.turn = 0
  m.nextWind = { x: 0, y: 0, z: 0 }
  w.wind = { x: 0, y: 0, z: 0 }
  m.players.forEach((p, i) => {
    const t = w.tanks.find(k => k.id === p.id)!
    t.pos = { x: spots[i][0], y: 10, z: spots[i][1] }
    Object.assign(t, { hp: 100, max: 100, shield: 0, chutes: 0, fuel: 0 })
    p.items.repair = 0
    for (const k of Object.keys(p.ammo) as WeaponId[]) if (k !== 'slug') p.ammo[k] = 0
  })
  if (m.hill) m.hill = { x: 0, z: 0, r: m.hill.r }
  let now = 1000
  const tankOf = (id: string) => w.tanks.find(t => t.id === id)!
  const player = (id: string) => m.players.find(p => p.id === id)!
  const act = (by: string, action: Action): Effect[] => apply(m, by, action, (now += 1000))
  /** fires a shell from whoever is to move onto a place, and returns the shot; the turn has not passed yet */
  const fire = (weapon: WeaponId, x: number, z: number) => {
    const id = m.order[m.turn]
    player(id).ammo[weapon] = Math.max(1, player(id).ammo[weapon])
    const fx = act(id, { a: 'fire', aim: aimAt(w, tankOf(id), x, z, weapon) })
    const shot = fx.find(e => e.e === 'shot')
    if (!shot || shot.e !== 'shot') throw new Error(`refused: ${JSON.stringify(fx)}`)
    return shot.events
  }
  /** the shot has been watched: mines are tripped and the turn passes. Returns what happened at the change of turn */
  const pass = () => act(SYSTEM, { a: 'resolved' }).flatMap(e => (e.e === 'burn' ? e.events : []))
  /** a wasted turn: a slug into the corner of the map, then on */
  const idle = () => { const id = m.order[m.turn], t = tankOf(id); fire('slug', t.pos.x + (t.pos.x > 0 ? 30 : -30), t.pos.z + 70); return pass() }
  return { m, w, tankOf, player, act, fire, pass, idle, turn: () => m.order[m.turn] }
}

describe('the six shells of the second batch, in the table', () => {
  it('have the names, prices, packs and reaches the plan gives', () => {
    expect(WEAPONS.shunt).toMatchObject({ name: 'Shunt', price: 650, pack: 2, blast: 10, dmg: 12, dig: 0 })
    expect(WEAPONS.slowfuse).toMatchObject({ name: 'Slow Fuse', price: 700, pack: 2, blast: 14, dmg: 60, dig: 8 })
    expect(WEAPONS.sapper).toMatchObject({ name: 'Sapper Charge', price: 300, pack: 2, blast: 14, dmg: 0 })
    expect(WEAPONS.minelayer).toMatchObject({ name: 'Minelayer', price: 700, pack: 1, blast: 8, dmg: 0 })
    expect(WEAPONS.mire).toMatchObject({ name: 'Mire', price: 400, pack: 2, blast: 12, dmg: 0 })
    expect(WEAPONS.patch).toMatchObject({ name: 'Patch Round', price: 500, pack: 2, blast: 8, dmg: 0 })
    expect(WEAPONS.shunt.desc).toBe('Little damage. Shoves every tank near it away from the blast.')
    expect(WEAPONS.patch.desc).toBe('Mends 30 hull on every tank it reaches. Friend or not.')
  })
  it('count toward nobody\'s hit rate where they hurt nobody when they land; a Shunt is a shot like any other', () => {
    for (const id of ['slowfuse', 'sapper', 'minelayer', 'mire', 'patch']) expect(UNAIMED.has(id), id).toBe(true)
    expect(UNAIMED.has('shunt')).toBe(false)
  })
})

describe('Shunt', () => {
  const shot = (w: World, power = 50) => resolveShot(w, 'a', aim('shunt', power), makeRng(1))
  const where = (evs: SimEvent[], id: string) => of(evs, 'shove').find(e => e.tank === id)?.to
  it('slides a tank straight away from the blast, further the closer it stood, and leaves those out of reach alone', () => {
    const w = flatWorld(['a', 0, 0], ['near', REACH + 3, 0], ['far', REACH - 8, 0], ['out', REACH, 11])
    const evs = shot(w)
    expect(of(evs, 'blast')).toEqual([expect.objectContaining({ kind: 'shunt', r: 10 })])
    // three units off and one up is 3.16 from the middle: seven of the ten units
    expect(where(evs, 'near')).toMatchObject({ x: REACH + 10, z: 0, y: 10 })
    expect(where(evs, 'far')!.x).toBeCloseTo(REACH - 10, 5)
    expect(where(evs, 'out')).toBeUndefined()
    expect(where(evs, 'a')).toBeUndefined()
    expect(w.tanks[1].pos.x).toBe(REACH + 10)
    expect(w.tanks[1].moved).toBe(true)
    // no hole in the ground, and little harm
    expect(of(evs, 'terrain')).toHaveLength(0)
    expect(of(evs, 'hit').find(h => h.tank === 'near')!.dmg).toBe(Math.round(12 * (1 - Math.hypot(3, 1) / 10)))
  })
  it('sends a tank it lands on the way the shell was flying, the whole ten units', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH, 0])
    const evs = shot(w)
    expect(of(evs, 'hit')[0]).toMatchObject({ tank: 'b', direct: true })
    expect(where(evs, 'b')!.x).toBeCloseTo(REACH + SHUNT_SLIDE, 5)
    expect(where(evs, 'b')!.z).toBeCloseTo(0, 5)
  })
  it('shoves the one who fired it too', () => {
    const w = flatWorld(['a', 0, 0])
    const evs = resolveShot(w, 'a', aim('shunt', 10, 30), makeRng(1))
    const at = of(evs, 'blast')[0].pos
    expect(at.x).toBeGreaterThan(3)
    expect(at.x).toBeLessThan(9)
    expect(of(evs, 'hit')[0]).toMatchObject({ tank: 'a', by: 'a' })
    expect(where(evs, 'a')!.x).toBeLessThan(-1)
  })
  it('stops a tank at another tank, as driving does', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0], ['c', REACH + 12, 0])
    const evs = shot(w)
    // within five units of the other, and closing, is as far as it goes
    expect(where(evs, 'b')!.x).toBe(REACH + 7)
    expect(where(evs, 'c')).toBeUndefined()
  })
  it('stops a tank at the edge of the map', () => {
    const w = flatWorld(['a', 118 - REACH, 0], ['b', 121, 0])
    const evs = shot(w)
    expect(of(evs, 'blast')[0].pos.x).toBeCloseTo(118, 1)
    expect(where(evs, 'b')!.x).toBe(HALF - 4)
  })
  it('stops a tank at a building', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0])
    const wall: Struct = { id: 1, kind: 'wall', x: REACH + 8, z: 0, y: 9, w: 2, d: 10, h: 7, hp: 45, max: 45 }
    w.structs = [wall]
    expect(where(shot(w), 'b')!.x).toBe(REACH + 5)
  })
  it('does not push a tank up a bank that is as good as a wall', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0])
    const t = w.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (-HALF + x * t.cell >= REACH + 6) t.h[z * t.n + x] = 40
    const to = where(shot(w), 'b')
    expect(to === undefined || to.x < REACH + 5).toBe(true)
  })
  it('charges the fall when it shoves a tank over an edge, once the tank has slid there', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0])
    const t = w.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (-HALF + x * t.cell >= REACH + 7) t.h[z * t.n + x] = 0
    const evs = shot(w)
    const blast = of(evs, 'blast')[0], slid = of(evs, 'shove').find(e => e.tank === 'b')!, fall = of(evs, 'fall').find(e => e.tank === 'b')!
    // off the ground where the slide ends, and on it after the fall
    expect(slid.to.y).toBe(10)
    expect(slid.to.x).toBe(REACH + 10)
    expect(fall.to.y).toBe(0)
    expect(fall.t).toBeCloseTo(blast.t + SHOVE_SECS, 5)
    const hits = of(evs, 'hit').filter(h => h.tank === 'b')
    expect(hits).toHaveLength(2)
    expect(hits[1]).toMatchObject({ dmg: (10 - 3) * 3, by: 'a' })
    expect(hits[1].t).toBe(fall.t)
  })
  it('spends a parachute on such a fall as on any other', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0])
    w.tanks[1].chutes = 1
    const t = w.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (-HALF + x * t.cell >= REACH + 7) t.h[z * t.n + x] = 0
    const evs = shot(w)
    expect(of(evs, 'fall').find(e => e.tank === 'b')!.chute).toBe(true)
    expect(of(evs, 'hit').filter(h => h.tank === 'b')).toHaveLength(1)
  })
  it('slides a decoy as it does the tank it copies, and leaves a wreck where it lies', () => {
    const w = flatWorld(['a', 0, 0], ['dead', REACH + 3, 0])
    w.tanks[1].alive = false
    w.tanks.push({ ...tank('decoy:a', REACH, 3), decoy: 'a', hp: DECOY_HP })
    const evs = shot(w)
    expect(where(evs, 'dead')).toBeUndefined()
    expect(where(evs, 'decoy:a')!.x).toBeCloseTo(REACH, 1)
    expect(where(evs, 'decoy:a')!.z).toBeCloseTo(10, 1)
  })
  it('trips a mine that it shoves a tank onto, once the shot is over', () => {
    const g = table([[0, 0], [REACH + 3, 0]])
    g.m.mines = [{ id: 1, x: REACH + 10, z: 0, by: 'a' }]
    const evs = g.fire('shunt', REACH, 0)
    expect(of(evs, 'shove').find(e => e.tank === 'b')!.to.x).toBeCloseTo(REACH + 10, 0)
    const after = g.pass()
    expect(of(after, 'blast')).toEqual([expect.objectContaining({ r: MINE_BLAST })])
    expect(of(after, 'hit')[0]).toMatchObject({ tank: 'b', by: 'a' })
    expect(g.m.mines).toHaveLength(0)
  })
  it('takes the prize from a carrier it hurt, and leaves it where they ended up', () => {
    const g = table([[0, 0], [REACH + 3, 0]], { mode: 'flag' })
    g.m.prize = { x: REACH + 3, z: 0, holder: 'b' }
    g.fire('shunt', REACH, 0)
    expect(g.m.prize).toMatchObject({ holder: null, x: g.tankOf('b').pos.x })
    expect(g.tankOf('b').pos.x).toBeGreaterThan(REACH + 8)
  })
})

describe('Slow Fuse', () => {
  it('does nothing where it lands but lie there, for everyone to see', () => {
    const g = table([[0, 0], [80, 0]])
    const evs = g.fire('slowfuse', 74, 0)
    expect(of(evs, 'blast')).toHaveLength(0)
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(of(evs, 'miss')).toHaveLength(0)
    expect(of(evs, 'drop')).toEqual([expect.objectContaining({ kind: 'slowfuse', r: 14 })])
    expect(g.m.charges).toEqual([expect.objectContaining({ by: 'a', r: 14 })])
    expect(g.m.charges![0].x).toBeCloseTo(74, 0)
    // the other player, and someone only watching, are shown it
    expect(publicView(g.m, 0, false, 'b').charges).toHaveLength(1)
    expect(publicView(g.m, 0, false).charges).toHaveLength(1)
  })
  it('lies under a tank it lands on, and on the ground beside a building it hits', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH, 0])
    const evs = resolveShot(w, 'a', aim('slowfuse', 50), makeRng(1))
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(of(evs, 'drop')[0].pos).toMatchObject({ x: REACH, y: 10, z: 0 })
  })
  it('goes off as its owner\'s next turn begins, with the numbers of the shell, to the owner\'s account', () => {
    const g = table([[0, 0], [80, 0]])
    g.fire('slowfuse', 78, 0)
    expect(g.pass()).toHaveLength(0)
    expect(g.turn()).toBe('b')
    expect(g.m.charges).toHaveLength(1)
    const money = g.player('a').money
    g.fire('slug', 80, 70)
    const went = g.pass()
    expect(of(went, 'blast')).toEqual([expect.objectContaining({ kind: 'slowfuse', r: 14 })])
    expect(of(went, 'terrain')).toHaveLength(1)
    const hit = of(went, 'hit').find(h => h.tank === 'b')!
    expect(hit.by).toBe('a')
    expect(hit.dmg).toBeGreaterThan(45)
    expect(hit.dmg).toBeLessThanOrEqual(60)
    expect(g.player('a').money).toBeGreaterThan(money)
    expect(g.player('a').roundDmg).toBeGreaterThanOrEqual(hit.dmg)
    expect(g.m.charges).toHaveLength(0)
    expect(g.turn()).toBe('a')
    expect(g.m.phase).toBe('playing')
  })
  it('waits for its owner\'s own turn in a team match, not for a team-mate\'s', () => {
    const g = table([[0, 0], [80, 0], [0, 60], [80, 60]], { teams: true })
    g.fire('slowfuse', 78, 0)
    for (const next of ['b', 'c', 'd']) {
      expect(g.pass().filter(e => e.k === 'blast')).toHaveLength(0)
      expect(g.turn()).toBe(next)
      g.fire('slug', g.tankOf(next).pos.x, g.tankOf(next).pos.z + 90)
    }
    expect(of(g.pass(), 'blast')).toEqual([expect.objectContaining({ kind: 'slowfuse' })])
    expect(g.turn()).toBe('a')
  })
  it('goes off when its owner\'s turn would have come, if the owner is out by then, and still pays them', () => {
    const g = table([[0, 0], [80, 0], [0, 80]])
    g.fire('slowfuse', 78, 0)
    g.pass()
    // a is knocked out by something else; b and c play on
    g.tankOf('a').alive = false
    g.tankOf('a').hp = 0
    g.fire('slug', 80, 90)
    expect(of(g.pass(), 'blast')).toHaveLength(0)
    expect(g.turn()).toBe('c')
    const kills = g.player('a').kills
    g.tankOf('b').hp = 10
    g.fire('slug', 0, 170)
    // a's place comes round on the way to b: the charge goes, and b with it
    const went = g.pass()
    expect(of(went, 'blast')).toEqual([expect.objectContaining({ kind: 'slowfuse' })])
    expect(of(went, 'death')).toEqual([expect.objectContaining({ tank: 'b', by: 'a' })])
    expect(g.player('a').kills).toBe(kills + 1)
    expect(g.m.charges).toHaveLength(0)
  })
  it('does the same for an owner whose connection has gone', () => {
    const g = table([[0, 0], [80, 0], [0, 80]])
    g.fire('slowfuse', 78, 0)
    g.pass()
    g.act(SYSTEM, { a: 'connected', id: 'a', on: false })
    g.fire('slug', 80, 90)
    g.pass()
    g.fire('slug', 0, 170)
    const went = g.pass()
    expect(of(went, 'blast')).toEqual([expect.objectContaining({ kind: 'slowfuse' })])
    expect(g.turn()).toBe('b')
  })
  it('hurts its owner like any shell of theirs, and costs them for it', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.charges = [{ id: 1, x: 3, z: 0, r: 14, by: 'a' }]
    g.m.turn = 1
    const score = g.player('a').score
    g.fire('slug', 80, 70)
    const went = g.pass()
    expect(of(went, 'hit')[0]).toMatchObject({ tank: 'a', by: 'a' })
    expect(g.player('a').score).toBeLessThan(score)
  })
  it('ends the round there and then if it leaves one side standing', () => {
    const g = table([[0, 0], [80, 0]])
    g.tankOf('b').hp = 20
    g.fire('slowfuse', 79, 0)
    g.pass()
    g.fire('slug', 80, 70)
    g.pass()
    expect(g.m.phase).toBe('shop')
    expect(g.m.lastSurvivor).toBe('a')
    expect(g.m.charges).toHaveLength(0)
  })
  it('goes off just the same once the sea is rising', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.config.rules = { ...g.m.config.rules!, sudden: 'early' }
    g.m.turnsThisRound = 50
    g.fire('slowfuse', 60, 30)
    g.pass()
    g.fire('slug', 80, 70)
    expect(of(g.pass(), 'blast')).toEqual([expect.objectContaining({ kind: 'slowfuse' })])
    expect(g.w.water).toBeGreaterThan(2.6)
  })
  it('is gone with the round it was fired in, and with the match', () => {
    const g = table([[0, 0], [80, 0]])
    g.fire('slowfuse', 40, 40)
    g.pass()
    g.tankOf('a').hp = 1
    g.fire('slug', 0, 0)
    g.pass()
    expect(g.m.phase).toBe('shop')
    expect(g.m.charges).toEqual([])
    expect(publicView(g.m, 0, false).charges).toEqual([])
  })
  it('knocks buildings about when it goes, which a mine does not', () => {
    const w = flatWorld(['a', 60, 60])
    const tower = (): Struct => ({ id: 1, kind: 'tower', x: 5, z: 0, y: 9, w: 6, d: 6, h: 15, hp: 60, max: 60 })
    w.structs = [tower()]
    const def = WEAPONS.slowfuse
    expect(of(blastAt(w, { x: 0, y: 10.5, z: 0 }, def.blast, def.dmg, def.dig, 'a', 'slowfuse', true), 'struct')).toEqual([expect.objectContaining({ id: 1 })])
    w.structs = [tower()]
    const mine = blastAt(w, { x: 0, y: 10.5, z: 0 }, MINE_BLAST, MINE_DAMAGE, 3, 'a')
    expect(of(mine, 'struct')).toHaveLength(0)
    expect(of(mine, 'blast')[0].kind).toBe('heavy')
  })
})

describe('Sapper Charge', () => {
  it('sets off every mine it reaches, whoever laid it, as the shooter\'s own doing', () => {
    const g = table([[0, 0], [80, 0], [0, 100]])
    g.m.mines = [{ id: 1, x: 76, z: 0, by: 'c' }, { id: 2, x: 66, z: 0, by: 'a' }, { id: 3, x: 40, z: 0, by: 'c' }]
    const money = g.player('a').money
    const evs = g.fire('sapper', 70, 0)
    const drop = of(evs, 'drop')[0]
    expect(drop).toMatchObject({ kind: 'sapper', r: 14 })
    const blasts = of(evs, 'blast')
    expect(blasts.map(b => [b.pos.x, b.r])).toEqual([[76, MINE_BLAST], [66, MINE_BLAST]])
    for (const b of blasts) expect(b.t).toBeGreaterThan(drop.t)
    expect(blasts[1].t).toBeGreaterThan(blasts[0].t)
    // the mine beside b is c's, and it is a who is paid for what it did
    expect(of(evs, 'hit')[0]).toMatchObject({ tank: 'b', by: 'a' })
    expect(g.player('a').money).toBeGreaterThan(money)
    expect(g.m.mines).toEqual([expect.objectContaining({ id: 3 })])
    // the shot is given the time to show them
    const shown = evs.reduce((end, e) => Math.max(end, e.t), 0)
    expect(g.m.turnEndsAt - 0).toBeGreaterThan(shown * 1000)
  })
  it('does no harm of its own and opens no crate', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.crates = [{ id: 1, x: 78, z: 3 }]
    const evs = g.fire('sapper', 80, 0)
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(of(evs, 'blast')).toHaveLength(0)
    expect(of(evs, 'terrain')).toHaveLength(0)
    expect(g.m.crates).toHaveLength(1)
    expect(g.tankOf('b').hp).toBe(100)
  })
  it('puts out the burning ground it reaches and no more', () => {
    const g = table([[0, 0], [80, 0]])
    const t = g.w.terrain
    const inside = [cellOf(t, 70, 0), cellOf(t, 74, 4), cellOf(t, 60, 0)], outside = [cellOf(t, 70, 20), cellOf(t, 50, 0)]
    g.m.fires = [{ cells: [...inside, ...outside], turnsLeft: 3, by: 'b' }, { cells: [cellOf(t, 72, 2)], turnsLeft: 3, by: 'b' }]
    g.fire('sapper', 70, 0)
    expect(g.m.fires).toHaveLength(1)
    expect([...g.m.fires[0].cells].sort()).toEqual([...outside].sort())
    expect(doused(t, [cellOf(t, 10, 0), cellOf(t, 30, 0)], { x: 10, z: 0 }, 14)).toEqual([cellOf(t, 30, 0)])
  })
  it('clears smoke, magnets, bogs and Slow Fuses whose middle it reaches, and tells the shot rules so', () => {
    const g = table([[0, 0], [80, 0]])
    // four shots, turn about, each leaving something on the ground
    g.fire('mire', 70, -5)
    g.pass()
    g.fire('smoke', 64, 0)
    g.pass()
    g.fire('magnet', 70, 5)
    g.pass()
    g.fire('magnet', 70, 60)
    g.pass()
    g.m.charges = [{ id: 1, x: 75, z: 0, r: 14, by: 'b' }, { id: 2, x: 20, z: 0, r: 14, by: 'b' }]
    expect(g.m.fields!.map(f => f.kind)).toEqual(['bog', 'smoke', 'magnet', 'magnet'])
    expect(g.w.magnets).toHaveLength(2)
    expect(g.w.bogs).toHaveLength(1)
    g.fire('sapper', 70, 0)
    expect(g.m.fields!.map(f => f.kind)).toEqual(['magnet'])
    expect(g.w.magnets).toHaveLength(1)
    expect(g.w.bogs).toHaveLength(0)
    expect(g.m.charges).toEqual([expect.objectContaining({ id: 2 })])
  })
})

describe('Minelayer', () => {
  it('sows the same ring when the match is played again under stand-in ids, as a shared replay is', () => {
    const g = table([[0, 0], [80, 60]])
    g.m.mineKey = [11, 22, 33]
    g.player('a').ammo.minelayer = 1
    const again = structuredClone(g.m), aim = aimAt(g.w, g.tankOf('a'), 60, 0, 'minelayer')
    again.players[0].id = 'p1'; again.hostId = 'p1'
    again.order = again.order.map(id => (id === 'a' ? 'p1' : id))
    again.world!.tanks.find(t => t.id === 'a')!.id = 'p1'
    apply(g.m, 'a', { a: 'fire', aim }, 2000)
    apply(again, 'p1', { a: 'fire', aim }, 2000)
    expect(g.m.mines).toHaveLength(SOWN_MINES)
    expect(again.mines.map(k => [k.x, k.z])).toEqual(g.m.mines.map(k => [k.x, k.z]))
  })
  it('turns the ring by the match\'s own dice, so the flight everyone watched does not say where the mines lie', () => {
    const lie = (dice: number) => { const g = table([[0, 0], [80, 60]]); g.m.mineKey = [dice]; g.fire('minelayer', 60, 0); return g.m.mines.map(k => [k.x, k.z]) }
    expect(lie(1)).toHaveLength(SOWN_MINES)
    expect(lie(1)).toEqual(lie(1))
    expect(lie(1)).not.toEqual(lie(2))
  })
  it('sows three mines of the shooter\'s on a ring six units out, a third of a turn apart', () => {
    const g = table([[0, 0], [80, 60]])
    const evs = g.fire('minelayer', 60, 0)
    const drop = of(evs, 'drop')[0]
    // the shot everyone is sent says where it came down, and not which way it flew: that would give the mines away
    expect(drop).toMatchObject({ kind: 'minelayer' })
    expect('heading' in drop).toBe(false)
    expect(of(evs, 'blast')).toHaveLength(0)
    expect(g.m.mines).toHaveLength(SOWN_MINES)
    const angles = g.m.mines.map(k => {
      expect(k.by).toBe('a')
      expect(Math.hypot(k.x - drop.pos.x, k.z - drop.pos.z)).toBeCloseTo(SOWN_RING, 1)
      return Math.round((Math.atan2(k.z - drop.pos.z, k.x - drop.pos.x) * 180) / Math.PI)
    })
    // which way the ring is turned is the match's secret; only the spacing is fixed
    for (const a of angles) expect((((a - angles[0]) % 120) + 120) % 120 % 119).toBeLessThanOrEqual(1)
    expect(new Set(g.m.mines.map(k => k.id)).size).toBe(3)
  })
  it('shows them to the shooter\'s side only', () => {
    const g = table([[0, 0], [80, 60], [0, 60], [80, 0]], { teams: true })
    g.fire('minelayer', 40, 30)
    expect(minesFor(g.m, 'a')).toHaveLength(3)
    expect(minesFor(g.m, 'c')).toHaveLength(3)
    expect(minesFor(g.m, 'b')).toHaveLength(0)
    expect(minesFor(g.m)).toHaveLength(0)
    expect(publicView(g.m, 0, false, 'b').mines).toHaveLength(0)
    expect(publicView(g.m, 0, false, 'c').mines).toHaveLength(3)
  })
  it('trips nothing with the shot that sowed them: they arm when the turn ends', () => {
    // b stands right where the first mine comes down
    const g = table([[0, 0], [66, 0]])
    g.fire('minelayer', 60, 0)
    expect(g.m.mines.every(k => k.armed === false)).toBe(true)
    expect(g.pass()).toHaveLength(0)
    expect(g.tankOf('b').hp).toBe(100)
    expect(g.m.mines).toHaveLength(3)
    expect(g.m.mines.every(k => k.armed === undefined)).toBe(true)
    // armed now: it goes off under b the next time mines are looked at, and a is paid
    g.fire('slug', 66, 80)
    const went = g.pass()
    expect(of(went, 'hit')[0]).toMatchObject({ tank: 'b', by: 'a' })
    expect(g.m.mines).toHaveLength(2)
  })
  it('goes off under a tank that drives onto one, once armed', () => {
    const g = table([[0, 0], [70, 0]])
    g.fire('minelayer', 60, 0)
    g.pass()
    // the ring is turned by the dice, so one mine is put where the drive will pass
    Object.assign(g.m.mines[0], { x: 66, z: 0 })
    g.tankOf('b').fuel = 10
    const fx = g.act('b', { a: 'drive', dx: -2, dz: 0 })
    expect(fx.some(e => e.e === 'burn')).toBe(true)
    expect(g.tankOf('b').hp).toBeLessThan(100)
  })
  it('leaves out a mine that would lie off the map or inside a building', () => {
    const w = flatWorld(['a', 0, 0])
    expect(sowSpots(w, { x: 0, z: 0 }, 0)).toHaveLength(3)
    expect(sowSpots(w, { x: HALF - 2, z: 0 }, 0)).toHaveLength(2)
    w.structs = [{ id: 1, kind: 'tower', x: 6, z: 0, y: 9, w: 6, d: 6, h: 15, hp: 60, max: 60 }]
    const spots = sowSpots(w, { x: 0, z: 0 }, 0)
    expect(spots).toHaveLength(2)
    expect(spots.every(s => s.x < 0)).toBe(true)
  })
  it('does not lay one on top of a mine already there', () => {
    const g = table([[0, 0], [80, 60]])
    g.m.mines = [{ id: 9, x: 66, z: 0, by: 'b' }]
    g.fire('minelayer', 60, 0)
    expect(g.m.mines).toHaveLength(3)
  })
})

describe('Mire', () => {
  it('leaves a bog that the driving rule knows about, and does no harm', () => {
    const g = table([[0, 0], [80, 0]])
    const evs = g.fire('mire', 80, 0)
    expect(of(evs, 'field')).toEqual([expect.objectContaining({ kind: 'bog', r: 12 })])
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(g.m.fields).toEqual([expect.objectContaining({ kind: 'bog', r: 12 })])
    expect(g.w.bogs).toHaveLength(1)
    expect(g.w.magnets).toHaveLength(0)
    expect(bogged(g.w, g.tankOf('b'))).toBe(true)
    expect(bogged(g.w, g.tankOf('a'))).toBe(false)
    expect(publicView(g.m, 0, false, 'b').fields).toHaveLength(1)
  })
  it('lets nothing drive that stands in it: the server says no and takes no fuel', () => {
    const g = table([[0, 0], [80, 0]])
    g.tankOf('b').fuel = 30
    g.fire('mire', 80, 0)
    g.pass()
    expect(g.turn()).toBe('b')
    expect(g.act('b', { a: 'drive', dx: 2, dz: 0 })).toEqual([{ e: 'reject', to: 'b', why: 'stuck in a bog' }])
    expect(g.tankOf('b')).toMatchObject({ fuel: 30, pos: { x: 80, z: 0 } })
    // the rule itself refuses, whoever asks
    expect(driveTank(g.w, 'b', 2, 0)).toBe(false)
    // a tank outside it drives as ever
    g.tankOf('a').fuel = 30
    expect(driveTank(g.w, 'a', 2, 0)).toBe(true)
  })
  it('lets a teleport out, and a Shunt', () => {
    const g = table([[0, 0], [80, 0]])
    g.fire('mire', 80, 0)
    g.pass()
    g.player('b').items.teleport = 1
    expect(g.act('b', { a: 'use', item: 'teleport', x: 20, z: 60 }).some(e => e.e === 'reject')).toBe(false)
    expect(g.tankOf('b').pos).toMatchObject({ x: 20, z: 60 })
    expect(g.tankOf('b').moved).toBe(true)
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0])
    w.bogs = [{ x: REACH + 3, z: 0, r: 5 }]
    resolveShot(w, 'a', aim('shunt', 50), makeRng(1))
    expect(bogged(w, w.tanks[1])).toBe(false)
  })
  it('lasts two rounds of the table, counted as smoke is, and then lets go', () => {
    expect(BOG_ROUNDS).toBe(2)
    const g = table([[0, 0], [80, 0]])
    g.tankOf('b').fuel = 30
    g.fire('mire', 80, 0)
    g.pass()
    // b, a, b, a: two turns each with the bog still there
    for (let turn = 0; turn < 4; turn++) {
      expect(g.m.fields, `turn ${turn}`).toHaveLength(1)
      g.idle()
    }
    expect(g.m.fields).toHaveLength(0)
    expect(g.w.bogs).toHaveLength(0)
    expect(g.turn()).toBe('b')
    expect(g.act('b', { a: 'drive', dx: 2, dz: 0 }).some(e => e.e === 'reject')).toBe(false)
  })
})

describe('Patch Round', () => {
  it('puts 30 hull back on every tank it reaches, friend or not, and never more than a full hull', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0], ['c', REACH - 4, 0], ['d', REACH, 9])
    Object.assign(w.tanks[1], { hp: 40 })
    Object.assign(w.tanks[2], { hp: 110, max: 118 })
    Object.assign(w.tanks[3], { hp: 40 })
    const evs = resolveShot(w, 'a', aim('patch', 50), makeRng(1))
    expect(of(evs, 'blast')).toHaveLength(0)
    expect(of(evs, 'hit')).toHaveLength(0)
    expect(of(evs, 'drop')).toEqual([expect.objectContaining({ kind: 'patch', r: 8 })])
    expect(of(evs, 'mend')).toEqual([
      expect.objectContaining({ tank: 'b', gain: PATCH_POINTS, hp: 70 }),
      expect.objectContaining({ tank: 'c', gain: 8, hp: 118 }),
    ])
    expect(w.tanks.map(t => t.hp)).toEqual([100, 70, 118, 40])
  })
  it('says nothing of a tank that is whole, and does not bring back one that is gone', () => {
    const w = flatWorld(['a', 0, 0], ['b', REACH + 3, 0], ['c', REACH - 3, 0])
    Object.assign(w.tanks[2], { hp: 0, alive: false })
    const evs = resolveShot(w, 'a', aim('patch', 50), makeRng(1))
    expect(of(evs, 'mend')).toHaveLength(0)
    expect(w.tanks[2]).toMatchObject({ hp: 0, alive: false })
  })
  it('mends a decoy no further than a decoy\'s own hull', () => {
    const w = flatWorld(['a', 0, 0])
    w.tanks.push({ ...tank('decoy:a', REACH + 3, 0), decoy: 'a', hp: DECOY_HP - 5 })
    const evs = resolveShot(w, 'a', aim('patch', 50), makeRng(1))
    expect(of(evs, 'mend')).toEqual([expect.objectContaining({ gain: 5, hp: DECOY_HP })])
  })
  it('is worth no money and no score, whoever it mends, and opens no crate', () => {
    const g = table([[0, 0], [80, 0], [80, 5]], { teams: true })
    g.tankOf('b').hp = 30
    g.tankOf('c').hp = 30
    g.m.crates = [{ id: 1, x: 80, z: -4 }]
    const before = g.m.players.map(p => [p.money, p.score])
    const evs = g.fire('patch', 80, 2)
    expect(of(evs, 'mend').map(e => e.tank).sort()).toEqual(['b', 'c'])
    expect(g.m.players.map(p => [p.money, p.score])).toEqual(before)
    expect(g.player('a').stats).toMatchObject({ shots: 1, hits: 0, dmg: 0 })
    expect(g.m.crates).toHaveLength(1)
    expect(g.tankOf('b').hp).toBe(60)
  })
})

describe('what the server lets through', () => {
  it('fires none of the six without the shell, and none that is banned', () => {
    for (const id of SIX) {
      const g = table([[0, 0], [80, 0]])
      const shot: Action = { a: 'fire', aim: { heading: 0, elevation: 45, power: 50, weapon: id } }
      expect(g.act('a', shot), id).toEqual([{ e: 'reject', to: 'a', why: 'bad aim' }])
      g.player('a').ammo[id] = 1
      g.m.config.rules = { ...g.m.config.rules!, banned: [id] }
      expect(g.act('a', shot), id).toEqual([{ e: 'reject', to: 'a', why: 'that shell is banned' }])
      g.m.config.rules = { ...g.m.config.rules!, banned: [] }
      expect(g.act('a', shot).some(e => e.e === 'shot'), id).toBe(true)
      expect(g.player('a').ammo[id]).toBe(0)
    }
  })
  it('sells each at its price and pack, and none that is banned', () => {
    for (const id of SIX) {
      const g = table([[0, 0], [80, 0]])
      g.m.phase = 'shop'
      g.player('a').money = WEAPONS[id].price
      expect(g.act('a', { a: 'buy', item: id }).some(e => e.e === 'reject'), id).toBe(false)
      expect(g.player('a')).toMatchObject({ money: 0 })
      expect(g.player('a').ammo[id]).toBe(WEAPONS[id].pack)
      expect(g.act('a', { a: 'buy', item: id }).some(e => e.e === 'reject'), id).toBe(true)
      g.player('a').money = 5000
      g.m.config.rules = { ...g.m.config.rules!, banned: [id] }
      expect(g.act('a', { a: 'buy', item: id }).some(e => e.e === 'reject'), id).toBe(true)
    }
  })
})

describe('what is kept of them', () => {
  it('comes through being saved and read back, and through a match played again from its actions', () => {
    const lobby = createMatch('ABCDE', 11)
    const steps: [string, Action, number][] = []
    const m = structuredClone(lobby)
    let now = 0
    const act = (by: string, action: Action) => { steps.push([by, action, (now += 1000)]); return apply(m, by, action, now) }
    act(SYSTEM, { a: 'join', id: 'a', name: 'A' })
    act(SYSTEM, { a: 'join', id: 'b', name: 'B' })
    act('a', { a: 'config', config: { rounds: 3, map: 'plains', rules: { crates: 'none', buildings: 'off', weather: 'clear' } as never } })
    act('a', { a: 'start' })
    for (const p of m.players) for (const id of SIX) p.ammo[id] = 2
    const given = steps.length
    const order: WeaponId[] = ['minelayer', 'mire', 'slowfuse', 'shunt', 'sapper', 'patch']
    for (let n = 0; n < 6 && m.phase === 'playing'; n++) {
      const id = m.order[m.turn], me = m.world!.tanks.find(t => t.id === id)!, foe = m.world!.tanks.find(t => t.id !== id)!
      const heading = Math.atan2(foe.pos.z - me.pos.z, foe.pos.x - me.pos.x)
      act(id, { a: 'fire', aim: { heading, elevation: 50, power: 40 + n * 4, weapon: order[n] } })
      if (n === 2) {
        // mid-shot, as the room would write it down: a Slow Fuse lying, mines idle, a bog on the ground
        const back = structuredClone(JSON.parse(JSON.stringify({ ...m, world: { ...m.world, terrain: null } }))) as Match
        expect(back.charges).toEqual(m.charges)
        expect(back.mines).toEqual(m.mines)
        expect(back.fields).toEqual(m.fields)
        expect(back.world!.bogs).toEqual(m.world!.bogs)
      }
      act(SYSTEM, { a: 'resolved' })
    }
    expect(m.mines.length + (m.charges?.length ?? 0) + (m.fields?.length ?? 0)).toBeGreaterThan(0)
    // the same actions on the same lobby, with the same kit handed out, give the same match
    const again = structuredClone(lobby)
    steps.forEach(([by, action, at], i) => {
      if (i === given) for (const p of again.players) for (const id of SIX) p.ammo[id] = 2
      expect(apply(again, by, action, at).some(e => e.e === 'reject')).toBe(false)
    })
    expect(matchFingerprint(again)).toBe(matchFingerprint(m))
    expect(again.mines).toEqual(m.mines)
    expect(again.charges).toEqual(m.charges)
    expect(again.fields).toEqual(m.fields)
  })
  it('is wiped when the room goes back to its lobby for another match', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.charges = [{ id: 1, x: 3, z: 0, r: 14, by: 'a' }]
    // who knocked a player out, and what insurance paid, belong to the match that is over
    Object.assign(g.m.players[1], { outBy: 'a', roundPaid: 600 })
    g.m.phase = 'over'
    expect(g.act('a', { a: 'rematch' }).some(e => e.e === 'reject')).toBe(false)
    expect(g.m.phase).toBe('lobby')
    expect(g.m.players.some(p => 'outBy' in p || 'roundPaid' in p)).toBe(false)
    expect(g.m.charges).toEqual([])
    expect(g.m.mines).toEqual([])
    expect(g.m.fields).toEqual([])
  })
  it('starts every round with none', () => {
    const g = table([[0, 0], [80, 0]])
    g.m.charges = [{ id: 1, x: 3, z: 0, r: 14, by: 'a' }]
    g.m.phase = 'shop'
    g.act(SYSTEM, { a: 'timeout' })
    expect(g.m.phase).toBe('playing')
    expect(g.m.charges).toEqual([])
    expect(g.m.world!.bogs).toEqual([])
  })
})

describe('bots with the second batch', () => {
  /** a bot at the left and one person at the right, or more of either; the bot is to move */
  function duel(o: Parameters<typeof table>[1] = {}, spots: [number, number][] = [[50, 0], [-50, 0]]) {
    const g = table(spots, { bots: 1, ...o })
    const bot = g.m.players.find(p => p.bot)!
    g.m.order = [bot.id, ...g.m.players.filter(p => p !== bot).map(p => p.id)]
    g.m.turn = 0
    return { ...g, bot, me: g.tankOf(bot.id), foe: g.tankOf('a') }
  }
  const fired = (d: ReturnType<typeof duel>, n = 60) => {
    const out = new Map<WeaponId, Aim>()
    for (let s = 1; s <= n; s++) { const a = botAim(d.m, d.bot.id, makeRng(s)); out.set(a.weapon, a) }
    return out
  }
  const landing = (d: ReturnType<typeof duel>, a: Aim) => predictLanding(d.w, d.me, a)!
  const all = (d: ReturnType<typeof duel>) => { for (const id of SIX) d.bot.ammo[id] = 2 }

  it('fire none of the six at someone just to hurt them', () => {
    const d = duel()
    all(d)
    d.foe.moved = true
    expect([...fired(d).keys()]).toEqual(['slug'])
  })
  it('do not think of them at all on the lowest skill', () => {
    const d = duel({ skill: 1 })
    all(d)
    expect([...fired(d).keys()]).toEqual(['slug'])
  })
  it('lay a Slow Fuse under a tank that has not stirred this round, and not under one that has', () => {
    const d = duel()
    d.bot.ammo.slowfuse = 2
    const got = fired(d)
    expect(got.has('slowfuse')).toBe(true)
    expect(got.has('slug')).toBe(true)
    d.me.shots = 8
    for (let s = 1; s <= 40; s++) {
      const a = botAim(d.m, d.bot.id, makeRng(s))
      if (a.weapon === 'slowfuse') { const l = landing(d, a); expect(Math.hypot(l.x - d.foe.pos.x, l.z - d.foe.pos.z)).toBeLessThan(6) }
    }
    d.foe.moved = true
    expect(fired(d).has('slowfuse')).toBe(false)
  })
  it('shove a tank off the hill with a Shunt, landing it on the side the tank is to leave from', () => {
    const d = duel({ mode: 'hill' }, [[4, 0], [-60, 0]])
    d.bot.ammo.shunt = 2
    d.me.shots = 8
    const a = fired(d).get('shunt')!
    expect(a).toBeDefined()
    const l = landing(d, a)
    // the hill's middle is at the origin and the tank at x=4: the blast goes between them
    expect(l.x).toBeLessThan(4)
    expect(Math.hypot(l.x - 4, l.z)).toBeLessThan(5)
    // nobody on the hill, nobody near an edge: no Shunt
    d.foe.pos = { x: 60, y: 10, z: 60 }
    expect(fired(d).has('shunt')).toBe(false)
  })
  it('shove a tank that stands near a long drop over it', () => {
    const d = duel()
    d.bot.ammo.shunt = 2
    d.foe.moved = true
    expect(fired(d).has('shunt')).toBe(false)
    const t = d.w.terrain
    for (let z = 0; z < t.n; z++) for (let x = 0; x < t.n; x++) if (-HALF + x * t.cell >= 56) t.h[z * t.n + x] = 0
    d.me.shots = 8
    const a = fired(d).get('shunt')!
    expect(a).toBeDefined()
    // the drop is beyond the tank, so the blast is on the bot's side of it
    expect(landing(d, a).x).toBeLessThan(50)
  })
  it('bog down whoever is carrying the prize, and whoever is about to drive onto the hill', () => {
    const flag = duel({ mode: 'flag' })
    flag.bot.ammo.mire = 2
    flag.foe.moved = true
    expect(fired(flag).has('mire')).toBe(false)
    flag.m.prize = { x: 50, z: 0, holder: 'a' }
    expect(fired(flag).has('mire')).toBe(true)
    const hill = duel({ mode: 'hill' }, [[30, 0], [-60, 0]])
    hill.bot.ammo.mire = 2
    hill.foe.fuel = 20
    expect(fired(hill).has('mire')).toBe(true)
    // a tank that cannot drive anyway is not worth a bog
    hill.foe.fuel = 0
    expect(fired(hill).has('mire')).toBe(false)
  })
  it('sow mines on the hill or the loose prize, and never in a plain match', () => {
    const plain = duel()
    plain.bot.ammo.minelayer = 1
    expect(fired(plain).has('minelayer')).toBe(false)
    const hill = duel({ mode: 'hill' })
    hill.bot.ammo.minelayer = 1
    const a = fired(hill).get('minelayer')!
    expect(a).toBeDefined()
    expect(Math.hypot(landing(hill, a).x, landing(hill, a).z)).toBeLessThan(6)
    // once its own mines are there it does not sow more
    hill.m.mines = [{ id: 1, x: 3, z: 0, by: hill.bot.id }]
    expect(fired(hill).has('minelayer')).toBe(false)
    const flag = duel({ mode: 'flag' })
    flag.bot.ammo.minelayer = 1
    flag.m.prize = { x: 0, z: 20, holder: null }
    expect(fired(flag).has('minelayer')).toBe(true)
    flag.m.prize.holder = 'a'
    expect(fired(flag).has('minelayer')).toBe(false)
  })
  it('put out the fire they stand in with a Sapper Charge when they cannot drive out of it', () => {
    const d = duel()
    d.bot.ammo.sapper = 2
    d.foe.moved = true
    expect(fired(d).has('sapper')).toBe(false)
    d.m.fires = [{ cells: [cellOf(d.w.terrain, d.me.pos.x, d.me.pos.z)], turnsLeft: 3, by: 'a' }]
    const got = fired(d)
    expect([...got.keys()]).toEqual(['sapper'])
    const l = landing(d, got.get('sapper')!)
    expect(Math.hypot(l.x - d.me.pos.x, l.z - d.me.pos.z)).toBeLessThan(WEAPONS.sapper.blast)
    // not with a mine of its own in reach of the charge, which would go off under it
    d.m.mines = [{ id: 1, x: d.me.pos.x - 4, z: d.me.pos.z, by: d.bot.id }]
    expect(fired(d).has('sapper')).toBe(false)
    d.m.mines = []
    // with fuel it would drive out instead
    d.me.fuel = 20
    expect(fired(d).has('sapper')).toBe(false)
  })
  it('clear a Slow Fuse whose ring covers them, and a magnet within 30 that an enemy is nearer to', () => {
    const d = duel()
    d.bot.ammo.sapper = 2
    d.foe.moved = true
    d.m.charges = [{ id: 1, x: -44, z: 3, r: 14, by: 'a' }]
    const got = fired(d)
    expect([...got.keys()]).toEqual(['sapper'])
    const l = landing(d, got.get('sapper')!)
    expect(Math.hypot(l.x + 44, l.z - 3)).toBeLessThan(WEAPONS.sapper.blast)
    d.m.charges = [{ id: 1, x: 0, z: 40, r: 14, by: 'a' }]
    expect(fired(d).has('sapper')).toBe(false)
    // a magnet near home is the bot's own cover, and is left alone
    d.m.fields = [{ kind: 'magnet', x: -30, y: 10, z: 10, r: 30, turnsLeft: 5 }]
    expect(fired(d).has('sapper')).toBe(false)
    // the same magnet with an enemy beside it is the enemy's
    d.foe.pos = { x: -22, y: 10, z: 16 }
    expect([...fired(d).keys()]).toEqual(['sapper'])
    // unless the charge would set off a mine of the bot's own
    d.m.mines = [{ id: 1, x: -36, z: 4, by: d.bot.id }]
    expect(fired(d).has('sapper')).toBe(false)
    d.m.mines = []
    d.foe.pos = { x: 50, y: 10, z: 0 }
    d.m.fields = [{ kind: 'magnet', x: 20, y: 10, z: 10, r: 30, turnsLeft: 5 }]
    expect(fired(d).has('sapper')).toBe(false)
  })
  it('mend an ally under 50 hull in a team match, unless an enemy is nearly finished', () => {
    // a and the second bot are on one side, b and the first bot on the other: the first bot is to move
    const d = duel({ teams: true, bots: 2 }, [[60, 0], [-20, 50], [-50, 0], [60, 40]])
    const ally = d.w.tanks.find(t => t.id === d.m.players.find(p => p.team === d.bot.team && p !== d.bot)!.id)!
    d.bot.ammo.patch = 2
    for (const t of d.w.tanks) t.moved = true
    expect(fired(d).has('patch')).toBe(false)
    ally.hp = 40
    const got = fired(d)
    expect([...got.keys()]).toEqual(['patch'])
    const l = landing(d, got.get('patch')!)
    expect(Math.hypot(l.x - ally.pos.x, l.z - ally.pos.z)).toBeLessThan(WEAPONS.patch.blast)
    const foe = d.w.tanks.find(t => d.m.players.find(p => p.id === t.id)!.team !== d.bot.team)!
    foe.hp = 20
    expect(fired(d).has('patch')).toBe(false)
  })
  it('never fire a Patch Round at anyone else where there are no sides', () => {
    const d = duel({ bots: 2 }, [[60, 0], [-50, 0], [-20, 50]])
    d.bot.ammo.patch = 2
    for (const t of d.w.tanks) { t.moved = true; t.hp = 40 }
    d.me.hp = 100
    expect(fired(d).has('patch')).toBe(false)
  })
  it('mend themselves with a Patch Round once under half their hull, in any match, unless an enemy would share in it', () => {
    const d = duel()
    d.bot.ammo.patch = 2
    d.foe.moved = true
    d.me.hp = 55
    expect(fired(d).has('patch')).toBe(false)
    d.me.hp = 45
    const got = fired(d)
    expect(got.has('patch')).toBe(true)
    // it comes down near enough to reach the bot itself, and the rules take the shot and mend it
    const l = landing(d, got.get('patch')!)
    expect(Math.hypot(l.x - d.me.pos.x, l.z - d.me.pos.z)).toBeLessThan(WEAPONS.patch.blast - 2)
    const fx = d.act(d.bot.id, { a: 'fire', aim: got.get('patch')! })
    expect(fx.some(e => e.e === 'reject')).toBe(false)
    expect(d.me.hp).toBe(45 + PATCH_POINTS)
    const near = duel({}, [[-40, 0], [-50, 0]])
    near.bot.ammo.patch = 2
    near.me.hp = 45
    expect(fired(near).has('patch')).toBe(false)
  })
  it('bog down, in a plain match too, an enemy who has been driving and has fuel left', () => {
    const d = duel()
    d.bot.ammo.mire = 2
    d.foe.fuel = 20
    expect(fired(d).has('mire')).toBe(false)
    d.foe.moved = true
    const a = fired(d).get('mire')!
    expect(a).toBeDefined()
    expect(d.act(d.bot.id, { a: 'fire', aim: a }).some(e => e.e === 'reject')).toBe(false)
    const again = duel()
    again.bot.ammo.mire = 2
    again.foe.moved = true
    again.foe.fuel = 20
    // not one who is in a bog already
    again.w.bogs = [{ x: 50, z: 0, r: 12 }]
    expect(fired(again).has('mire')).toBe(false)
  })
  it('never try a banned shell that a crate or an old kit left them with', () => {
    const d = duel()
    all(d)
    d.bot.ammo.heavy = 3
    d.bot.ammo.smoke = 2
    d.me.hp = 40
    d.foe.fuel = 20
    d.m.config.rules = { ...d.m.config.rules!, banned: ['heavy', 'smoke', 'slowfuse', 'patch', 'mire', 'shunt', 'sapper', 'minelayer'] }
    expect([...fired(d, 120).keys()]).toEqual(['slug'])
  })
  it('drive out of a Slow Fuse\'s ring when they have the fuel, and stay out', () => {
    const d = duel()
    d.m.charges = [{ id: 1, x: -46, z: 0, r: 14, by: 'a' }]
    expect(botDrive(d.m, d.bot.id)).toBeNull()
    d.me.fuel = 60
    let steps = 0
    for (; steps < 12; steps++) {
      const step = botDrive(d.m, d.bot.id)
      if (!step) break
      expect(d.act(d.bot.id, step).some(e => e.e === 'reject')).toBe(false)
    }
    expect(steps).toBeGreaterThan(3)
    expect(steps).toBeLessThan(12)
    expect(Math.hypot(d.me.pos.x + 46, d.me.pos.z)).toBeGreaterThanOrEqual(15)
  })
  it('do not drive back onto a Slow Fuse on the way to the hill', () => {
    const d = duel({ mode: 'hill' }, [[60, 60], [-40, 0]])
    d.me.fuel = 200
    d.me.tankful = 200
    d.m.charges = [{ id: 1, x: -20, z: 0, r: 14, by: 'a' }]
    for (let i = 0; i < 40; i++) {
      const step = botDrive(d.m, d.bot.id)
      if (!step) break
      d.act(d.bot.id, step)
      expect(Math.hypot(d.me.pos.x + 20, d.me.pos.z)).toBeGreaterThanOrEqual(15)
    }
  })
  it('do not try to drive out of a bog', () => {
    const d = duel({ mode: 'hill' }, [[60, 60], [-40, 0]])
    d.me.fuel = 60
    expect(botDrive(d.m, d.bot.id)).not.toBeNull()
    d.w.bogs = [{ x: -40, z: 0, r: 12 }]
    expect(botDrive(d.m, d.bot.id)).toBeNull()
    d.m.charges = [{ id: 1, x: -44, z: 0, r: 14, by: 'a' }]
    expect(botDrive(d.m, d.bot.id)).toBeNull()
  })
  it('leave a Slow Fuse where it is on the lowest skill', () => {
    const d = duel({ skill: 1 })
    d.me.fuel = 60
    d.m.charges = [{ id: 1, x: -46, z: 0, r: 14, by: 'a' }]
    expect(botDrive(d.m, d.bot.id)).toBeNull()
  })
  it('buy the ones a match has a use for somewhere along it: mines where there is ground to hold, bogs there or where an enemy brings fuel', () => {
    const bought = (o: Parameters<typeof table>[1]) => {
      const d = duel(o, o?.teams ? [[60, 0], [-20, 50], [-50, 0], [60, 40]] : undefined)
      const seen = new Set<string>()
      for (let round = 1; round <= 24; round++) { d.m.round = round; d.bot.money = 9000; for (const id of botShop(d.m, d.bot.id)) seen.add(id) }
      return SIX.filter(id => seen.has(id))
    }
    expect(bought({})).toEqual(['shunt', 'slowfuse', 'sapper', 'patch'])
    expect(bought({ mode: 'hill' })).toEqual(SIX)
    expect(bought({ teams: true, bots: 2 })).toEqual(['shunt', 'slowfuse', 'sapper', 'patch'])
    // a Hover across the field comes with fuel every round: a bog is worth having against it
    const d = duel()
    d.m.players.find(k => !k.bot)!.body = 2
    const seen = new Set<string>()
    for (let round = 1; round <= 24; round++) { d.m.round = round; d.bot.money = 9000; for (const id of botShop(d.m, d.bot.id)) seen.add(id) }
    expect(seen.has('mire')).toBe(true)
    expect(seen.has('minelayer')).toBe(false)
    // with money to spare a Breaker is bought now and then, and never where it is banned
    expect(seen.has('breaker')).toBe(true)
    d.m.config.rules = { ...d.m.config.rules!, banned: ['breaker'] }
    for (let round = 1; round <= 24; round++) { d.m.round = round; d.bot.money = 9000; expect(botShop(d.m, d.bot.id)).not.toContain('breaker') }
    const poor = duel()
    poor.bot.money = 1200
    expect(botShop(poor.m, poor.bot.id).some(id => (SIX as string[]).includes(id))).toBe(false)
  })
})
