import { gearEffect, upgradeDef, weaponDef, weaponEffect, type Balance } from './balance'
import {
  TANK_HP, FALL_DMG_PER_UNIT, FALL_FREE, FUEL_PER_UNIT, GRAVITY, HALF, MAGNET_PULL, WET_GRIP, MOLE_REACH, MOLE_SPEED, MAX_SIM_TIME, MAX_SLOPE_DRIVE, MAX_SPEED, SIM_DT, TANK_RADIUS,
} from './constants'
import type { Rng } from './rng'
import { crater, heightAt, inBounds, mound, normalAt } from './terrain'
import type { Aim, DropKind, FieldKind, ShellKind, Struct, SimEvent, Tank, Terrain, Vec3 } from './types'
import { DIRECT_DAMAGE, FIRE_CELLS, FIRE_DAMAGE, FURROW_CUTS, NAPALM_BURN, PATCH_POINTS, SCATTER_PIECES, SCATTER_SIDE, SCATTER_STEP, SHUNT_SLIDE, SOWN_MINES, SOWN_RING, TRIDENT_FAN, type WeaponDef } from './weapons'

export interface World { balance?: Balance; /** which side each player is on, in a team match */ sides?: Record<string, number>; /** how much of a blast a team-mate takes: 1 unless the rules say less */ friendly?: number; terrain: Terrain; tanks: Tank[]; wind: Vec3; /** height of the sea, once it has started to rise */ water?: number; /** pull on shells, when the host has changed it */ gravity?: number; /** magnets in the ground, which pull at shells */ magnets?: { x: number; y: number; z: number }[]; /** rain: slopes are harder to climb */ wet?: boolean; structs?: Struct[]; /** bogs on the ground: nothing drives while it stands in one */ bogs?: { x: number; z: number; r: number }[] }

const DEG = Math.PI / 180
const PATH_EVERY = 3
const SHOOTER_SAFE_TIME = 0.25
const BARREL_LEN = 3.2
const TURRET_HEIGHT = 1.8
const r2 = (v: number) => Math.round(v * 100) / 100
/** how long a tank that a Shunt shoved takes to slide to where it ends up; any fall from there comes after */
export const SHOVE_SECS = 0.5
/** a shoved tank stops at a bank that rises more than this in one unit, and is off the ground once it falls away by more than `SHOVE_LEDGE` */
const SHOVE_CLIMB = 2
const SHOVE_LEDGE = 1.5

export function aimDir(heading: number, elevation: number): Vec3 {
  const e = elevation * DEG
  return { x: Math.cos(heading) * Math.cos(e), y: Math.sin(e), z: Math.sin(heading) * Math.cos(e) }
}

/** The barrel tip for the tank's current heading and elevation. */
export function muzzle(tank: Tank): Vec3 {
  const d = aimDir(tank.heading, tank.elevation)
  return { x: tank.pos.x + d.x * BARREL_LEN, y: tank.pos.y + TURRET_HEIGHT + d.y * BARREL_LEN, z: tank.pos.z + d.z * BARREL_LEN }
}

/** Grid cell index under a world position (clamped to the map). */
export function cellOf(t: Terrain, x: number, z: number): number {
  const max = t.n - 1
  const ix = Math.min(max, Math.max(0, Math.round((x + HALF) / t.cell)))
  const iz = Math.min(max, Math.max(0, Math.round((z + HALF) / t.cell)))
  return iz * t.n + ix
}

/** A blast's damage to this tank, less whatever the rules spare a team-mate of the shooter. Your own shell always hurts you. */
function blastOn(w: World, tank: Tank, by: string, amount: number): number {
  const mates = tank.id !== by && w.sides !== undefined && w.sides[by] !== undefined && w.sides[by] === w.sides[tank.decoy ?? tank.id]
  return mates ? Math.round(amount * (w.friendly ?? 1)) : amount
}

/** Takes damage off a tank: off its shield first, unless the shell is one that goes through shields. */
function damage(tank: Tank, amount: number, by: string, t: number, out: SimEvent[], direct = false, pierce = false): void {
  if (!tank.alive || amount <= 0) return
  const soaked = pierce ? 0 : Math.min(tank.shield, amount)
  tank.shield -= soaked
  tank.hp = Math.max(0, tank.hp - (amount - soaked))
  out.push({ k: 'hit', t, tank: tank.id, dmg: amount, hp: tank.hp, shield: tank.shield, by, ...(direct ? { direct } : {}), ...(pierce && tank.shield > 0 ? { pierce } : {}) })
  if (tank.hp <= 0) {
    tank.alive = false
    out.push({ k: 'death', t, tank: tank.id, by })
  }
}

/** What fire does to this tank, wherever fire hurts: less for each level of heat lining, and never less than nothing. */
export const fireDamage = (tank: Tank, base = FIRE_DAMAGE, balance?: Balance): number => Math.max(0, base - upgradeDef('lining', balance).step * (tank.lining ?? 0))

/** Damages one tank outside a shot (fire at the start of a turn) and returns the events. */
export function hurt(tank: Tank, amount: number, by: string, t: number): SimEvent[] {
  const out: SimEvent[] = []
  damage(tank, amount, by, t, out)
  return out
}

/** How far a blast is from a building: to its nearest face, and nothing when it is inside. */
function structGap(at: Vec3, b: Struct): number {
  return Math.hypot(Math.max(Math.abs(at.x - b.x) - b.w / 2, 0), Math.max(at.y - (b.y + b.h), b.y - at.y, 0), Math.max(Math.abs(at.z - b.z) - b.d / 2, 0))
}

/**
 * An explosion that no shell brought at that moment: a mine going off, or a Slow Fuse whose time has come. Digs, hurts
 * and lets tanks settle, like any other blast. `kind` is the shell it looks like; a blast that `wrecks` knocks
 * buildings about as a shell's would.
 */
export function blastAt(w: World, at: Vec3, r: number, dmg: number, dig: number, by: string, kind: ShellKind = 'heavy', wrecks = false): SimEvent[] {
  const out: SimEvent[] = [{ k: 'blast', t: 0, pos: { ...at }, r, kind }]
  if (dig > 0) out.push({ k: 'terrain', t: 0, ...crater(w.terrain, at.x, at.z, r, dig) })
  else if (dig < 0) out.push({ k: 'terrain', t: 0, ...mound(w.terrain, at.x, at.z, r, -dig) })
  for (const tank of w.tanks) {
    if (!tank.alive) continue
    const dist = Math.hypot(tank.pos.x - at.x, tank.pos.y + 1 - at.y, tank.pos.z - at.z)
    if (dist < r) damage(tank, blastOn(w, tank, by, Math.round(dmg * (1 - dist / r))), by, 0, out)
  }
  if (wrecks) for (const b of [...(w.structs ?? [])]) {
    const gap = structGap(at, b), amount = gap < r ? Math.round(dmg * (1 - gap / r)) : 0
    if (amount <= 0) continue
    b.hp -= amount
    if (b.hp > 0) out.push({ k: 'struct', t: 0, id: b.id, hp: b.hp })
    else { out.push({ k: 'collapse', t: 0, id: b.id }); w.structs = w.structs!.filter(k => k !== b) }
  }
  out.push(...settleTanks(w, 0, by))
  return out
}

/** The burning cells that are left once everything within `r` of a place has been put out. */
export function doused(t: Terrain, cells: readonly number[], at: { x: number; z: number }, r: number): number[] {
  return cells.filter(c => Math.hypot((c % t.n) * t.cell - HALF - at.x, Math.floor(c / t.n) * t.cell - HALF - at.z) >= r)
}

/**
 * Where a Minelayer that landed here puts its mines: evenly round a ring, the first at this angle.
 * A place off the map or inside a building gets none.
 */
export function sowSpots(w: World, at: { x: number; z: number }, heading: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = []
  for (let i = 0; i < SOWN_MINES; i++) {
    const a = heading + (i * Math.PI * 2) / SOWN_MINES, x = r2(at.x + Math.cos(a) * SOWN_RING), z = r2(at.z + Math.sin(a) * SOWN_RING)
    if (!inBounds(x, z) || (w.structs ?? []).some(b => inStruct(b, { x, y: b.y, z }))) continue
    out.push({ x, z })
  }
  return out
}

/** True for a tank standing in a bog: it cannot drive until the bog is gone or something else moves it. */
export function bogged(w: World, tank: Tank): boolean {
  return (w.bogs ?? []).some(b => Math.hypot(tank.pos.x - b.x, tank.pos.z - b.z) < b.r)
}

/**
 * Slides a tank one unit along (dx,dz), a unit vector, as a Shunt's blast does. It stops where driving would: at the
 * map's edge, a building or another tank, and also at a bank too steep to be pushed up. Over an edge it keeps the
 * height it had, so the fall is charged when the tanks are next put back on the ground.
 */
function slideTank(w: World, tank: Tank, dx: number, dz: number): boolean {
  const x = tank.pos.x + dx, z = tank.pos.z + dz
  if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) return false
  if ((w.structs ?? []).some(b => inStruct(b, { x, y: b.y, z }, 1))) return false
  for (const o of w.tanks) {
    if (o === tank || !o.alive) continue
    const now = Math.hypot(o.pos.x - x, o.pos.z - z)
    if (now < TANK_RADIUS * 2 && now < Math.hypot(o.pos.x - tank.pos.x, o.pos.z - tank.pos.z)) return false
  }
  const ground = heightAt(w.terrain, x, z)
  if (ground - tank.pos.y > SHOVE_CLIMB) return false
  tank.pos = { x, y: ground >= tank.pos.y - SHOVE_LEDGE ? ground : tank.pos.y, z }
  tank.moved = true
  return true
}

/** Puts every living tank back on the ground: falls cost health unless a parachute is spent. */
export function settleTanks(w: World, t: number, by: string): SimEvent[] {
  const out: SimEvent[] = []
  for (const tank of w.tanks) {
    if (!tank.alive) continue
    const ground = heightAt(w.terrain, tank.pos.x, tank.pos.z)
    const drop = tank.pos.y - ground
    if (Math.abs(drop) < 0.02) continue
    tank.pos.y = ground
    const dmg = drop > FALL_FREE ? Math.round((drop - FALL_FREE) * FALL_DMG_PER_UNIT) : 0
    // a parachute is only spent on a fall worth saving it for
    const chute = tank.chutes > 0 && dmg >= gearEffect('chute', 'threshold', w.balance)
    if (chute) tank.chutes--
    out.push({ k: 'fall', t, tank: tank.id, to: { ...tank.pos }, chute })
    if (dmg > 0 && !chute) damage(tank, dmg, by, t, out)
  }
  return out
}

const r3 = (v: number) => Math.round(v * 1000) / 1000
/** What driving `dist` units costs in fuel, for this level of wide tracks. To three places, so a step of two is never a hair over two. */
export const driveCost = (dist: number, tracks = 0, balance?: Balance): number => r3(dist * FUEL_PER_UNIT * (1 - upgradeDef('tracks', balance).step * tracks))
/** The steepest ground a tank can drive onto, as rise over run: less in the wet, more on wide tracks. */
export const driveSlope = (w: Pick<World, 'wet'>, tracks = 0): number => MAX_SLOPE_DRIVE * (w.wet ? WET_GRIP : 1) + 0.15 * tracks

/**
 * Whether this tank may drive by (dx,dz) as things stand: it has the fuel, is in no bog, and the way is on the map,
 * clear of buildings and other tanks, and not too steep. Changes nothing; bots ask it before they ask to drive.
 */
export function canDrive(w: World, tank: Tank, dx: number, dz: number): boolean {
  if (typeof dx !== 'number' || typeof dz !== 'number') return false
  const dist = Math.hypot(dx, dz)
  // a step too short to see is no step
  if (!tank.alive || !Number.isFinite(dist) || dist < 0.01 || dist > 3) return false
  const tracks = tank.tracks ?? 0
  if (tank.fuel < driveCost(dist, tracks, w.balance) || bogged(w, tank)) return false
  const x = tank.pos.x + dx, z = tank.pos.z + dz
  if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) return false
  if ((w.structs ?? []).some(b => inStruct(b, { x, y: b.y, z }, 1))) return false
  if (Math.abs(heightAt(w.terrain, x, z) - tank.pos.y) / dist > driveSlope(w, tracks)) return false
  for (const o of w.tanks) {
    if (o === tank || !o.alive) continue
    const now = Math.hypot(o.pos.x - x, o.pos.z - z)
    if (now < TANK_RADIUS * 2 && now < Math.hypot(o.pos.x - tank.pos.x, o.pos.z - tank.pos.z)) return false
  }
  return true
}

/** Drives a tank by (dx,dz) if it has the fuel and the way is clear. */
export function driveTank(w: World, tankId: string, dx: number, dz: number): boolean {
  const tank = w.tanks.find(k => k.id === tankId)
  if (!tank || !canDrive(w, tank, dx, dz)) return false
  const x = tank.pos.x + dx, z = tank.pos.z + dz
  tank.pos = { x, y: heightAt(w.terrain, x, z), z }
  // rounded, so that thirty units of fuel are fifteen steps of two whichever way the tank is pointed
  tank.fuel = r3(tank.fuel - driveCost(Math.hypot(dx, dz), tank.tracks ?? 0, w.balance))
  tank.moved = true
  return true
}

interface Shell {
  id: number
  kind: ShellKind
  def: WeaponDef
  flight: Flight
  pos: Vec3
  vel: Vec3
  t0: number
  age: number
  steps: number
  pts: number[]
  bounces: number
  rolling: boolean
  rollTime: number
  /** the tank a mole is tunnelling toward */
  digging?: Tank
}

/** Whether a point is inside a building, with some slack. */
export function inStruct(b: Struct, p: Vec3, pad = 0): boolean {
  return Math.abs(p.x - b.x) <= b.w / 2 + pad && Math.abs(p.z - b.z) <= b.d / 2 + pad && p.y <= b.y + b.h + pad && p.y >= b.y - 3
}

/** Drags a shell toward a magnet: hardest right beside it, nothing beyond its reach. */
export function pull(pos: Vec3, vel: Vec3, mag: { x: number; y: number; z: number }, reach = 30): void {
  const dx = mag.x - pos.x, dy = mag.y - pos.y, dz = mag.z - pos.z, d = Math.hypot(dx, dy, dz)
  if (d >= reach || d < 0.5) return
  const a = (MAGNET_PULL * (1 - d / reach) * SIM_DT) / d
  vel.x += dx * a; vel.y += dy * a; vel.z += dz * a
}

/** How a shell flies, where it differs from a plain one. */
export interface Flight {
  /** how many times faster than a plain shell it leaves the barrel */
  speed: number
  /** how much of the pull of the ground it feels */
  gravity: number
  /** whether the wind pushes it */
  wind: boolean
  /** it loses all its sideways speed the moment it stops rising, and comes straight down from there */
  drop: boolean
}
const PLAIN: Flight = { speed: 1, gravity: 1, wind: true, drop: false }
/**
 * The shells that do not fly like a plain one, and how. Everything that flies a shell reads this through `flightOf`
 * and `fly`: the shot itself, the predicted landing, the bots' aiming and the player's aim guide. A new way of flying
 * goes here and into `fly`, and nowhere else.
 */
const FLIGHT: Partial<Record<ShellKind, Partial<Flight>>> = {
  lance: { speed: 2.2, gravity: 0.25, wind: false },
  dropshot: { drop: true },
}
/** the shells that come to rest where they land, with no blast */
const RESTS: ReadonlySet<ShellKind> = new Set(['smoke', 'magnet', 'mire', 'slowfuse', 'minelayer'])
export const flightOf = (kind: ShellKind): Flight => ({ ...PLAIN, ...FLIGHT[kind] })

/**
 * One step of a shell through the air: magnets, the pull of the ground and the wind change its speed, then it moves.
 * Returns true on the step in which a shell that drops stopped rising and lost its sideways speed.
 */
export function fly(f: Flight, pos: Vec3, vel: Vec3, gravity: number, wind: { x: number; z: number }, magnets: readonly { x: number; y: number; z: number }[] = []): boolean {
  const rising = vel.y > 0
  for (const mag of magnets) pull(pos, vel, mag)
  vel.y -= gravity * f.gravity * SIM_DT
  if (f.wind) {
    vel.x += wind.x * SIM_DT
    vel.z += wind.z * SIM_DT
  }
  // the wind and any magnet go on pushing it afterwards, so it need not land right under the top of its arc
  const dropped = f.drop && rising && vel.y <= 0
  if (dropped) { vel.x = 0; vel.z = 0 }
  pos.x += vel.x * SIM_DT
  pos.y += vel.y * SIM_DT
  pos.z += vel.z * SIM_DT
  return dropped
}

/**
 * Plays out one shot to the end and returns what happened, in time order.
 * Mutates the world (terrain, tank positions, health). All shells in the air
 * are stepped together so that events come out in true time order.
 */
export function resolveShot(w: World, shooterId: string, aim: Aim, rng: Rng): SimEvent[] {
  const out: SimEvent[] = []
  const shooter = w.tanks.find(k => k.id === shooterId)
  if (!shooter || !shooter.alive) return [{ k: 'miss', t: 0 }]
  shooter.heading = aim.heading
  shooter.elevation = aim.elevation
  shooter.power = aim.power
  shooter.weapon = aim.weapon

  const G = w.gravity ?? GRAVITY
  const def = weaponDef(aim.weapon, w.balance)
  const dir = aimDir(aim.heading, aim.elevation)
  const speed = (aim.power / 100) * MAX_SPEED * (shooter.barrel ?? 1) * flightOf(aim.weapon).speed
  let nextId = 0
  let t = 0
  let landed = false
  let shells: Shell[] = []
  const spawned: Shell[] = []

  const spawn = (kind: ShellKind, d: WeaponDef, pos: Vec3, vel: Vec3) => {
    spawned.push({ id: nextId++, kind, def: d, flight: flightOf(kind), pos: { ...pos }, vel: { ...vel }, t0: t, age: 0, steps: 0, pts: [r2(pos.x), r2(pos.y), r2(pos.z)], bounces: 0, rolling: false, rollTime: 0 })
  }
  const finish = (s: Shell) => {
    s.pts.push(r2(s.pos.x), r2(s.pos.y), r2(s.pos.z))
    out.push({ k: 'path', t: s.t0, id: s.id, kind: s.kind, dt: SIM_DT * PATH_EVERY, pts: s.pts })
  }

  /** What a blast of this shell at this place would do to a tank: nothing beyond its reach, the most at its middle. */
  const harm = (s: Shell, at: Vec3, tank: Tank, on: boolean): number => {
    const dist = Math.hypot(tank.pos.x - at.x, tank.pos.y + 1 - at.y, tank.pos.z - at.z)
    return dist < s.def.blast ? blastOn(w, tank, shooterId, Math.round(s.def.dmg * (1 - dist / s.def.blast) * (on ? DIRECT_DAMAGE : 1))) : 0
  }
  /** And to a building, measured from the blast to its nearest face. */
  const wreck = (s: Shell, at: Vec3, b: Struct): number => {
    const dist = structGap(at, b)
    return dist < s.def.blast ? Math.round(s.def.dmg * (1 - dist / s.def.blast)) : 0
  }
  const knock = (b: Struct, amount: number, when: number) => {
    if (amount <= 0) return
    b.hp -= amount
    if (b.hp > 0) out.push({ k: 'struct', t: when, id: b.id, hp: b.hp })
    else { out.push({ k: 'collapse', t: when, id: b.id }); w.structs = w.structs!.filter(k => k !== b) }
  }

  const explode = (s: Shell, at: Vec3, struck?: Tank) => {
    landed = true
    if (s.kind === 'furrow') { trench(s, at, struck); return }
    if (s.kind === 'sapper' || s.kind === 'patch') { relief(s, at); return }
    const d = s.def
    out.push({ k: 'blast', t, pos: { x: r2(at.x), y: r2(at.y), z: r2(at.z) }, r: d.blast, kind: s.kind })
    if (d.dig > 0) out.push({ k: 'terrain', t, ...crater(w.terrain, at.x, at.z, d.blast, d.dig) })
    else if (d.dig < 0) out.push({ k: 'terrain', t, ...mound(w.terrain, at.x, at.z, d.blast, -d.dig) })
    if (d.dmg > 0) {
      for (const tank of w.tanks) {
        if (!tank.alive) continue
        const on = tank === struck && s.kind !== 'frag'
        // only the Piercer's own blast passes a shield: a fall into its crater is stopped by one as any fall is
        damage(tank, harm(s, at, tank, on), shooterId, t, out, on, s.kind === 'piercer')
      }
    }
    if (d.dmg > 0) for (const b of [...(w.structs ?? [])]) knock(b, wreck(s, at, b), t)
    if (s.kind === 'ember') ignite(at)
    if (s.kind === 'napalm') strip(at, s.vel)
    // a fall from wherever a Shunt left a tank comes once it has slid there
    const slid = s.kind === 'shunt' && shove(s, at)
    out.push(...settleTanks(w, slid ? r2Time(t + SHOVE_SECS) : t, shooterId))
  }

  /**
   * A Shunt's push: every living tank in reach slides straight away from the blast, further the closer it stood. They
   * go a unit at a time and in turn, so one that is stopped does not hold up the rest. A tank right at the middle has
   * no way that is "away", and goes the way the shell was flying. True when anything moved.
   */
  const shove = (s: Shell, at: Vec3): boolean => {
    const sp = Math.hypot(s.vel.x, s.vel.z)
    const movers: { tank: Tank; dx: number; dz: number; left: number; moved: boolean }[] = []
    for (const tank of w.tanks) {
      if (!tank.alive) continue
      const dist = Math.hypot(tank.pos.x - at.x, tank.pos.y + 1 - at.y, tank.pos.z - at.z)
      const left = dist < s.def.blast ? Math.round(SHUNT_SLIDE * (1 - dist / s.def.blast)) : 0
      if (left <= 0) continue
      const dx = tank.pos.x - at.x, dz = tank.pos.z - at.z, flat = Math.hypot(dx, dz)
      if (flat > 0.01) movers.push({ tank, dx: dx / flat, dz: dz / flat, left, moved: false })
      else movers.push({ tank, dx: sp > 0.01 ? s.vel.x / sp : 1, dz: sp > 0.01 ? s.vel.z / sp : 0, left, moved: false })
    }
    for (let unit = 0; unit < SHUNT_SLIDE; unit++) for (const k of movers) {
      if (k.left <= 0) continue
      if (slideTank(w, k.tank, k.dx, k.dz)) { k.left--; k.moved = true } else k.left = 0
    }
    for (const k of movers) if (k.moved) out.push({ k: 'shove', t, tank: k.tank.id, to: { ...k.tank.pos } })
    return movers.some(k => k.moved)
  }

  /** A Sapper Charge or a Patch Round going off: no blast and no harm. What a Sapper clears is the match's to work out. */
  const relief = (s: Shell, at: Vec3) => {
    out.push({ k: 'drop', t, kind: s.kind as DropKind, pos: { x: r2(at.x), y: r2(at.y), z: r2(at.z) }, r: s.def.blast })
    if (s.kind !== 'patch') return
    for (const tank of w.tanks) {
      if (!tank.alive || Math.hypot(tank.pos.x - at.x, tank.pos.y + 1 - at.y, tank.pos.z - at.z) >= s.def.blast) continue
      const gain = Math.min(weaponEffect('patch', PATCH_POINTS, w.balance), (tank.max ?? (tank.decoy ? gearEffect('decoy', 'points', w.balance) : TANK_HP)) - tank.hp)
      if (gain <= 0) continue
      tank.hp += gain
      out.push({ k: 'mend', t, tank: tank.id, gain, hp: tank.hp })
    }
  }

  /** Fire floods from the impact cell into neighbours that are not uphill. */
  const ignite = (at: Vec3) => {
    const tr = w.terrain, n = tr.n
    const start = cellOf(tr, at.x, at.z)
    const cells = [start], seen = new Set([start])
    for (let i = 0; i < cells.length && cells.length < FIRE_CELLS; i++) {
      const c = cells[i], cx = c % n, cz = (c - cx) / n
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const x = cx + dx, z = cz + dz
        if (x < 0 || z < 0 || x >= n || z >= n) continue
        const j = z * n + x
        if (seen.has(j) || tr.h[j] > tr.h[c] + 0.2 || cells.length >= FIRE_CELLS) continue
        seen.add(j)
        cells.push(j)
      }
    }
    out.push({ k: 'fire', t, cells, dur: 1 })
    for (const tank of w.tanks) if (tank.alive && seen.has(cellOf(tr, tank.pos.x, tank.pos.z))) damage(tank, fireDamage(tank, weaponEffect(aim.weapon, FIRE_DAMAGE, w.balance), w.balance), shooterId, t, out)
  }

  /** A line of fire along the way the shell was going, starting just behind where it hit. It climbs any slope, and burns longer than a pool does. */
  const strip = (at: Vec3, vel: Vec3) => {
    const tr = w.terrain, sp = Math.hypot(vel.x, vel.z), ux = sp > 0.01 ? vel.x / sp : 1, uz = sp > 0.01 ? vel.z / sp : 0
    const cell = (2 * HALF) / (tr.n - 1), seen = new Set<number>()
    for (let i = -1; i <= 9; i++) {
      const x = at.x + ux * i * cell, z = at.z + uz * i * cell
      if (inBounds(x, z)) seen.add(cellOf(tr, x, z))
    }
    out.push({ k: 'fire', t, cells: [...seen], dur: NAPALM_BURN })
    for (const tank of w.tanks) if (tank.alive && seen.has(cellOf(tr, tank.pos.x, tank.pos.z))) damage(tank, fireDamage(tank, weaponEffect(aim.weapon, FIRE_DAMAGE, w.balance), w.balance), shooterId, t, out)
  }

  /**
   * A row of craters along the way the shell was going: the first where it hit, the rest a blast radius apart beyond
   * it and a moment after one another. Like the line of fire, the row hurts each tank and each building once only,
   * by whichever crater is worst for it.
   */
  const trench = (s: Shell, at: Vec3, struck?: Tank) => {
    const sp = Math.hypot(s.vel.x, s.vel.z), ux = sp > 0.01 ? s.vel.x / sp : 1, uz = sp > 0.01 ? s.vel.z / sp : 0
    const cuts: Vec3[] = [{ ...at }]
    for (let i = 1; i < FURROW_CUTS; i++) {
      const x = at.x + ux * i * s.def.blast, z = at.z + uz * i * s.def.blast
      if (inBounds(x, z)) cuts.push({ x, y: heightAt(w.terrain, x, z), z })
    }
    const worst = <T>(things: readonly T[], of: (c: Vec3, thing: T, first: boolean) => number) => things.map(thing => {
      let cut = 0, amount = 0
      cuts.forEach((c, i) => { const a = of(c, thing, i === 0); if (a > amount) { amount = a; cut = i } })
      return { thing, cut, amount }
    })
    const tanks = worst(w.tanks.filter(k => k.alive), (c, tank, first) => harm(s, c, tank, first && tank === struck))
    const structs = worst(w.structs ?? [], (c, b) => wreck(s, c, b))
    let when = t
    cuts.forEach((c, i) => {
      when = r2Time(t + i * 0.08)
      out.push({ k: 'blast', t: when, pos: { x: r2(c.x), y: r2(c.y), z: r2(c.z) }, r: s.def.blast, kind: s.kind })
      out.push({ k: 'terrain', t: when, ...(s.def.dig < 0 ? mound(w.terrain, c.x, c.z, s.def.blast, -s.def.dig) : crater(w.terrain, c.x, c.z, s.def.blast, s.def.dig)) })
      for (const k of tanks) if (k.cut === i) damage(k.thing, k.amount, shooterId, when, out, i === 0 && k.thing === struck)
      for (const k of structs) if (k.cut === i) knock(k.thing, k.amount, when)
    })
    out.push(...settleTanks(w, when, shooterId))
  }

  /**
   * Smoke, magnets and bogs do no harm: they stay where they land. So does a Slow Fuse, until its time comes, and a
   * Minelayer, which says which way it was flying so that its mines can be set out.
   */
  const settle = (s: Shell, at: Vec3) => {
    landed = true
    const pos = { x: r2(at.x), y: r2(heightAt(w.terrain, at.x, at.z)), z: r2(at.z) }
    if (s.kind === 'slowfuse') out.push({ k: 'drop', t, kind: s.kind, pos, r: s.def.blast })
    else if (s.kind === 'minelayer') out.push({ k: 'drop', t, kind: s.kind, pos, r: s.def.blast })
    else out.push({ k: 'field', t, kind: s.kind === 'mire' ? 'bog' : (s.kind as FieldKind), pos, r: s.def.blast })
  }

  const tankHit = (s: Shell, radius: number): Tank | null => {
    for (const tank of w.tanks) {
      if (!tank.alive) continue
      if (tank.id === shooterId && s.kind !== 'frag' && s.age < SHOOTER_SAFE_TIME) continue
      if (Math.hypot(tank.pos.x - s.pos.x, tank.pos.y + 1 - s.pos.y, tank.pos.z - s.pos.z) < radius) return tank
    }
    return null
  }

  /** Advances one shell by one step. Returns false when the shell is finished. */
  const step = (s: Shell): boolean => {
    s.age += SIM_DT
    s.steps++
    if (s.age > MAX_SIM_TIME) return false

    if (s.digging) {
      // under the ground, straight at the tank it picked
      const to = s.digging, dx = to.pos.x - s.pos.x, dz = to.pos.z - s.pos.z, d = Math.hypot(dx, dz)
      s.rollTime += SIM_DT
      if (d < MOLE_SPEED * SIM_DT + 0.5 && to.alive) { explode(s, { ...to.pos }); return false }
      if (!to.alive || s.rollTime > 3.5) { explode(s, { x: s.pos.x, y: heightAt(w.terrain, s.pos.x, s.pos.z), z: s.pos.z }); return false }
      s.pos.x += (dx / d) * MOLE_SPEED * SIM_DT
      s.pos.z += (dz / d) * MOLE_SPEED * SIM_DT
      s.pos.y = heightAt(w.terrain, s.pos.x, s.pos.z) - 0.6
      return true
    }
    if (s.rolling) {
      s.rollTime += SIM_DT
      const n = normalAt(w.terrain, s.pos.x, s.pos.z)
      s.vel.x = (s.vel.x + n.x * G * SIM_DT) * 0.985
      s.vel.z = (s.vel.z + n.z * G * SIM_DT) * 0.985
      s.pos.x += s.vel.x * SIM_DT
      s.pos.z += s.vel.z * SIM_DT
      if (!inBounds(s.pos.x, s.pos.z)) return false
      s.pos.y = heightAt(w.terrain, s.pos.x, s.pos.z) + 0.5
      if ((w.structs ?? []).some(b => inStruct(b, s.pos, 0.5))) { explode(s, s.pos); return false }
      const hit = tankHit(s, TANK_RADIUS + 0.5)
      const resting = s.rollTime > 0.4 && Math.hypot(s.vel.x, s.vel.z) < 1.5 && Math.hypot(n.x, n.z) < 0.08
      if (hit || resting || s.rollTime > 6) {
        explode(s, hit ? { x: hit.pos.x, y: hit.pos.y + 1, z: hit.pos.z } : { x: s.pos.x, y: s.pos.y - 0.5, z: s.pos.z })
        return false
      }
      return true
    }

    const wasRising = s.vel.y > 0
    if (s.kind === 'seeker' && s.vel.y < 0) {
      // on the way down it leans toward the nearest tank that is not its own
      let near: Tank | null = null, best = 45
      for (const k of w.tanks) {
        const d = Math.hypot(k.pos.x - s.pos.x, k.pos.z - s.pos.z)
        if (k.alive && k.id !== shooterId && d < best) { near = k; best = d }
      }
      if (near) {
        // the sideways speed that would bring it down on the tank, reached as fast as its fins allow
        const drop = Math.max(0, s.pos.y - near.pos.y - 1)
        const left = Math.max(0.15, (s.vel.y + Math.sqrt(s.vel.y * s.vel.y + 2 * G * drop)) / G)
        const ax = (near.pos.x - s.pos.x) / left - s.vel.x, az = (near.pos.z - s.pos.z) / left - s.vel.z
        const a = Math.hypot(ax, az), cap = 60 * SIM_DT
        const k = a > cap ? cap / a : 1
        s.vel.x += ax * k
        s.vel.z += az * k
      }
    }
    fly(s.flight, s.pos, s.vel, G, w.wind, w.magnets)

    if (!inBounds(s.pos.x, s.pos.z)) {
      // Off the map there is no ground: keep flying in case wind brings it back.
      return s.pos.y > -5 && Math.abs(s.pos.x) < HALF + 40 && Math.abs(s.pos.z) < HALF + 40
    }

    const ground = heightAt(w.terrain, s.pos.x, s.pos.z)

    if (s.kind === 'scatter' && wasRising && s.vel.y <= 0) {
      const sp = Math.hypot(s.vel.x, s.vel.z)
      const px = sp > 0.01 ? -s.vel.z / sp : 1, pz = sp > 0.01 ? s.vel.x / sp : 0
      for (let i = 0; i < SCATTER_PIECES; i++) {
        // the first fragment carries straight on; the rest are strung out short of it and beyond it, along the way the
        // shell was going and hardly to either side, so the five come down in a column that forgives a wrong power
        const along = i === 0 ? 1 : 1 + SCATTER_STEP * (i % 2 ? (i + 1) / 2 : -i / 2)
        const side = i === 0 ? 0 : rng.range(-SCATTER_SIDE, SCATTER_SIDE) * Math.max(sp, 8)
        spawn('frag', s.def, s.pos, { x: s.vel.x * along + px * side, y: s.vel.y, z: s.vel.z * along + pz * side })
      }
      return false
    }
    if (s.kind === 'airburst' && s.vel.y < 0 && s.pos.y - ground <= 25 && s.pos.y > ground) {
      // the fragments carry on the way the shell was going, so they come down around the spot it was aimed at
      const drop = Math.max(1, s.pos.y - ground)
      const fallTime = (s.vel.y + Math.sqrt(s.vel.y * s.vel.y + 2 * G * drop)) / G
      const ring = 7 / Math.max(0.3, fallTime)
      const turn = rng.range(0, Math.PI * 2)
      spawn('frag', s.def, s.pos, { ...s.vel })
      for (let i = 0; i < 6; i++) {
        const a = turn + (i * Math.PI) / 3
        spawn('frag', s.def, s.pos, { x: s.vel.x + Math.cos(a) * ring, y: s.vel.y, z: s.vel.z + Math.sin(a) * ring })
      }
      return false
    }

    if ((w.structs ?? []).some(b => inStruct(b, s.pos))) {
      if (RESTS.has(s.kind)) settle(s, s.pos)
      else explode(s, s.pos)
      return false
    }
    const direct = tankHit(s, TANK_RADIUS)
    if (direct && RESTS.has(s.kind)) { settle(s, direct.pos); return false }
    if (direct) {
      explode(s, { x: direct.pos.x, y: direct.pos.y + 1, z: direct.pos.z }, direct)
      return false
    }
    if (s.pos.y > ground) return true

    // touched the ground
    s.pos.y = ground
    if (s.kind === 'skipper' && s.bounces < 2) {
      const n = normalAt(w.terrain, s.pos.x, s.pos.z)
      const dot = s.vel.x * n.x + s.vel.y * n.y + s.vel.z * n.z
      const bounced = { x: (s.vel.x - 2 * dot * n.x) * 0.6, y: (s.vel.y - 2 * dot * n.y) * 0.6, z: (s.vel.z - 2 * dot * n.z) * 0.6 }
      if (dot < 0 && Math.hypot(bounced.x, bounced.y, bounced.z) > 3) {
        s.vel = bounced
        s.pos.y = ground + 0.05
        s.bounces++
        return true
      }
    }
    if (RESTS.has(s.kind)) { settle(s, s.pos); return false }
    if (s.kind === 'mole') {
      let near: Tank | undefined, best = MOLE_REACH
      for (const k of w.tanks) {
        const d = Math.hypot(k.pos.x - s.pos.x, k.pos.z - s.pos.z)
        if (k.alive && k.id !== shooterId && d < best) { near = k; best = d }
      }
      if (near) { s.digging = near; s.rollTime = 0; return true }
    }
    if (s.kind === 'roller') {
      s.rolling = true
      s.vel = { x: s.vel.x * 0.4, y: 0, z: s.vel.z * 0.4 }
      s.pos.y = ground + 0.5
      return true
    }
    explode(s, s.pos)
    return false
  }

  spawn(aim.weapon, def, muzzle(shooter), { x: dir.x * speed, y: dir.y * speed, z: dir.z * speed })
  if (aim.weapon === 'trident') {
    for (const off of [-TRIDENT_FAN, TRIDENT_FAN]) {
      const d = aimDir(aim.heading + off, aim.elevation)
      spawn('trident', def, muzzle(shooter), { x: d.x * speed, y: d.y * speed, z: d.z * speed })
    }
  }
  shells = spawned.splice(0)
  while (shells.length > 0) {
    t = r2Time(t + SIM_DT)
    const alive: Shell[] = []
    for (const s of shells) {
      if (step(s)) {
        if (s.steps % PATH_EVERY === 0) s.pts.push(r2(s.pos.x), r2(s.pos.y), r2(s.pos.z))
        alive.push(s)
      } else finish(s)
    }
    shells = alive.concat(spawned.splice(0))
  }
  if (!landed) out.push({ k: 'miss', t })
  // stable sort: paths carry their start time, everything else was pushed in time order
  return out.map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(p => p[0])
}

const r2Time = (t: number) => Math.round(t * 1e6) / 1e6

/**
 * A Spotting Round: one harmless shell on this aim, flying as the chosen shell does until the first thing it meets (the
 * ground, a building or a tank), where it does nothing at all. A shell that would split, bounce, roll or steer is shown
 * only as far as that first touch. Changes nothing in the world, and rolls no dice.
 */
export function spotShot(w: World, shooterId: string, aim: Aim): SimEvent[] {
  const shooter = w.tanks.find(k => k.id === shooterId)
  if (!shooter || !shooter.alive) return [{ k: 'miss', t: 0 }]
  const f = flightOf(aim.weapon), G = w.gravity ?? GRAVITY
  const p = muzzle({ ...shooter, heading: aim.heading, elevation: aim.elevation }), d = aimDir(aim.heading, aim.elevation)
  const sp = (aim.power / 100) * MAX_SPEED * (shooter.barrel ?? 1) * f.speed
  const v = { x: d.x * sp, y: d.y * sp, z: d.z * sp }
  const pts = [r2(p.x), r2(p.y), r2(p.z)]
  const path = (): SimEvent => ({ k: 'path', t: 0, id: 0, kind: 'spotting', dt: SIM_DT * PATH_EVERY, pts })
  let t = 0
  for (let i = 1; i <= MAX_SIM_TIME / SIM_DT; i++) {
    t = r2Time(i * SIM_DT)
    fly(f, p, v, G, w.wind, w.magnets)
    if (!inBounds(p.x, p.z)) {
      if (p.y < -5 || Math.abs(p.x) > HALF + 40 || Math.abs(p.z) > HALF + 40) break
    } else {
      const ground = heightAt(w.terrain, p.x, p.z)
      const onTank = w.tanks.some(k => k.alive && !(k.id === shooterId && i * SIM_DT < SHOOTER_SAFE_TIME) && Math.hypot(k.pos.x - p.x, k.pos.y + 1 - p.y, k.pos.z - p.z) < TANK_RADIUS)
      if (onTank || p.y <= ground || (w.structs ?? []).some(b => inStruct(b, p))) {
        const pos = { x: r2(p.x), y: r2(Math.max(p.y, ground)), z: r2(p.z) }
        pts.push(pos.x, pos.y, pos.z)
        return [path(), { k: 'spot', t, pos }]
      }
    }
    if (i % PATH_EVERY === 0) pts.push(r2(p.x), r2(p.y), r2(p.z))
  }
  pts.push(r2(p.x), r2(p.y), r2(p.z))
  return [path(), { k: 'miss', t }]
}

/** Where a plain shell would land for this aim, ignoring tanks. Used by bots and the aim guide. */
export function predictLanding(w: World, from: Tank, aim: Aim): Vec3 | null {
  const f = flightOf(aim.weapon), G = w.gravity ?? GRAVITY
  const saved = { heading: from.heading, elevation: from.elevation }
  from.heading = aim.heading; from.elevation = aim.elevation
  const p = muzzle(from)
  from.heading = saved.heading; from.elevation = saved.elevation
  const d = aimDir(aim.heading, aim.elevation)
  const sp = (aim.power / 100) * MAX_SPEED * (from.barrel ?? 1) * f.speed
  const v = { x: d.x * sp, y: d.y * sp, z: d.z * sp }
  for (let i = 0; i < MAX_SIM_TIME / SIM_DT; i++) {
    fly(f, p, v, G, w.wind, w.magnets)
    if (!inBounds(p.x, p.z)) {
      if (p.y < -5 || Math.abs(p.x) > HALF + 40 || Math.abs(p.z) > HALF + 40) return null
      continue
    }
    // a building in the way is where the shell ends up
    if ((w.structs ?? []).some(b => inStruct(b, p))) return p
    if (p.y <= heightAt(w.terrain, p.x, p.z)) return p
  }
  return null
}

