import { botProfile } from './botProfiles'
import { gearDef, gearEffect, gearInRange, tankDef, upgradeDef, weaponDef, type Balance } from './balance'
import { FOG_SIGHT, FUEL_PER_UNIT, FLARE_CLEAR, ELEV_MAX, ELEV_MIN, GRAVITY, HALF, MAX_SPEED, POWER_MAX, POWER_MIN, TANK_RADIUS, WATER_LEVEL } from './constants'
import { balanceOf, crateCap, priced, rulesOf, type Action, type Match } from './match'
import type { Rng } from './rng'
import { bogged, canDrive, cellOf, driveCost, flightOf, inStruct, predictLanding, type World } from './sim'
import { heightAt } from './terrain'
import type { Aim, ItemId, Player, SimEvent, Tank, UpgradeId, WeaponId } from './types'
import { TRIDENT_FAN, UPGRADES, UPGRADE_IDS, WEAPONS, WEAPON_IDS } from './weapons'

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** a bot fires no shell at anything nearer than this many of the shell's blast radii */
const SAFE_BLASTS = 1.5
/** when the best aim a bot can find still lands this far from its target, something is in the way */
const BLOCKED = 8

/** True when a spot stands above the ground a few steps round it: fire poured on it runs off downhill. */
export function onRise(w: World, at: { x: number; z: number }): boolean {
  const here = heightAt(w.terrain, at.x, at.z)
  const round = [[6, 0], [-6, 0], [0, 6], [0, -6]].map(([dx, dz]) => heightAt(w.terrain, at.x + dx, at.z + dz))
  return here - round.reduce((a, b) => a + b, 0) / round.length > 1
}

/** True when a target is near enough that a Trident's three shells, which part as they fly, all still come down on it. */
export const rowHolds = (range: number, balance?: Balance): boolean => range * TRIDENT_FAN < weaponDef('trident', balance).blast

/** Finds the aim that lands nearest a point, by dry-running the ballistics and correcting. */
function solve(w: World, me: Tank, at: { x: number; z: number }, weapon: WeaponId, elevations: number[]): { aim: Aim; miss: number } {
  const range = Math.hypot(at.x - me.pos.x, at.z - me.pos.z)
  const f = flightOf(weapon)
  const topSpeed = MAX_SPEED * (me.barrel ?? 1) * f.speed, g = (w.gravity ?? GRAVITY) * f.gravity
  const wanted = Math.atan2(at.z - me.pos.z, at.x - me.pos.x)
  let best: Aim = { heading: me.heading, elevation: 45, power: 50, weapon: 'slug' }, bestMiss = Infinity
  for (const elevation of elevations) {
    let heading = wanted
    // a shell that drops comes down under the top of its arc: half as far as a plain one thrown as hard
    let power = clamp((Math.sqrt((range * (f.drop ? 2 : 1) * g) / Math.sin((2 * elevation * Math.PI) / 180)) / topSpeed) * 100, POWER_MIN, POWER_MAX)
    for (let i = 0; i < 12; i++) {
      const aim: Aim = { heading, elevation, power, weapon }
      const land = predictLanding(w, me, aim)
      if (!land) { power = clamp(power * 0.8, POWER_MIN, POWER_MAX); continue }
      const miss = Math.hypot(land.x - at.x, land.z - at.z)
      if (miss < bestMiss) { bestMiss = miss; best = aim }
      if (miss < 1) break
      const reached = Math.hypot(land.x - me.pos.x, land.z - me.pos.z)
      power = clamp(power * Math.sqrt(range / Math.max(reached, 1)), POWER_MIN, POWER_MAX)
      heading += wrap(wanted - Math.atan2(land.z - me.pos.z, land.x - me.pos.x))
    }
  }
  return { aim: best, miss: bestMiss }
}

/** Spends the turn on cover when that is worth more than a shot: smoke over itself, or a magnet beside it to drag shells away. */
function cover(m: Match, w: World, me: Tank, smoke: boolean, magnet: boolean, profile: ReturnType<typeof botProfile>, rng: Rng): Aim | null {
  const near = (kind: 'smoke' | 'magnet') => (m.fields ?? []).some(f => f.kind === kind && Math.hypot(f.x - me.pos.x, f.z - me.pos.z) < f.r)
  const drop = (weapon: 'smoke' | 'magnet', far: number, slack: number): Aim | null => {
    const a = rng.range(0, Math.PI * 2)
    const { aim, miss } = solve(w, me, { x: me.pos.x + Math.cos(a) * far, z: me.pos.z + Math.sin(a) * far }, weapon, [75, 60, 45])
    return miss < slack ? aim : null
  }
  if (smoke && me.hp < profile.smokeHull && !near('smoke') && rng.next() < 0.5) return drop('smoke', 5, 4)
  if (magnet && me.hp < profile.magnetHull && !near('magnet') && rng.next() < 0.3) return drop('magnet', 16, 6)
  return null
}

/** the shells that are for a purpose of their own: none is ever picked as an ordinary shell to hurt someone with */
const KEPT: ReadonlySet<WeaponId> = new Set(['slug', 'mud', 'smoke', 'magnet', 'shunt', 'slowfuse', 'sapper', 'minelayer', 'mire', 'patch'])
/** a tank this close to a fall of more than `LEDGE_DROP` is worth shoving over it */
const LEDGE_NEAR = 10
const LEDGE_DROP = 8

/** What a bot means to do with one of the shells that are for a purpose: where to land it, and whether it is fired like a shot at a foe (blurred by skill) or placed with care. */
interface Trick { weapon: WeaponId; at: { x: number; z: number }; placed: boolean; /** how far off a placed shell may land and still be worth the shot */ slack: number; /** the foe it is meant for */ foe?: Tank }

/** The way from a tank to the nearest fall of more than `LEDGE_DROP` within `LEDGE_NEAR` of it, as a unit vector; null if there is none. */
function ledge(w: World, t: Tank): { x: number; z: number } | null {
  for (let far = 2; far <= LEDGE_NEAR; far += 2) for (let i = 0; i < 8; i++) {
    const dx = Math.cos((i * Math.PI) / 4), dz = Math.sin((i * Math.PI) / 4), x = t.pos.x + dx * far, z = t.pos.z + dz * far
    if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) continue
    if (t.pos.y - heightAt(w.terrain, x, z) > LEDGE_DROP) return { x: dx, z: dz }
  }
  return null
}

/**
 * A use for one of the shells that do something other than plain damage, if the bot holds one and the moment suits it:
 * a Sapper Charge to get out of trouble, a Patch Round for a hurt ally or for itself, a Shunt or mines against whoever
 * is scoring, a Mire on them or on anyone with fuel to drive on, a Slow Fuse under someone who has not stirred. Nothing
 * is rolled for a shell the bot does not hold, and a banned shell is not held, however it came into the kit.
 */
function trick(m: Match, w: World, p: Player, me: Tank, foes: Tank[], rng: Rng): Trick | null {
  const banned = rulesOf(m.config).banned
  const has = (id: WeaponId) => p.ammo[id] > 0 && !banned.includes(id)
  const side = (id: string) => (m.config.teams ? m.players.find(k => k.id === id)?.team : id)
  const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
  const toward = (from: { x: number; z: number }, to: { x: number; z: number }) => { const d = gap(from, to); return d > 0.01 ? { x: (to.x - from.x) / d, z: (to.z - from.z) / d } : null }
  const real = foes.filter(t => !t.decoy && !t.target)
  const onHill = (t: Tank) => !!m.hill && gap(t.pos, m.hill) <= m.hill.r
  const carrier = real.find(t => m.prize?.holder === t.id)

  if (has('sapper')) {
    // out of the fire it cannot drive out of; or the Slow Fuse it is still standing on; or a magnet it has no use for
    const stuck = me.fuel < FUEL_PER_UNIT * 2 || bogged(w, me)
    const cell = cellOf(w.terrain, me.pos.x, me.pos.z)
    // a Sapper Charge sets off its own side's mines like any others: it is not dropped where it would reach one
    const mined = (at: { x: number; z: number }) => (m.mines ?? []).some(k => side(k.by) === side(me.id) && gap(k, at) < weaponDef('sapper', w.balance).blast)
    const feet = { x: me.pos.x + 3, z: me.pos.z }
    if (stuck && m.fires.some(f => f.cells.includes(cell)) && !mined(feet)) return { weapon: 'sapper', at: feet, placed: true, slack: 8 }
    const fuse = (m.charges ?? []).find(c => gap(c, me.pos) < c.r)
    if (fuse) return { weapon: 'sapper', at: fuse, placed: true, slack: 8 }
    // only a magnet that is doing more for an enemy than for itself: one nearer to them is theirs to hide by, one nearer home is its own cover
    const magnet = me.hp >= 75 ? (m.fields ?? []).find(f => f.kind === 'magnet' && gap(f, me.pos) < 30 && real.some(t => gap(f, t.pos) < gap(f, me.pos)) && !mined(f)) : undefined
    if (magnet) return { weapon: 'sapper', at: magnet, placed: true, slack: 8 }
  }
  if (has('patch') && !real.some(t => t.hp < 30)) {
    const reach = weaponDef('patch', w.balance).blast
    // an ally who needs it, with no enemy near enough to share in it
    const hurt = m.config.teams ? w.tanks.find(t => t.alive && !t.decoy && t.id !== me.id && side(t.id) === side(me.id) && t.hp < 50 && !real.some(f => gap(f.pos, t.pos) < reach * 1.5)) : undefined
    if (hurt) return { weapon: 'patch', at: hurt.pos, placed: true, slack: reach * 0.6 }
    // or itself, down to half its hull, dropped just ahead of its own gun: again only with no enemy near enough to share
    if (me.hp < (me.max ?? 100) / 2 && !foes.some(f => gap(f.pos, me.pos) < reach * 2) && rng.next() < 0.6) {
      return { weapon: 'patch', at: { x: me.pos.x + Math.cos(me.heading) * 2, z: me.pos.z + Math.sin(me.heading) * 2 }, placed: true, slack: reach * 0.4 }
    }
  }
  if (has('shunt')) {
    const far = (t: Tank) => gap(t.pos, me.pos) >= weaponDef('shunt', w.balance).blast * SAFE_BLASTS
    // off the hill, away from home with the prize, or over an edge: the blast goes on the side they are to leave from
    const scorer = real.find(t => far(t) && (onHill(t) || t === carrier))
    if (scorer && rng.next() < 0.7) {
      const keep = scorer === carrier ? m.bases?.[scorer.id] : m.hill
      const d = (keep && toward(scorer.pos, keep)) ?? toward(scorer.pos, me.pos) ?? { x: 1, z: 0 }
      return { weapon: 'shunt', at: { x: scorer.pos.x + d.x * 2, z: scorer.pos.z + d.z * 2 }, placed: false, slack: 0, foe: scorer }
    }
    for (const t of real) {
      const d = far(t) ? ledge(w, t) : null
      if (d && rng.next() < 0.7) return { weapon: 'shunt', at: { x: t.pos.x - d.x * 2, z: t.pos.z - d.z * 2 }, placed: false, slack: 0, foe: t }
    }
  }
  if (has('mire')) {
    // whoever is carrying the prize home, or is about to drive onto the hill
    const beside = m.hill ? real.find(t => !onHill(t) && gap(t.pos, m.hill!) <= m.hill!.r + 25 && t.fuel >= FUEL_PER_UNIT * 2) : undefined
    const clear = (t: Tank) => !bogged(w, t) && gap(t.pos, me.pos) > weaponDef('mire', w.balance).blast + 3
    const held = [carrier, beside].find(t => t && clear(t))
    if (held && rng.next() < 0.6) return { weapon: 'mire', at: held.pos, placed: false, slack: 0, foe: held }
    // or, in any kind of match, someone who has been driving about and has the fuel to go on doing it
    const rover = real.filter(t => t.moved && t.fuel >= FUEL_PER_UNIT * 4 && clear(t))
    if (rover.length && rng.next() < 0.5) {
      const t = rover.reduce((a, b) => (gap(b.pos, me.pos) < gap(a.pos, me.pos) ? b : a))
      return { weapon: 'mire', at: t.pos, placed: false, slack: 0, foe: t }
    }
  }
  if (has('minelayer')) {
    // on the ground everyone has to come to; never in a plain match, where there is no such ground
    const spot = m.hill ?? (m.prize && m.prize.holder === null ? m.prize : null)
    const mined = spot && (m.mines ?? []).some(k => side(k.by) === side(me.id) && gap(k, spot) < 10)
    if (spot && !mined && rng.next() < 0.5) return { weapon: 'minelayer', at: spot, placed: true, slack: 6 }
  }
  if (has('slowfuse')) {
    // under someone who has stayed where they started, and is not so nearly finished that a plain shell would do
    const still = real.filter(t => !t.moved && t.hp + t.shield > 30 && gap(t.pos, me.pos) >= weaponDef('slowfuse', w.balance).blast * SAFE_BLASTS)
    if (still.length && rng.next() < 0.4) {
      const t = still.reduce((a, b) => (gap(b.pos, me.pos) < gap(a.pos, me.pos) ? b : a))
      return { weapon: 'slowfuse', at: t.pos, placed: false, slack: 0, foe: t }
    }
  }
  return null
}

/** Picks a target and solves for an aim by dry-running the ballistics, then blurs it by skill. */
export function botAim(m: Match, botId: string, rng: Rng): Aim {
  const w = m.world!
  const p = m.players.find(k => k.id === botId)!
  const me = w.tanks.find(t => t.id === botId)!
  const skill = p.bot || 3
  const profile = botProfile(skill, balanceOf(m.config)?.bots)
  const side = (id: string) => (m.config.teams ? m.players.find(k => k.id === id)?.team : id)
  // never its own side, nor a dummy that its own side set up
  const foes = w.tanks.filter(t => t.alive && (t.decoy ?? t.id) !== botId && side(t.decoy ?? t.id) !== side(botId))
  const fallback: Aim = { heading: me.heading, elevation: 45, power: 50, weapon: 'slug' }
  if (foes.length === 0) return fallback

  const dist = (t: { pos: { x: number; z: number } }) => Math.hypot(t.pos.x - me.pos.x, t.pos.z - me.pos.z)
  // near and weakened tanks are preferred, with enough chance in it that bots do not all gang up on one
  // whoever is about to score matters most: the one carrying the prize, or standing on the hill
  const scoring = (t: { id: string; decoy?: string; pos: { x: number; z: number } }) =>
    !t.decoy && (m.prize?.holder === t.id || (!!m.hill && Math.hypot(t.pos.x - m.hill.x, t.pos.z - m.hill.z) <= m.hill.r))
  const scored = foes.map(t => ({ t, s: dist(t) * (0.6 + (0.4 * (t.hp + t.shield)) / 100) * rng.range(0.8, 1.2) * (scoring(t) ? 0.2 : 1) }))
  let target: { pos: { x: number; y: number; z: number }; hp: number; shield: number } = scored.reduce((a, b) => (b.s < a.s ? b : a)).t
  // a crate is worth a shot now and then, when nobody is close to finished
  if (skill >= 2 && m.crates?.length && rng.next() < 0.25 && target.hp + target.shield > 40) {
    const c = m.crates.reduce((a, b) => (dist({ pos: b }) < dist({ pos: a }) ? b : a))
    target = { pos: { x: c.x, y: heightAt(w.terrain, c.x, c.z), z: c.z }, hp: 0, shield: 0 }
  }
  const range = dist(target)
  // a banned shell is never tried, however it came into the kit: the rules would only refuse the shot
  const banned = rulesOf(m.config).banned
  const holds = (id: WeaponId) => p.ammo[id] > 0 && !banned.includes(id)

  // cover first, unless someone is close to finished
  const canDefend = !foes.some(t => !t.decoy && t.hp + t.shield <= 30)
  if (canDefend && (holds('smoke') || holds('magnet'))) {
    const hide = cover(m, w, me, holds('smoke'), holds('magnet'), profile, rng)
    if (hide) return hide
  }
  // or a wall of mud thrown up on the way to whoever is nearest, when hurt and they are not close to finished
  if (canDefend && holds('mud') && me.hp < profile.mudHull && rng.next() < 0.35) {
    const near = foes.reduce((a, b) => (dist(b) < dist(a) ? b : a)), gap = dist(near)
    if (gap > 30) {
      const far = 15, at = { x: me.pos.x + ((near.pos.x - me.pos.x) / gap) * far, z: me.pos.z + ((near.pos.z - me.pos.z) / gap) * far }
      const wall = solve(w, me, at, 'mud', [75, 65, 55])
      if (wall.miss < 5) return wall.aim
    }
  }

  const elevations = skill === 1 ? [45] : skill === 2 ? [70, 55, 40, 30] : [70, 60, 50, 40, 30]
  let weapon: WeaponId = 'slug'
  let found: { aim: Aim; miss: number } | null = null
  // one of the shells that are for a purpose, when the moment suits it
  const plan = profile.tactics ? trick(m, w, p, me, foes, rng) : null
  if (plan) {
    const got = solve(w, me, plan.at, plan.weapon, plan.placed ? [75, 60, 45, 30] : elevations)
    // a shell that is placed is fired as it was worked out; one meant for a foe is a shot like any other
    if (plan.placed && got.miss < plan.slack) return got.aim
    if (!plan.placed && got.miss < BLOCKED) {
      weapon = plan.weapon
      found = got
      target = { pos: { x: plan.at.x, y: heightAt(w.terrain, plan.at.x, plan.at.z), z: plan.at.z }, hp: plan.foe?.hp ?? 0, shield: plan.foe?.shield ?? 0 }
    }
  }

  // the shells that do no harm, or are for something else, are never fired at anyone for the damage; and nothing is fired so near that its own blast would reach home
  const owned = WEAPON_IDS.filter(id => !KEPT.has(id) && holds(id) && range >= weaponDef(id, w.balance).blast * SAFE_BLASTS)
  const toughness = target.hp + target.shield
  const settled = found !== null
  // a shield worth going through is gone through
  if (!settled && profile.piercerShield >= 0 && target.shield >= profile.piercerShield && owned.includes('piercer')) weapon = 'piercer'
  else if (!settled && owned.length > 0 && toughness > profile.shellHull && rng.next() < profile.shellChance / 100) {
    // the big shells are kept for targets that can take them
    const pricey = owned.reduce((a, b) => (weaponDef(b, w.balance).price > weaponDef(a, w.balance).price ? b : a))
    const modest = owned.filter(id => weaponDef(id, w.balance).price < 1000)
    weapon = profile.premiumChance > 0 && toughness > profile.premiumHull && rng.next() < profile.premiumChance / 100 ? pricey : modest.length ? modest[rng.int(0, modest.length - 1)] : 'slug'
  }
  // of the two fires, the pool is for a foe in a hollow or on the flat, and the strip for one on a rise, where a pool would run away from them
  if (!settled && skill >= 2 && (weapon === 'ember' || weapon === 'napalm') && owned.includes('ember') && owned.includes('napalm')) weapon = onRise(w, target.pos) ? 'napalm' : 'ember'
  // of the two that spread, the row is for a foe near enough to take all three of its shells, and the column for one further off, where the range is the harder thing to judge
  if (!settled && skill >= 2 && (weapon === 'scatter' || weapon === 'trident') && owned.includes('scatter') && owned.includes('trident')) weapon = rowHolds(range, w.balance) ? 'trident' : 'scatter'

  found ??= solve(w, me, target.pos, weapon, elevations)
  if (!settled && found.miss > BLOCKED) {
    // nothing gets there, so there is ground in the way: a Furrow cuts into it. Failing that, a shell that drops
    // is not thrown away on a place it cannot reach
    const instead: WeaponId | null = profile.tactics && weapon !== 'furrow' && owned.includes('furrow') ? 'furrow' : flightOf(weapon).drop ? 'slug' : null
    if (instead) { weapon = instead; found = solve(w, me, target.pos, weapon, elevations) }
  }
  const best = found.aim
  // far things are hard to judge in fog
  const murky = m.weather === 'fog' && dist(target) > FOG_SIGHT
  // a target in smoke is a guess
  const hidden = (m.fields ?? []).some(f => f.kind === 'smoke' && Math.hypot(f.x - target.pos.x, f.z - target.pos.z) < f.r)
  const remaining = 1 - profile.improvement / 100
  const spread = Math.max(profile.minError, profile.initialError * remaining ** (me.shots ?? 0)) / 100
  const e = spread * (hidden ? 3 : 1) * (murky ? 1.8 : 1) + (hidden ? 0.03 : 0) + (murky ? 0.01 : 0)
  return {
    weapon,
    elevation: clamp(best.elevation, ELEV_MIN, ELEV_MAX),
    power: clamp(best.power * (1 + rng.range(-e, e)), POWER_MIN, POWER_MAX),
    heading: wrap(best.heading + rng.range(-e, e) * 0.5),
  }
}

/**
 * A piece of gear worth using before this shot, if the bot holds one: still a strong wind, jump clear when
 * nearly dead or about to drown, raise a shield or smoke once hurt, set up a decoy, call a crate down when none is
 * near, and mine the ground when an enemy is close. Never a Spotting Round: a bot ranges in by its own shots.
 */
export function botGear(m: Match, botId: string, rng: Rng): Extract<Action, { a: 'use' }> | null {
  const w = m.world, p = m.players.find(k => k.id === botId), me = w?.tanks.find(t => t.id === botId)
  if (!w || !p || !me || !me.alive) return null
  const has = (id: 'teleport' | 'calm' | 'decoy' | 'mine' | 'flare' | 'discharger' | 'cell') => (p.items[id] ?? 0) > 0
  const side = (id: string) => (m.config.teams ? m.players.find(k => k.id === id)?.team : id)
  const foes = w.tanks.filter(t => t.alive && !t.decoy && side(t.id) !== side(botId))
  const water = w.water ?? WATER_LEVEL
  const balance = balanceOf(m.config)
  const profile = botProfile(p.bot || 3, balance?.bots)
  const open = (x: number, z: number) =>
    Math.abs(x) < HALF - 8 && Math.abs(z) < HALF - 8 && heightAt(w.terrain, x, z) > water + 2 &&
    // the rules put nothing down in a building, or right against one
    !(w.structs ?? []).some(b => inStruct(b, { x, y: b.y, z }, 2)) &&
    !w.tanks.some(t => t.alive && t.id !== botId && Math.hypot(t.pos.x - x, t.pos.z - z) < TANK_RADIUS * 3)
  const nearest = (x: number, z: number) => foes.reduce((d, t) => Math.min(d, Math.hypot(t.pos.x - x, t.pos.z - z)), Infinity)

  if (has('teleport') && profile.teleportHull > 0 && (me.hp < profile.teleportHull || me.pos.y < water + 1.2)) {
    // the best of a handful of tries: dry, high and far from everyone who is shooting
    let best: { x: number; z: number; s: number } | null = null
    for (let i = 0; i < 24; i++) {
      const x = rng.range(-HALF + 14, HALF - 14), z = rng.range(-HALF + 14, HALF - 14)
      if (!open(x, z) || !gearInRange('teleport', me.pos, Math.round(x), Math.round(z), balance)) continue
      const s = Math.min(nearest(x, z), 140) + heightAt(w.terrain, x, z) * 0.5
      if (!best || s > best.s) best = { x, z, s }
    }
    if (best && nearest(best.x, best.z) > 60) return { a: 'use', item: 'teleport', x: Math.round(best.x), z: Math.round(best.z) }
  }
  if (has('cell') && me.shield <= 0 && me.hp < profile.cellHull) return { a: 'use', item: 'cell' }
  if (has('discharger') && me.hp < profile.smokeGearHull && !(m.fields ?? []).some(f => f.kind === 'smoke' && Math.hypot(f.x - me.pos.x, f.z - me.pos.z) < f.r)) return { a: 'use', item: 'discharger' }
  if (has('calm') && profile.calmWind >= 0 && Math.hypot(w.wind.x, w.wind.z) > profile.calmWind) return { a: 'use', item: 'calm' }
  if (has('decoy') && me.hp < profile.decoyHull && !w.tanks.some(t => t.alive && t.decoy === botId)) {
    const range = gearEffect('decoy', 'range', balance)
    for (let i = 0; i < 12; i++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(Math.min(10, range / 2), Math.max(range / 2, range - 10))
      const x = me.pos.x + Math.cos(a) * r, z = me.pos.z + Math.sin(a) * r
      if (open(x, z)) return { a: 'use', item: 'decoy', x: Math.round(x), z: Math.round(z) }
    }
  }
  if (has('flare') && profile.flareDistance >= 0 && (m.crates?.length ?? 0) < crateCap(m.config) && !(m.crates ?? []).some(c => Math.hypot(c.x - me.pos.x, c.z - me.pos.z) < profile.flareDistance)) {
    // somewhere it can be shot at without the blast reaching home
    const range = gearEffect('flare', 'range', balance)
    for (let i = 0; i < 12; i++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(Math.min(18, range / 2), Math.max(range / 2, range - 6))
      const x = Math.round(me.pos.x + Math.cos(a) * r), z = Math.round(me.pos.z + Math.sin(a) * r)
      if (open(x, z) && !(m.crates ?? []).some(c => Math.hypot(c.x - x, c.z - z) < FLARE_CLEAR)) return { a: 'use', item: 'flare', x, z }
    }
  }
  if (has('mine') && nearest(me.pos.x, me.pos.z) < profile.mineDistance && !(m.mines ?? []).some(k => Math.hypot(k.x - me.pos.x, k.z - me.pos.z) < 3)) return { a: 'use', item: 'mine' }
  return null
}

/** One step of driving for a bot with fuel whose feet are nearly wet: toward the highest ground it can reach. */
export function botDrive(m: Match, botId: string): Extract<Action, { a: 'drive' }> | null {
  const w = m.world, me = w?.tanks.find(t => t.id === botId)
  // nothing drives out of a bog, so it is not tried
  if (!w || !me || !me.alive || me.fuel < driveCost(2, me.tracks, w.balance) || bogged(w, me)) return null
  const ringed = (x: number, z: number) => (m.charges ?? []).find(c => Math.hypot(c.x - x, c.z - z) < c.r + 1)
  // only the better bots know to get off a Slow Fuse, so only they keep off one
  const wary = (m.players.find(k => k.id === botId)?.bot ?? 0) >= 2
  const fuse = wary ? ringed(me.pos.x, me.pos.z) : undefined
  if (fuse) {
    // standing on a Slow Fuse: out of its ring by whichever step it can take that opens the most ground
    let pick: { dx: number; dz: number; d: number } | null = null
    for (let i = 0; i < 8; i++) {
      const dx = Math.cos((i * Math.PI) / 4) * 2, dz = Math.sin((i * Math.PI) / 4) * 2
      const x = me.pos.x + dx, z = me.pos.z + dz, y = heightAt(w.terrain, x, z), d = Math.hypot(x - fuse.x, z - fuse.z)
      // only a step the rules will take: the wet, wide tracks, buildings and other tanks all count
      if (y < (w.water ?? WATER_LEVEL) + 0.5 || !canDrive(w, me, dx, dz)) continue
      if (d > Math.hypot(me.pos.x - fuse.x, me.pos.z - fuse.z) + 0.5 && (!pick || d > pick.d)) pick = { dx, dz, d }
    }
    return pick && { a: 'drive', dx: pick.dx, dz: pick.dz }
  }
  const wet = me.pos.y <= (w.water ?? WATER_LEVEL) + 2.5
  // somewhere worth driving to: the hill, the prize, or home with the prize
  const base = m.bases?.[botId]
  const goal = m.prize
    ? m.prize.holder === botId ? base && { ...base, r: 6 } : m.prize.holder === null ? { x: m.prize.x, z: m.prize.z, r: 5 } : null
    : m.hill
  const hill = goal && Math.hypot(me.pos.x - goal.x, me.pos.z - goal.z) > goal.r - 4 ? goal : null
  if (!wet && !hill) return null
  if (!wet && hill) {
    // toward the hill, by whichever step it can take that closes the most ground
    let pick: { dx: number; dz: number; d: number } | null = null
    const now = Math.hypot(me.pos.x - hill.x, me.pos.z - hill.z)
    for (let i = 0; i < 8; i++) {
      const dx = Math.cos((i * Math.PI) / 4) * 2, dz = Math.sin((i * Math.PI) / 4) * 2
      const x = me.pos.x + dx, z = me.pos.z + dz, y = heightAt(w.terrain, x, z), d = Math.hypot(x - hill.x, z - hill.z)
      // only a step the rules will take: the wet, wide tracks, buildings and other tanks all count
      if (y < (w.water ?? WATER_LEVEL) + 0.5 || !canDrive(w, me, dx, dz)) continue
      // not onto a Slow Fuse, which it would only have to drive off again
      if (ringed(x, z)) continue
      if (d < now - 0.5 && (!pick || d < pick.d)) pick = { dx, dz, d }
    }
    return pick && { a: 'drive', dx: pick.dx, dz: pick.dz }
  }
  let best: { dx: number; dz: number; y: number } | null = null
  for (let i = 0; i < 8; i++) {
    const dx = Math.cos((i * Math.PI) / 4) * 2, dz = Math.sin((i * Math.PI) / 4) * 2
    const x = me.pos.x + dx, z = me.pos.z + dz
    if (!canDrive(w, me, dx, dz)) continue
    // not up into a Slow Fuse's ring, which the next step would only drive it out of again
    if (wary && ringed(x, z)) continue
    const y = heightAt(w.terrain, x, z)
    if (y > me.pos.y + 0.05 && (!best || y > best.y)) best = { dx, dz, y }
  }
  return best && { a: 'drive', dx: best.dx, dz: best.dz }
}

/** What a bot buys between rounds: protection first, then firepower while the money lasts. */
export function botShop(m: Match, botId: string): (WeaponId | ItemId | UpgradeId)[] {
  const p = m.players.find(k => k.id === botId)
  if (!p?.bot) return []
  let money = p.money
  const balance = balanceOf(m.config)
  const profile = botProfile(p.bot, balance?.bots)
  if (!profile.budget) return []
  let budget = Math.floor(money * profile.budget / 100)
  const list: (WeaponId | ItemId | UpgradeId)[] = []
  const levels = { ...p.upgrades }
  const banned: readonly string[] = rulesOf(m.config).banned
  const buy = (id: WeaponId | ItemId | UpgradeId) => {
    // the shop would not sell it, and the money is for something it will
    if (banned.includes(id) || (!profile.buyShells && Object.hasOwn(WEAPONS, id))) return false
    const up = id in UPGRADES ? upgradeDef(id as UpgradeId, balance) : null
    if (up && (levels[up.id] ?? 0) >= up.prices.length) return false
    const price = priced(m.config, up ? up.prices[levels[up.id] ?? 0] : id in WEAPONS ? weaponDef(id as WeaponId, balance).price : gearDef(id as ItemId, balance).price)
    if (price > money || price > budget) return false
    if (up) levels[up.id] = (levels[up.id] ?? 0) + 1
    money -= price
    budget -= price
    list.push(id)
    return true
  }
  if (profile.buyShields && p.items.shield === 0) buy('shield')
  if (p.items.chute === 0) buy('chute')
  if (profile.repairCash >= 0 && p.items.repair === 0 && money > profile.repairCash) buy('repair')
  // a little gear, chosen by which bot it is, so they do not all carry the same things
  const quirk = (m.round * 3 + botId.charCodeAt(botId.length - 1)) % 4
  // one upgrade a round when there is money to spare: each bot favours a different one
  if (profile.upgradeCash >= 0 && money > profile.upgradeCash) {
    // tracks are for the modes with driving in them, and a capacitor for those who carry a shield
    // a mine detector is no use to a bot, which is told nothing of mines it did not lay
    const useful = UPGRADE_IDS.filter(id => id !== 'detector' && (id !== 'loader' || !(m.config.rules?.banned ?? []).includes('heavy')) && (id !== 'tracks' || m.config.mode === 'hill' || m.config.mode === 'flag') && (levels[id] ?? 0) < UPGRADES[id].prices.length)
    if (useful.length) buy(useful[(m.round + botId.charCodeAt(botId.length - 1)) % useful.length])
  }
  // a little fuel now and then, for getting clear of the rising sea
  if (p.bot >= 2 && money > 1200 && (p.items.fuel ?? 0) === 0 && quirk % 2 === 0) buy('fuel')
  if (profile.gearCash >= 0 && money > profile.gearCash) buy((['mine', 'decoy', 'calm', 'teleport'] as const)[quirk])
  // and one of the newer pieces, turn about: a flare only where crates fall, a discharger only where smoke is allowed
  if (profile.gearCash >= 0 && money > profile.gearCash) {
    const extra = (['cell', 'discharger', 'flare'] as const)[(m.round + botId.charCodeAt(botId.length - 1)) % 3]
    const barred = (extra === 'flare' && crateCap(m.config) === 0) || (extra === 'discharger' && rulesOf(m.config).banned.includes('smoke'))
    if (!barred && (p.items[extra] ?? 0) === 0) buy(extra)
  }
  // whoever is last on the table is the likeliest to be knocked out, and insures against it
  if (p.bot >= 2 && money > 900 && (p.items.insurance ?? 0) === 0 && m.players.length > 1 && m.players.every(k => k === p || k.score >= p.score) && m.players.some(k => k.score > p.score)) buy('insurance')
  if (p.bot === 3 && money > 2600 && (p.items.teleport ?? 0) === 0) buy('teleport')
  // something to hide behind, every other round or so
  if (p.bot >= 2 && money > 1500 && quirk % 2 === 1) {
    const guard = quirk === 1 ? 'smoke' : 'magnet'
    if (p.ammo[guard] === 0) buy(guard)
  }
  // and mud for a wall, in the rounds between
  if (p.bot >= 2 && money > 1200 && quirk % 2 === 0 && p.ammo.mud === 0) buy('mud')
  // and one of the shells that are for a purpose, each bot leaning to a different one; mines only where there is ground
  // everyone must come to, and bogs there or where an enemy's tank comes with fuel to drive on. A Patch Round is for
  // an ally or for itself, so it is for any match
  if (p.bot >= 2 && money > 1300) {
    const scoring = m.config.mode === 'hill' || m.config.mode === 'flag'
    const side = (k: Player) => (m.config.teams ? k.team : k.id)
    const drivers = m.players.some(k => side(k) !== side(p) && tankDef(k.body, balance).fuel > 0)
    const tricks: WeaponId[] = ['slowfuse', 'shunt', 'sapper', 'patch', ...(scoring ? (['minelayer'] as const) : []), ...(scoring || drivers ? (['mire'] as const) : [])]
    const pick = tricks[(m.round + botId.charCodeAt(botId.length - 1)) % tricks.length]
    if (p.ammo[pick] === 0) buy(pick)
  }
  // the wish list below is gone through from a different place each round and buys every cheap thing on the way, so
  // the money is all but never there when it comes to a Breaker: a bot with plenty buys one first, every third round
  if (p.bot >= 2 && money > 2200 && p.ammo.breaker === 0 && (m.round + botId.charCodeAt(botId.length - 1)) % 3 === 0) buy('breaker')
  const wish: WeaponId[] = ['sunfall', 'heavy', 'quake', 'scatter', 'skipper', 'airburst', 'roller', 'seeker', 'burrower', 'mole', 'lance', 'trident', 'napalm', 'ember', 'heavy', 'breaker', 'piercer', 'dropshot', 'furrow']
  const offset = (m.round + botId.length + botId.charCodeAt(botId.length - 1)) % wish.length
  for (let i = 0; i < wish.length; i++) {
    const id = wish[(i + offset) % wish.length]
    if (id === 'sunfall' && (profile.sunfallCash < 0 || money < profile.sunfallCash)) continue
    buy(id)
  }
  return list
}

const BRAGS = ['Got you.', 'Right on the nose.', 'That is how it is done.', 'Next.', 'Read the wind, friend.']
const CONCEDES = ['Good shot.', 'Ouch. Well aimed.', 'I will remember that.', 'Fair enough.', 'Lucky wind.']

/** A line of chat from a bot after a shot: a boast when it knocks a tank out, a nod when a player knocks it out. */
export function botBanter(m: Match, events: SimEvent[], rng: Rng): { from: string; name: string; text: string } | null {
  const bot = (id?: string) => m.players.find(p => p.id === id && p.bot)
  for (const e of events) {
    if (e.k !== 'death' || e.tank === e.by) continue
    const winner = bot(e.by), loser = bot(e.tank)
    // a kill on a dummy or on the bot's own side is nothing to boast about
    if (winner && m.players.some(p => p.id === e.tank) && !(m.config.teams && m.players.find(p => p.id === e.tank)?.team === winner.team)) {
      return { from: winner.id, name: winner.name, text: BRAGS[rng.int(0, BRAGS.length - 1)] }
    }
    if (loser && m.players.some(p => p.id === e.by && !p.bot)) return { from: loser.id, name: loser.name, text: CONCEDES[rng.int(0, CONCEDES.length - 1)] }
  }
  return null
}
