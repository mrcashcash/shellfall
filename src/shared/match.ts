import { CHECK_MS, FILL_SKILL, FILL_WAIT, SEAT_GRACE, modeOfDay, queueOf, startTime } from './queue'
import { MAPS } from './maps'
import { MODES, type Mode } from './modes'
import { balanceTeams } from './fair'
import { BEGINNER } from './quick'
import { cleanWar, warSide, type ClubWar } from './clubs'
import { decodeMap } from './custommap'
import { dailySeed, dailySetup, dayOf, isDay, isWeek, weekKey } from './daily'
import {
  CRATES_PER_ROUND, CRATE_CASH, CRATE_CHANCE, CRATE_MAX, CRATE_REACH, CRATE_SCORE, WATER_LEVEL, HALF,
  IDLE_TURN_SECS, CAPTURE_REACH, PRIZE_REACH, RANGE_SHOTS, RANGE_TARGETS, HILL_FUEL, HILL_RADIUS, BOLT_DAMAGE, BOLT_EVERY, BOLT_RADIUS, MAGNET_ROUNDS, SMOKE_ROUNDS, BOG_ROUNDS, SEAT_HOLD_MS, FLARE_CLEAR, DROWN_DAMAGE, MINE_BLAST, MINE_DAMAGE, MINE_TRIGGER, SEA_RISE, SUDDEN_DEATH_CYCLES, TANK_RADIUS, WIND_SWING,
  ELEV_MAX, ELEV_MIN, MAX_PLAYERS, POWER_MAX, POWER_MIN, SELF_DMG_PENALTY, SPAWN_MAX, SPAWN_MIN, START_MONEY,
  TANK_HP,
} from './constants'
import { FINISHERS, FINISH_SECS, isFinisher, type Finish, type FinisherId } from './finish'
import { makeRng } from './rng'
import { UNAIMED, emptyShooting, noteShot, type Shot } from './shooting'
import { blastAt, bogged, cellOf, doused, driveTank, fireDamage, hurt, inStruct, resolveShot, settleTanks, sowSpots, spotShot, type World } from './sim'
import { crater, flatten, generateTerrain, heightAt, mound, normalAt } from './terrain'
import type { Aim, Charge, Crate, Field, GearId, ItemId, MapId, Mine, Pickup, Player, SimEvent, Struct, Tank, UpgradeId, Vec3, Weather, WeaponId } from './types'
import { CASH_CHOICES, MAX_BANK } from './account'
import { dischargerRadius, gearDef, gearEffect, gearInRange, mapDef, modeRewards, modeSetup, tankDef, upgradeDef, weaponDef, weaponEffect, trackFuel, type Balance } from './balance'
import { BODIES, ITEMS, UPGRADES, WEAPONS, WEAPON_IDS, FIRE_DAMAGE } from './weapons'
import { botShop } from './bot'

/** The `by` value for actions that only the room itself may issue. */
export const SYSTEM = '@room'
/** how long a player who drops mid-turn has to come back before the turn passes */
export const DROP_GRACE_MS = 12000
export const PALETTE = [0xff4d6d, 0x4dd2ff, 0xffd24d, 0x7dff6b, 0xc77dff, 0xff944d, 0x4dffd0, 0xf2f2f2]
export const SHOP_SECS = 45
/** how long the supply stop before the first round lasts when nobody there may buy: time to pick a tank, in a match that began without a wait in its room */
export const PICK_SECS = 15
const BOT_NAMES = ['Brick', 'Pylon', 'Ratchet', 'Gasket', 'Flint', 'Cobalt', 'Mortar', 'Dynamo']

export { MAPS, MAP_NAMES } from './maps'
export const TEAM_NAMES = ['Hawks', 'Wolves']
/** what a player uses by hand during a turn. Insurance is not here: it is held, and works by itself */
export const GEAR: GearId[] = ['teleport', 'calm', 'decoy', 'mine', 'flare', 'discharger', 'cell', 'spotting']
/** the gear that asks for a place on the ground */
export const PLACED: readonly GearId[] = ['teleport', 'decoy', 'flare']
export interface Config { rounds: number; turnSecs: number; teams: boolean; map: MapId; size?: 'full' | 'compact'; cash?: number; /** shown in the public list while in the lobby */ open?: boolean; /** set when this is an open game nobody hosts: which kind (see queue.ts) */ queue?: string; rules?: Rules; mode?: Mode; /** which campaign level this room is playing, if any */ campaign?: number | null; /** the day this room is playing as its daily challenge, if any */ daily?: string | null; /** true when the host has put their own drawn map on */ custom?: boolean; /** set when this room is one duel of a tournament */ tournament?: { code: string; round: number; slot: number }; /** false when the host wants everyone on the room's starting money, whatever their accounts hold */ bank?: boolean; /** what the shop charges, as a percentage of the listed prices: set by the operator when the room is made, never by the host */ prices?: number; /** balance settings fixed when the room is created */ balance?: Balance; /** false when the host wants no supply stop before the first round: left out, there is one (see armOn) */ arm?: boolean; /** false when the host wants no finishers or shame moments, a serious room: left out, they are on (see funOn) */ fun?: boolean; /** set when this room is the match of one club against another: the challenge it settles and the two clubs */ clubMatch?: ClubWar }

/** Challenges, campaigns and tournaments use the built-in balance. */
export const balanceOf = (c?: Config): Balance | undefined => c?.daily || c?.tournament || c?.campaign != null ? undefined : c?.balance

/** The operator’s price percentage applies on top of the room’s individual prices. */
export function priced(c: Config, base: number): number {
  const pct = c.daily || c.tournament || c.campaign != null ? 100 : c.prices ?? 100
  return pct === 100 || base <= 0 ? base : Math.max(1, Math.round((base * pct) / 100))
}
export { MODES, MODE_NAMES, MODE_DESC, type Mode } from './modes'
/** Rules a host can bend. Anything left out plays as normal. */
export interface Rules {
  gravity: 'low' | 'normal' | 'high'
  wind: 'none' | 'normal' | 'wild'
  crates: 'none' | 'normal' | 'many'
  sudden: 'off' | 'early' | 'normal' | 'late'
  /** shells nobody may start with or buy */
  banned: WeaponId[]
  /** 'mixed' picks afresh each round */
  weather: 'mixed' | Weather
  buildings: 'on' | 'off'
  /** what a blast does to the shooter's own team-mates */
  friendly: 'on' | 'half' | 'off'
}
export const RULE_CHOICES = {
  gravity: ['low', 'normal', 'high'], wind: ['none', 'normal', 'wild'], crates: ['none', 'normal', 'many'], sudden: ['off', 'early', 'normal', 'late'], weather: ['mixed', 'clear', 'rain', 'storm', 'fog'], buildings: ['on', 'off'], friendly: ['on', 'half', 'off'],
} as const
const FRIENDLY_MULT = { on: 1, half: 0.5, off: 0 }
export const GRAVITY_MULT = { low: 0.6, normal: 1, high: 1.5 }
const WIND_MULT = { none: 0, normal: 1, wild: 1.6 }

/** Host presets scale the base settings of the map being played. Drawn maps have their own terrain. */
export function mapPhysics(c?: Config) {
  const base = mapDef(c?.custom ? undefined : c?.map ?? 'hills', balanceOf(c))
  const wind = WIND_MULT[c?.rules?.wind ?? 'normal']
  return {
    gravity: base.gravity * GRAVITY_MULT[c?.rules?.gravity ?? 'normal'],
    windMax: base.windMax * wind,
    windGust: base.windGust * wind,
  }
}
const CRATE_RULE = { none: { start: 0, chance: 0, max: 0 }, normal: { start: CRATES_PER_ROUND, chance: CRATE_CHANCE, max: CRATE_MAX }, many: { start: 4, chance: 0.4, max: 6 } }
const SUDDEN_RULE = { off: Infinity, early: 3, normal: SUDDEN_DEATH_CYCLES, late: 10 }
export const DEFAULT_RULES: Rules = { gravity: 'normal', wind: 'normal', crates: 'normal', sudden: 'normal', banned: [], weather: 'mixed', buildings: 'on', friendly: 'on' }
const humansIn = (m: Match): number => m.players.filter(p => !p.bot).length
export const rulesOf = (c: Config): Rules => ({ ...DEFAULT_RULES, ...c.rules })
/** the most crates that may lie about at once in a match with these settings; none where crates are switched off */
export const crateCap = (c: Config): number => CRATE_RULE[rulesOf(c).crates].max
/**
 * True when a match with these settings draws on the banks of logged-in players and pays into them. Never a match set for
 * a public table or a cup, where everyone has to start level, and not the modes in which money buys nothing.
 */
export const bankOn = (c: Config): boolean => c.bank !== false && !c.daily && c.campaign == null && !c.tournament && c.mode !== 'range' && c.mode !== 'bare'

/**
 * True when a match with these settings may open with a supply stop before its first round. Never in the modes that have no
 * shop or where money buys nothing, and never a day's challenge or a campaign level, which are played on the kit they set.
 */
export const armOn = (c: Config): boolean => c.arm !== false && c.mode !== 'bare' && c.mode !== 'range' && !c.daily && c.campaign == null
/** Whether this room shows finishers and shame moments: on unless the host switched them off. */
export const funOn = (c: Config): boolean => c.fun !== false
/**
 * True when a match with these settings begins without its players having had a room to wait in: a tournament duel starts
 * the moment its second player arrives. (An open game keeps everyone in its room for at least ten seconds, with the tank
 * page there, and a hosted room waits for its host.) Such a match opens in the supply stop even when nobody there may buy.
 */
export const noLobby = (c: Config): boolean => !!c.tournament
/** True while a match stands in the supply stop before its first round: nothing has been fired, and there is no ground yet. */
export const preMatch = (m: Match): boolean => m.phase === 'shop' && m.round === 0 && !m.world
/** The same, told from what a player is shown: a supply stop with no round played. */
export const firstStop = (v: { phase: Phase; round: number }): boolean => v.phase === 'shop' && v.round === 0

/** Someone is back in time for their own turn: it gets the clock it had before the drop, never more. */
function giveClockBack(m: Match, id: string): void {
  if (m.phase !== 'playing' || m.order[m.turn] !== id) return
  if (m.turnWas !== undefined && m.turnWas > m.turnEndsAt) m.turnEndsAt = m.turnWas
  m.turnWas = undefined
}

/** Sets a fresh prize down on dry ground near the middle, away from every tank. */
function placePrize(m: Match): void {
  const w = m.world!, dice = makeRng((m.seed ^ Math.imul(m.round * 31 + (m.captures ?? 0) + 5, 0x165667b1)) >>> 0)
  const reach = m.config.size === 'compact' ? 20 : 40
  let best = { x: 0, z: 0, score: -Infinity }
  for (let i = 0; i < 80; i++) {
    const x = Math.round(dice.range(-reach, reach)), z = Math.round(dice.range(-reach, reach)), y = heightAt(w.terrain, x, z)
    const near = Math.min(...w.tanks.filter(t => t.alive).map(t => Math.hypot(t.pos.x - x, t.pos.z - z)), 60)
    // dry first, then as far from the nearest tank as it can be
    const score = (y > (w.water ?? WATER_LEVEL) + 1.5 ? 1000 : y * 10) + near
    if (score > best.score) best = { x, z, score }
  }
  m.prize = { x: best.x, z: best.z, holder: null }
}

/** A tank that has just moved, or is starting its turn: it may pick the prize up, or bring it home. True if anything changed. */
function touchPrize(m: Match, id: string, atTurnStart = false): boolean {
  const prize = m.prize, t = tankOf(m, id), p = playerOf(m, id)
  if (!prize || !t || !t.alive || !p) return false
  if (prize.holder === null && Math.hypot(t.pos.x - prize.x, t.pos.z - prize.z) <= PRIZE_REACH) { prize.holder = id; return true }
  const base = m.bases?.[id]
  if (prize.holder === id && base && (atTurnStart || true) && Math.hypot(t.pos.x - base.x, t.pos.z - base.z) <= CAPTURE_REACH) {
    const rewards = modeRewards(m.config.mode, balanceOf(m.config))
    p.score += rewards.captureScore
    p.money += rewards.captureCash
    m.captures = (m.captures ?? 0) + 1
    placePrize(m)
    return true
  }
  if (prize.holder === id) { prize.x = t.pos.x; prize.z = t.pos.z }
  return false
}

/** After a shot: a carrier who was hit, or is gone, leaves the prize where they stood. */
function shakePrize(m: Match, events: SimEvent[]): void {
  const prize = m.prize
  if (!prize || prize.holder === null) return
  const t = tankOf(m, prize.holder)
  if (t) { prize.x = t.pos.x; prize.z = t.pos.z }
  if (!t || !t.alive || events.some(e => e.k === 'hit' && e.tank === prize.holder)) prize.holder = null
}

/** Keeps the list of fields and what the shot rules see of it in step. */
function setFields(m: Match, fields: Field[]): void {
  m.fields = fields
  if (!m.world) return
  m.world.magnets = fields.filter(f => f.kind === 'magnet').map(f => ({ x: f.x, y: f.y, z: f.z }))
  m.world.bogs = fields.filter(f => f.kind === 'bog').map(f => ({ x: f.x, z: f.z, r: f.r }))
}

/** the starting money a host can pick */
export { CASH_CHOICES }
export type Phase = 'lobby' | 'playing' | 'resolving' | 'shop' | 'over'
export interface Fire { cells: number[]; turnsLeft: number; by: string; damage?: number }

export interface Match {
  code: string
  phase: Phase
  config: Config
  /** Lobby settings to restore when moving away from a mode with custom defaults. */
  modeBase?: Pick<Config, 'rounds' | 'turnSecs' | 'cash'>
  hostId: string
  players: Player[]
  world: World | null
  /** rounds completed so far */
  round: number
  order: string[]
  /** index into `order` of the player to move */
  turn: number
  /** deadline (ms) of the current timed phase: a turn, a shot playing out, or the shop */
  turnEndsAt: number
  fires: Fire[]
  /** smoke, magnets and bogs on the ground */
  fields?: Field[]
  /** Slow Fuses lying on the ground, each waiting for its owner's next turn */
  charges?: Charge[]
  nextCharge?: number
  /** this round's weather, and where lightning is about to land */
  weather?: Weather
  bolt?: { x: number; z: number }
  /** king of the hill: the ground that pays */
  hill?: { x: number; z: number; r: number }
  /** when set, the only players who may take a seat */
  allow?: string[]
  /** the host's own drawn map, packed; used when config.custom is set */
  customMap?: string
  /** capture the crate: the prize, where everyone started, and how many have been brought home */
  prize?: { x: number; z: number; holder: string | null }
  bases?: Record<string, { x: number; z: number }>
  captures?: number
  /** shots fired this round, for the target range */
  rangeShots?: number
  ready: string[]
  lastSurvivor: string | null
  rngState: number
  seed: number
  nextBot: number
  crates: Crate[]
  nextCrate: number
  /** crates draw from their own stream, so they never change how a shot plays out */
  crateRng: number
  /** a long secret the server sets, which no shot or map ever shows: with it, who sowed and which mine it is, it says how a Minelayer's ring is turned */
  mineKey?: number[]
  /** the wind the next turn will be played in */
  nextWind?: Vec3
  mines: Mine[]
  nextMine: number
  /** who each watcher has named to win this round, and the points watchers have for right calls. Worth nothing: a pastime for those waiting */
  picks?: Record<string, string>
  watchers?: Record<string, { name: string; points: number }>
  /** when the turn would have ended, had its player not dropped: given back if they return in time */
  turnWas?: number
  /** the side that won the last round, in a team match */
  lastTeam: number | null
  /** turns begun in this round; the sea rises once it has gone on long enough */
  turnsThisRound: number
  /** Spotting rounds fired this turn. Older rooms stored true for one. */
  spotted?: number | boolean
  /** a Spotting Round is in the air: how much of the turn's clock was left when it was fired, to be given back when it is down */
  spotting?: { left: number }
  /** set when a match starts with someone bringing more than the room's starting money from their bank: such a match is not rated */
  banked?: boolean
  /** lobby seats of players who dropped out a moment ago, so a page reload does not cost them their setup */
  held?: Record<string, { color: number; body: number; team?: 0 | 1; host: boolean; at: number }>
  /** once the match is over: who wants another, and on which map. Gone as soon as the room is back in the lobby */
  votes?: Record<string, Vote>
  /** an open game: when it will ask who is there, once enough are seated */
  startsAt?: number
  /** an open game about to begin: who has said they are there, and until when the rest may */
  check?: { until: number; here: string[] }
  /** an open game's lobby: since when it has had someone at it, for the wait before they may start against bots */
  waiting?: number
  /** an open game's lobby: seats kept for players whose connection went, and when each is given up */
  away?: Record<string, number>
  /** an open game played in sides: the rank points of those seated who have a rank, told by the room, for even sides */
  rank?: Record<string, number>
}

/** what one person asks for at the end of a match */
export interface Vote { again?: boolean; map?: MapId }

/** Whether the people in the room may vote for the next map: not where the map is drawn by the host or set by a level, a challenge or a cup. */
export const mapVotesOpen = (c: Config): boolean => !c.custom && c.campaign == null && !c.daily && !c.tournament

/** The map the votes ask for. Level at the top, the map in play wins if it is one of them, else the first on the list. No votes: the map in play. */
export function leadingMap(counts: Partial<Record<MapId, number>>, current: MapId): MapId {
  const top = Math.max(0, ...MAPS.map(id => counts[id] ?? 0))
  if (top <= 0) return current
  const leaders = MAPS.filter(id => counts[id] === top)
  return leaders.includes(current) ? current : leaders[0]
}

/** how many of the people still here have voted for each map */
function mapCounts(m: Match): Partial<Record<MapId, number>> {
  const counts: Partial<Record<MapId, number>> = {}
  for (const p of humansOn(m)) { const map = m.votes?.[p.id]?.map; if (map) counts[map] = (counts[map] ?? 0) + 1 }
  return counts
}

export type Action =
  | { a: 'join'; id: string; name: string; /** the club they are in, as the books told the room: it decides their side in a club match */ club?: string } | { a: 'leave'; id: string } | { a: 'connected'; id: string; on: boolean }
  | { a: 'setup'; name?: string; color?: number; body?: number; team?: number; paint?: number; top?: number; gear?: number }
  | { a: 'use'; item: GearId; x?: number; z?: number }
  | { a: 'map'; data: string | null }
  | { a: 'seed'; allow: string[]; tournament: { code: string; round: number; slot: number } }
  /** the server makes a fresh room into an open game of one kind */
  | { a: 'queue'; id: string }
  /** the server makes a fresh room into the match of one club against another */
  | { a: 'war'; war: ClubWar }
  /** a seated player says they are there, when an open game asks before it begins */
  | { a: 'here' }
  /** a seated player at an open game that has waited long enough: make up the numbers with bots and begin */
  | { a: 'fill' }
  | { a: 'pick'; target: string; name?: string }
  /** the room tells the match what a logged-in player's account holds; null for a seat that is nobody's account */
  | { a: 'bank'; id: string; money: number | null }
  /** the room tells an open game the rank points of someone seated */
  | { a: 'rank'; id: string; points: number }
  | { a: 'config'; config: Partial<Config> } | { a: 'addBot'; skill: 1 | 2 | 3 } | { a: 'kick'; target: string }
  /** the host puts players on sides: player id to 0 or 1; anyone not named stays put */
  | { a: 'sides'; sides: Record<string, number> }
  | { a: 'start' } | { a: 'aim'; aim: Aim } | { a: 'drive'; dx: number; dz: number } | { a: 'fire'; aim: Aim; /** the finisher the shooter has armed, if any: shown on an enemy tank this shot knocks out */ finish?: FinisherId }
  | { a: 'buy'; item: WeaponId | ItemId | UpgradeId } | { a: 'undo' } | { a: 'ready' } | { a: 'timeout' } | { a: 'resolved' } | { a: 'rematch' }
  /** at the end of a match: whether this person wants another, and the map they would like. Each vote replaces their last */
  | { a: 'vote'; again?: boolean; map?: MapId }

export type Effect =
  | { e: 'state'; terrain?: boolean }
  | { e: 'shot'; shooter: string; aim: Aim; events: SimEvent[]; duration: number; pickups?: Pickup[]; /** this shot ends the round */ final?: boolean; /** a Spotting Round: nothing was fired from the kit, and the turn goes on when it is down */ spot?: true; /** the finisher this shot earned, for every player to watch on the wreck */ finish?: Finish }
  | { e: 'burn'; events: SimEvent[] }
  | { e: 'aim'; id: string; aim: Aim }
  | { e: 'moved'; id: string; pos: Vec3; fuel: number }
  | { e: 'reject'; to: string; why: string }

export interface MatchView {
  code: string
  /** an open game: when it will begin, and the roll-call before it does */
  startsAt?: number
  check?: { until: number; here: string[] }
  /** an open game with too few seated: the server time from which a seated player may start it against bots */
  fillAt?: number
  /** someone began on more money than the room gives, so the match is not rated */
  banked?: boolean
  /** tallies of those watching, best first; their own call this round; and whether a call can still be made */
  watchers?: { name: string; points: number }[]
  picked?: string
  pickOpen?: boolean
  phase: Phase
  config: Config
  hostId: string
  players: Player[]
  tanks: Tank[]
  wind: Vec3
  round: number
  order: string[]
  /** id of the player to move, if any */
  turn: string | null
  turnEndsAt: number
  /** server clock when this view was made, so clients can show countdowns */
  now: number
  fires: number[][]
  fields?: Field[]
  /** Slow Fuses on the ground: everyone is shown them */
  charges?: Charge[]
  structs?: Struct[]
  weather?: Weather
  bolt?: { x: number; z: number } | null
  hill?: { x: number; z: number; r: number }
  prize?: { x: number; z: number; holder: string | null }
  bases?: Record<string, { x: number; z: number }>
  rangeShots?: number
  ready: string[]
  lastSurvivor: string | null
  crates: (Crate & { y: number })[]
  nextWind: Vec3 | null
  /** height of the sea */
  water: number
  /** At least one spotting round has been fired this turn. */
  spotted?: boolean
  spotLimitReached?: boolean
  /** a Spotting Round is in the air: what is left of the turn's clock (ms), which stands still until it is down */
  held?: number
  /** the mines the viewer's own side has laid, and any of the other side's that the viewer's mine detector has found */
  mines: Mine[]
  lastTeam: number | null
  terrain?: number[]
  /** once the match is over: how many of the people here want another, the votes for each map, whether maps can be voted for, and the viewer's own vote */
  votes?: { again: number; of: number; maps: Partial<Record<MapId, number>>; open: boolean; mine?: Vote }
}

export function createMatch(code: string, seed: number): Match {
  return {
    code, phase: 'lobby', config: { rounds: 5, turnSecs: 40, teams: false, map: 'hills' }, hostId: '', players: [], world: null, round: 0, order: [], turn: 0,
    turnEndsAt: 0, fires: [], ready: [], lastSurvivor: null, rngState: seed >>> 0, seed: seed >>> 0, nextBot: 1,
    crates: [], nextCrate: 1, crateRng: (seed ^ 0x9e3779b9) >>> 0, mines: [], nextMine: 1, lastTeam: null, turnsThisRound: 0,
  }
}

export function currentPlayerId(m: Match): string | null {
  return m.phase === 'playing' || m.phase === 'resolving' ? m.order[m.turn] ?? null : null
}

/**
 * What one viewer is allowed to know of the mines: those laid by their own side, and those of the other side that lie
 * within reach of the mine detector on their own tank while it lives, armed or not. The second kind are marked `foe`.
 */
export function minesFor(m: Match, viewer?: string): Mine[] {
  if (!viewer) return []
  const me = playerOf(m, viewer), t = tankOf(m, viewer)
  const reach = me && t && t.alive ? upgradeDef('detector', balanceOf(m.config)).step * (me.upgrades?.detector ?? 0) : 0
  const out: Mine[] = []
  for (const k of m.mines ?? []) {
    if (allied(m, k.by, viewer)) out.push(k)
    else if (reach > 0 && Math.hypot(k.x - t!.pos.x, k.z - t!.pos.z) <= reach) out.push({ ...k, foe: true })
  }
  return out
}

export function publicView(m: Match, now: number, withTerrain: boolean, viewer?: string): MatchView {
  const v: MatchView = {
    code: m.code, phase: m.phase, config: m.config, hostId: m.hostId, ...(m.banked ? { banked: true } : {}),
    ...(m.startsAt !== undefined ? { startsAt: m.startsAt } : {}), ...(m.check ? { check: m.check } : {}), ...(fillTime(m) !== undefined ? { fillAt: fillTime(m) } : {}),
    // what an account holds, and what it staked, are between it and the room: nobody is shown them
    players: m.players.some(p => p.bank !== undefined || p.stake !== undefined) ? m.players.map(({ bank: _bank, stake: _stake, ...p }) => p) : m.players, tanks: m.world?.tanks ?? [],
    wind: m.world?.wind ?? { x: 0, y: 0, z: 0 }, round: m.round, order: m.order, turn: currentPlayerId(m), turnEndsAt: m.turnEndsAt,
    now, fires: m.fires.map(f => f.cells), fields: m.fields ?? [], charges: m.charges ?? [], structs: m.world?.structs ?? [], weather: m.weather ?? 'clear', bolt: m.bolt ?? null, ...(m.hill ? { hill: m.hill } : {}), ...(m.prize ? { prize: m.prize, bases: m.bases } : {}), ...(m.config.mode === 'range' ? { rangeShots: m.rangeShots ?? 0 } : {}), ready: m.ready, lastSurvivor: m.lastSurvivor,
    crates: m.world ? (m.crates ?? []).map(c => ({ ...c, y: heightAt(m.world!.terrain, c.x, c.z) })) : [],
    nextWind: m.nextWind ?? null, water: m.world?.water ?? WATER_LEVEL, mines: minesFor(m, viewer), lastTeam: m.lastTeam ?? null,
    // each watcher sees their own call only; the tallies are for all
    ...(m.watchers && Object.keys(m.watchers).length ? { watchers: Object.values(m.watchers).sort((a, b) => b.points - a.points) } : {}),
    ...(viewer && m.picks?.[viewer] ? { picked: m.picks[viewer] } : {}),
    pickOpen: m.phase === 'playing' && (m.turnsThisRound ?? 0) <= 1,
    ...(m.spotted ? { spotted: true, spotLimitReached: Number(m.spotted) >= gearEffect('spotting', 'limit', balanceOf(m.config)) } : {}),
    ...(m.spotting ? { held: m.spotting.left } : {}),
  }
  if (withTerrain && m.world) v.terrain = Array.from(m.world.terrain.h, h => Math.round(h * 100) / 100)
  if (m.phase === 'over') {
    const here = humansOn(m), mine = viewer && here.some(p => p.id === viewer) ? m.votes?.[viewer] : undefined
    v.votes = { again: here.filter(p => m.votes?.[p.id]?.again).length, of: here.length, maps: mapCounts(m), open: mapVotesOpen(m.config), ...(mine ? { mine } : {}) }
  }
  return v
}

/**
 * From when an open game may be started against bots: only while it waits with too few seated, and not during a roll-call.
 * Nor while a seat is kept for someone who dropped: they may be back in a moment, and bots would take their place.
 */
function fillTime(m: Match): number | undefined {
  const q = queueOf(m.config.queue)
  if (!q || m.phase !== 'lobby' || m.check || m.waiting === undefined || humansOn(m).length >= q.min || Object.keys(m.away ?? {}).length) return undefined
  return m.waiting + FILL_WAIT
}

const STARTING_KIT = { slug: 9999, heavy: 2, mud: 2, skipper: 1 }

/**
 * How far round a Minelayer's ring is turned. The secret is stirred with who sowed and how many mines the match has seen, so the
 * rings a player sees of their own say nothing about anyone else's, and the same match played again turns them the same way.
 */
function ringTurn(m: Match, by: string): number {
  const key = m.mineKey ?? [m.crateRng ?? m.seed]
  let h = (0x811c9dc5 ^ (m.nextMine ?? 0)) >>> 0
  const stir = (v: number): void => { h = Math.imul(h ^ v, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16 }
  for (const k of key) stir(k)
  // the seat, not the id: a shared replay puts stand-in ids in place of the real ones, and must sow the same ring
  stir(m.players.findIndex(p => p.id === by) + 1)
  for (const k of key) stir(k)
  return ((h >>> 0) / 4294967296) * Math.PI * 2
}

export function applyModeDefaults(m: Match): void {
  const c = m.config, setup = modeSetup(c.mode, balanceOf(c))
  const configured = setup.rounds !== undefined || setup.turnSecs !== undefined || setup.cash !== undefined
  if (!configured && !m.modeBase) return

  const base = m.modeBase ?? { rounds: c.rounds, turnSecs: c.turnSecs, cash: c.cash }
  if (configured) m.modeBase = base
  else delete m.modeBase
  c.rounds = setup.rounds ?? base.rounds
  c.turnSecs = setup.turnSecs ?? base.turnSecs
  const cash = setup.cash ?? base.cash
  if (cash !== c.cash) {
    if (cash === undefined) delete c.cash
    else c.cash = cash
    for (const p of m.players) p.money = cash ?? START_MONEY
  }
}

function syncQueueMode(m: Match, now: number): boolean {
  if (queueOf(m.config.queue)?.mode !== 'day') return false
  const dayMode = modeOfDay(dayOf(now))
  if (dayMode === m.config.mode) return false
  m.config.mode = dayMode
  applyModeDefaults(m)
  return true
}

function freshLoadout(p: Player, cash = START_MONEY): void {
  p.money = cash
  p.score = 0
  p.kills = 0
  p.stats = { shots: 0, hits: 0, dmg: 0, best: 0, crates: 0 }
  delete p.shooting
  delete p.ranging
  // who knocked a player out last round, and what their insurance paid, do not follow them into another match
  delete p.outBy
  delete p.roundPaid
  p.upgrades = {}
  p.ammo = Object.fromEntries(WEAPON_IDS.map(id => [id, 0])) as Record<WeaponId, number>
  Object.assign(p.ammo, STARTING_KIT)
  p.items = { shield: 0, chute: 1, fuel: 0, repair: 0, teleport: 0, calm: 0, decoy: 0, mine: 0, flare: 0, discharger: 0, cell: 0, insurance: 0, spotting: 0 }
}

function newPlayer(m: Match, id: string, name: string, bot: 0 | 1 | 2 | 3): Player {
  const used = new Set(m.players.map(p => p.color))
  const color = PALETTE.find(c => !used.has(c)) ?? PALETTE[0]
  const p = { id, name, color, body: m.players.length % BODIES.length, bot, connected: true } as Player
  if (m.config.teams) p.team = m.players.filter(k => k.team === 0).length <= m.players.filter(k => k.team === 1).length ? 0 : 1
  freshLoadout(p, m.config.cash)
  return p
}

const cleanName = (s: unknown) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16).trimEnd() : '')
const playerOf = (m: Match, id: string) => m.players.find(p => p.id === id)
const tankOf = (m: Match, id: string) => m.world?.tanks.find(t => t.id === id)
const humansOn = (m: Match) => m.players.filter(p => !p.bot && p.connected)
/** tanks still in the fight; dummies do not count */
const living = (m: Match) => (m.world ? m.world.tanks.filter(t => t.alive && !t.decoy && !t.target) : [])
/**
 * What one shot was worth to the one who fired it, for their shooting record. `from` is where they stood and `wind`
 * how hard it blew when they fired; `first` says it was their opening shot of the round. Keeps count, on the player,
 * of the aimed shots it is taking them to find each enemy.
 */
export function shotFacts(m: Match, by: string, weapon: string, events: readonly SimEvent[], from: Vec3, wind: number, first: boolean): Shot {
  const me = playerOf(m, by)
  let dealt = 0, own = 0, kills = 0, distance = 0, direct = false
  const struck: string[] = []
  for (const e of events) {
    if (e.k !== 'hit' && e.k !== 'death') continue
    const tank = tankOf(m, e.tank)
    if (!tank || tank.decoy) continue
    const friend = allied(m, e.tank, by)
    if (e.k === 'death') { if (!friend) kills++; continue }
    if (friend) { own += e.dmg; continue }
    dealt += e.dmg
    if (e.direct) direct = true
    distance = Math.max(distance, Math.round(Math.hypot(tank.pos.x - from.x, tank.pos.z - from.z)))
    if (!tank.target && !struck.includes(e.tank)) struck.push(e.tank)
  }
  const ranged: number[] = []
  if (me && !UNAIMED.has(weapon)) {
    const r = (me.ranging ??= { n: 0, found: [] })
    r.n++
    for (const id of struck) if (!r.found.includes(id)) { ranged.push(r.n); r.found.push(id) }
    if (dealt > 0) r.n = 0
  }
  return { weapon, dealt, direct, distance, wind, firstOfRound: first, kills, own, ranged }
}

/** the player a tank answers to: itself, or whoever set it up as a decoy */
const ownerOf = (m: Match, tankId: string) => tankOf(m, tankId)?.decoy ?? tankId
/** the same player, or two players on the same side of a team match */
function allied(m: Match, a: string, b: string): boolean {
  if (a === b) return true
  if (!m.config.teams) return false
  const pa = playerOf(m, a), pb = playerOf(m, b)
  return !!pa && !!pb && pa.team !== undefined && pa.team === pb.team
}
/**
 * The finisher a shot earned, if any: the one its shooter asked for, on the last enemy tank the shot itself knocked out.
 * None in a serious room, none for anything but a known finisher (what was asked for comes from a browser and may be
 * anything), and none for a team-mate, the shooter's own tank, a decoy or a range target. Purely for show: it reads the
 * match and changes nothing in it.
 */
export function finishFor(m: Match, by: string, events: readonly SimEvent[], asked: unknown): Finish | undefined {
  if (!funOn(m.config) || !isFinisher(asked)) return undefined
  let last: Extract<SimEvent, { k: 'death' }> | undefined
  for (const e of events) {
    if (e.k !== 'death' || e.by !== by) continue
    const tank = tankOf(m, e.tank)
    if (!tank || tank.decoy || tank.target || allied(m, ownerOf(m, e.tank), by)) continue
    last = e
  }
  return last ? { kind: asked, tank: last.tank, t: last.t } : undefined
}
/**
 * The finisher a bot arms for its next shot: a different one each shot, starting somewhere else each round. It goes by
 * the round and the shots the bot's tank has fired, never by the match's dice, so a kept match runs again the same.
 */
export const botFinisher = (m: Match, by: string): FinisherId => FINISHERS[(m.round + (tankOf(m, by)?.shots ?? 0)) % FINISHERS.length]
/** one tank left, or only one side */
function roundOver(m: Match): boolean {
  const alive = living(m)
  // on the range the round lasts until the targets or the shots are gone
  if (m.config.mode === 'range') return alive.length === 0 || (m.rangeShots ?? 0) >= RANGE_SHOTS || !m.world!.tanks.some(t => t.target && t.alive)
  return alive.length <= 1 || (m.config.teams && alive.every(t => allied(m, t.id, alive[0].id)))
}

function fixHost(m: Match): void {
  // an open game is nobody's
  if (m.config.queue) { m.hostId = ''; return }
  const host = playerOf(m, m.hostId)
  if (host && !host.bot && host.connected) return
  m.hostId = humansOn(m)[0]?.id ?? m.players.find(p => !p.bot)?.id ?? ''
}

function validAim(p: Player, aim: Aim): boolean {
  if (!aim || typeof aim !== 'object') return false
  const { heading, elevation, power, weapon } = aim
  if (![heading, elevation, power].every(n => typeof n === 'number' && Number.isFinite(n))) return false
  if (Math.abs(heading) > 100 || elevation < ELEV_MIN || elevation > ELEV_MAX || power < POWER_MIN || power > POWER_MAX) return false
  return typeof weapon === 'string' && Object.hasOwn(WEAPONS, weapon) && p.ammo[weapon] > 0
}

/** Buys one pack if the player can pay for it. */
export function purchase(p: Player, item: string, banned: readonly string[] = [], cost: (base: number) => number = n => n, balance?: Balance): boolean {
  // a loader is a way to get Heavy Slugs, so a ban on those takes it off the shelf too; and a discharger is a way to get smoke
  if (typeof item !== 'string' || banned.includes(item) || (item === 'loader' && banned.includes('heavy')) || (item === 'discharger' && banned.includes('smoke'))) return false
  if (Object.hasOwn(WEAPONS, item)) {
    const def = weaponDef(item as WeaponId, balance), price = cost(def.price)
    if (def.id === 'slug' || p.money < price) return false
    p.money -= price
    p.ammo[def.id] += def.pack
    ;(p.bought ??= []).push({ item, price })
    return true
  }
  if (Object.hasOwn(ITEMS, item)) {
    const def = gearDef(item as ItemId, balance), price = cost(def.price)
    if (p.money < price) return false
    p.money -= price
    p.items[def.id] = (p.items[def.id] ?? 0) + (def.id === 'fuel' ? gearEffect('fuel', 'units', balance) : def.pack)
    ;(p.bought ??= []).push({ item, price })
    return true
  }
  if (Object.hasOwn(UPGRADES, item)) {
    const def = upgradeDef(item as UpgradeId, balance), level = p.upgrades?.[def.id] ?? 0
    if (level >= def.prices.length) return false
    const price = cost(def.prices[level])
    if (p.money < price) return false
    p.money -= price
    p.upgrades = { ...p.upgrades, [def.id]: level + 1 }
    ;(p.bought ??= []).push({ item, price })
    return true
  }
  return false
}

/** Takes back the last thing a player bought at this supply stop, for the price paid. False when there is nothing to take back. */
export function refund(p: Player, balance?: Balance): boolean {
  const last = p.bought?.pop()
  if (!last) return false
  const { item, price } = last
  if (Object.hasOwn(WEAPONS, item)) p.ammo[item as WeaponId] -= weaponDef(item as WeaponId, balance).pack
  else if (Object.hasOwn(ITEMS, item)) p.items[item as ItemId] = (p.items[item as ItemId] ?? 0) - (item === 'fuel' ? gearEffect('fuel', 'units', balance) : gearDef(item as ItemId, balance).pack)
  else p.upgrades = { ...p.upgrades, [item]: (p.upgrades?.[item as UpgradeId] ?? 1) - 1 }
  p.money += price
  return true
}

/** Pays out money and score for what a batch of events did. */
function award(m: Match, events: SimEvent[]): void {
  const rewards = modeRewards(m.config.mode, balanceOf(m.config))
  for (const e of events) {
    if (e.k !== 'hit' && e.k !== 'death') continue
    // who put a player out is noted for their insurance: anyone but themselves, their own side included
    if (e.k === 'death' && e.by && e.by !== e.tank) { const out = playerOf(m, e.tank); if (out) out.outBy = e.by }
    const p = playerOf(m, e.by)
    if (!p) continue
    // a dummy is worth nothing to anyone
    if (tankOf(m, e.tank)?.decoy) continue
    if (e.k === 'hit') {
      if (allied(m, e.tank, e.by)) {
        p.money = Math.max(0, p.money - e.dmg * SELF_DMG_PENALTY)
        p.score -= e.dmg
      } else {
        p.money += e.dmg * rewards.damageCash + (e.direct ? rewards.directCash : 0)
        p.score += e.dmg
        p.roundDmg = (p.roundDmg ?? 0) + e.dmg
      }
    } else if (!allied(m, e.tank, e.by)) {
      p.money += rewards.knockoutCash
      p.score += m.config.mode === 'range' ? rewards.rangeTargetScore : rewards.knockoutScore
      p.kills++
      p.roundKills = (p.roundKills ?? 0) + 1
    }
  }
}

/** Drops one crate somewhere dry and away from tanks and other crates. Gives up quietly if the map has no room. */
function dropCrate(m: Match): void {
  const w = m.world
  if (!w) return
  m.crates ??= []
  const rng = makeRng(m.crateRng ?? m.seed)
  for (let tries = 0; tries < 40; tries++) {
    const x = rng.range(-HALF + 24, HALF - 24), z = rng.range(-HALF + 24, HALF - 24)
    if (heightAt(w.terrain, x, z) < WATER_LEVEL + 1.5) continue
    if (w.tanks.some(t => t.alive && Math.hypot(t.pos.x - x, t.pos.z - z) < 14)) continue
    if (m.crates.some(c => Math.hypot(c.x - x, c.z - z) < 12)) continue
    m.crates.push({ id: m.nextCrate = (m.nextCrate ?? 1) + 1, x, z })
    break
  }
  m.crateRng = rng.state()
}

/** the shells a crate may hold */
export const CRATE_SHELLS: WeaponId[] = ['scatter', 'burrower', 'roller', 'airburst', 'ember', 'lance', 'quake', 'piercer', 'dropshot', 'furrow', 'shunt', 'slowfuse', 'mire']

/** Hands the shooter every crate a blast of this shot reached. */
function collectCrates(m: Match, by: string, events: SimEvent[]): Pickup[] {
  const w = m.world!, p = playerOf(m, by), tank = tankOf(m, by), out: Pickup[] = []
  if (!p || !m.crates?.length) return out
  const rng = makeRng(m.crateRng ?? m.seed)
  const shield = gearEffect('shield', 'points', balanceOf(m.config))
  // a banned shell is in no crate; with every one of them banned, a crate that would have held shells holds money
  const banned = rulesOf(m.config).banned, shells = CRATE_SHELLS.filter(id => !banned.includes(id))
  for (const e of events) {
    if (e.k !== 'blast') continue
    m.crates = m.crates.filter(c => {
      const y = heightAt(w.terrain, c.x, c.z) + 1
      if (Math.hypot(c.x - e.pos.x, y - e.pos.y, c.z - e.pos.z) > e.r + CRATE_REACH) return true
      const roll = rng.next()
      let text: string
      if (roll < 0.4) { p.money += CRATE_CASH; text = `$${CRATE_CASH}` }
      else if (roll < 0.75 && shells.length === 0) { p.money += CRATE_CASH; text = `$${CRATE_CASH}` }
      else if (roll < 0.75) { const id = shells[rng.int(0, shells.length - 1)]; p.ammo[id] += 2; text = `2 ${WEAPONS[id].name} shells` }
      else if (roll < 0.9 && tank && tank.alive && tank.shield < shield) { tank.shield = shield; text = 'a shield' }
      else { p.items.repair++; text = 'a repair kit' }
      p.score += CRATE_SCORE
      out.push({ t: e.t, id: c.id, by, text })
      return false
    })
  }
  m.crateRng = rng.state()
  return out
}

/** The wind a turn later: swung round a little and blowing a little harder or softer. */
function shiftWind(w: Vec3, rng: { range(a: number, b: number): number }, { windMax, windGust }: Pick<ReturnType<typeof mapPhysics>, 'windMax' | 'windGust'>): Vec3 {
  const dir = Math.atan2(w.z, w.x) + rng.range(-WIND_SWING, WIND_SWING)
  const force = Math.min(windMax, Math.max(0, Math.hypot(w.x, w.z) + rng.range(-windGust, windGust)))
  return { x: Math.cos(dir) * force, y: 0, z: Math.sin(dir) * force }
}

/** Sets off every armed mine that an enemy tank is standing close to. */
function tripMines(m: Match, fx: Effect[]): void {
  const w = m.world
  if (!w || !m.mines?.length) return
  for (const mine of [...m.mines]) {
    if (mine.armed === false) continue
    const near = w.tanks.some(t => t.alive && !allied(m, ownerOf(m, t.id), mine.by) && Math.hypot(t.pos.x - mine.x, t.pos.z - mine.z) < (mine.trigger ?? MINE_TRIGGER))
    if (!near) continue
    m.mines = m.mines.filter(k => k !== mine)
    const events = blastAt(w, { x: mine.x, y: heightAt(w.terrain, mine.x, mine.z) + 0.5, z: mine.z }, mine.blast ?? MINE_BLAST, mine.damage ?? MINE_DAMAGE, 3, mine.by)
    award(m, events)
    fx.push({ e: 'burn', events })
  }
}

/**
 * What a Sapper Charge in this shot clears, and the events of the mines it set off, to be played with the shot's own.
 * Every mine within its reach goes off, whoever laid it, and what that does is the shooter's doing. Burning ground in
 * reach is put out; smoke, magnets, bogs and Slow Fuses whose middle is in reach are simply gone.
 */
function sap(m: Match, by: string, events: SimEvent[]): SimEvent[] {
  const w = m.world!, out: SimEvent[] = []
  for (const e of events) {
    if (e.k !== 'drop' || e.kind !== 'sapper') continue
    const inReach = (k: { x: number; z: number }) => Math.hypot(k.x - e.pos.x, k.z - e.pos.z) < e.r
    const set = (m.mines ?? []).filter(inReach)
    m.mines = (m.mines ?? []).filter(k => !set.includes(k))
    set.forEach((mine, i) => {
      const when = Math.round((e.t + 0.25 + i * 0.15) * 1000) / 1000
      for (const b of blastAt(w, { x: mine.x, y: heightAt(w.terrain, mine.x, mine.z) + 0.5, z: mine.z }, mine.blast ?? MINE_BLAST, mine.damage ?? MINE_DAMAGE, 3, by)) out.push({ ...b, t: when })
    })
    m.fires = m.fires.map(f => ({ ...f, cells: doused(w.terrain, f.cells, e.pos, e.r) })).filter(f => f.cells.length > 0)
    setFields(m, (m.fields ?? []).filter(f => !inReach(f)))
    m.charges = (m.charges ?? []).filter(c => !inReach(c))
  }
  return out
}

/**
 * Sets off the Slow Fuses of one place in the order of play, as that place comes round: its owner's turn is about to
 * begin, or would have been if they were still in it. What each does is its owner's doing, for better or worse.
 */
function blowCharges(m: Match, owner: string, fx: Effect[]): void {
  const w = m.world!, def = weaponDef('slowfuse', balanceOf(m.config))
  for (const c of (m.charges ?? []).filter(k => k.by === owner)) {
    m.charges = m.charges!.filter(k => k !== c)
    const events = blastAt(w, { x: c.x, y: heightAt(w.terrain, c.x, c.z) + 0.5, z: c.z }, def.blast, def.dmg, def.dig, c.by, 'slowfuse', true)
    award(m, events)
    shakePrize(m, events)
    // the shot that laid it was counted when it was fired, and as a miss: this is what it did in the end
    const st = playerOf(m, c.by)?.stats
    const dealt = events.reduce((sum, e) => sum + (e.k === 'hit' && !allied(m, ownerOf(m, e.tank), c.by) && !tankOf(m, e.tank)?.decoy ? e.dmg : 0), 0)
    if (st && dealt > 0) { st.hits++; st.dmg += dealt; st.best = Math.max(st.best, dealt) }
    fx.push({ e: 'burn', events })
  }
}

/** A spot a tank could be put down on: on the map, above the sea, outside every building and clear of other tanks. */
function openGround(m: Match, x: unknown, z: unknown, except: string): { x: number; z: number } | null {
  const w = m.world!
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return null
  if (Math.abs(x) > HALF - 6 || Math.abs(z) > HALF - 6) return null
  if (heightAt(w.terrain, x, z) < (w.water ?? WATER_LEVEL) + 0.5) return null
  // as near a wall as a tank may drive, and no nearer
  if ((w.structs ?? []).some(b => inStruct(b, { x, y: b.y, z }, 1))) return null
  if (w.tanks.some(t => t.alive && t.id !== except && Math.hypot(t.pos.x - x, t.pos.z - z) < TANK_RADIUS * 2.5)) return null
  return { x, z }
}

function startRound(m: Match, now: number, fx: Effect[]): void {
  for (const p of m.players) { p.roundDmg = 0; p.roundKills = 0; p.roundEarned = 0; p.roundBank = p.money; delete p.ranging; delete p.outBy; delete p.roundPaid }
  // banned shells are taken out of every kit, whenever the ban was set
  for (const p of m.players) for (const id of rulesOf(m.config).banned) p.ammo[id] = 0
  const rng = makeRng(m.rngState)
  const compact = m.config.size === 'compact'
  const drawn = m.config.custom ? decodeMap(m.customMap) : null
  const made = generateTerrain(rng, m.config.map ?? 'hills', compact)
  // the generator is still run with a drawn map, so the dice fall the same either way
  const terrain = drawn ? { ...made, h: drawn } : made
  const n = m.players.length
  const seats = m.players.map(p => p.id)
  for (let i = seats.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [seats[i], seats[j]] = [seats[j], seats[i]]
  }
  const turn0 = rng.range(0, Math.PI * 2)
  const balance = balanceOf(m.config)
  const tanks: Tank[] = seats.map((id, i) => {
    // uneven spacing and distance, so no two rounds share the same ranges
    const a = turn0 + ((i + rng.range(-0.3, 0.3)) / n) * Math.PI * 2
    const r = rng.range(SPAWN_MIN, SPAWN_MAX) * (compact ? 0.55 : 1)
    const x = Math.cos(a) * r, z = Math.sin(a) * r
    // nobody starts in the sea: where the land is too low, an islet is thrown up
    const low = WATER_LEVEL + 5 - heightAt(terrain, x, z)
    if (low > 0) mound(terrain, x, z, 16, low)
    flatten(terrain, x, z, 5)
    const p = playerOf(m, id)!
    const up = p.upgrades ?? {}
    const bought = p.items.shield > 0 ? gearEffect('shield', 'points', balance) : 0
    if (bought) p.items.shield--
    if (!rulesOf(m.config).banned.includes('heavy')) p.ammo.heavy += upgradeDef('loader', balance).step * (up.loader ?? 0)
    p.bought = []
    const body = tankDef(p.body, balance), raised = bought + body.shield
    // the capacitor adds to the shield a tank goes into the round with, once: one bought, the one its body raises, or both together
    const shield = raised > 0 ? raised + upgradeDef('ward', balance).step * (up.ward ?? 0) : 0
    const hp = body.hp + upgradeDef('armour', balance).step * (up.armour ?? 0)
    return {
      id, pos: { x, y: heightAt(terrain, x, z), z }, hp, max: hp, ...(up.barrel ? { barrel: 1 + upgradeDef('barrel', balance).step * up.barrel } : {}), ...(up.tracks ? { tracks: up.tracks } : {}), ...(up.lining ? { lining: up.lining } : {}), shield, chutes: p.items.chute + body.chutes, fuel: p.items.fuel + body.fuel + trackFuel(balance) * (up.tracks ?? 0) + (m.config.mode === 'hill' || m.config.mode === 'flag' ? HILL_FUEL : 0), alive: true,
      heading: a + Math.PI, elevation: 45, power: 50, weapon: 'slug', shots: 0,
    }
  })
  const rules = rulesOf(m.config), physics = mapPhysics(m.config)
  const windDir = rng.range(0, Math.PI * 2), windForce = rng.range(0, physics.windMax)
  m.world = { terrain, tanks, ...(balance ? { balance } : {}), wind: { x: Math.cos(windDir) * windForce, y: 0, z: Math.sin(windDir) * windForce } }
  m.order = m.players.map(p => p.id)
  for (let i = m.order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [m.order[i], m.order[j]] = [m.order[j], m.order[i]]
  }
  m.world.gravity = physics.gravity
  if (m.config.teams) {
    m.world.sides = Object.fromEntries(m.players.filter(p => p.team !== undefined).map(p => [p.id, p.team!]))
    m.world.friendly = FRIENDLY_MULT[rules.friendly]
  }
  m.hill = undefined
  m.prize = undefined
  m.bases = undefined
  if (m.config.mode === 'hill' || m.config.mode === 'flag') for (const t of tanks) t.tankful = t.fuel
  if (m.config.mode === 'flag') {
    m.bases = Object.fromEntries(m.world.tanks.map(t => [t.id, { x: t.pos.x, z: t.pos.z }]))
    placePrize(m)
  }
  m.rangeShots = 0
  if (m.config.mode === 'range') {
    // targets at a spread of distances around the one tank, wherever there is dry ground
    const dice = makeRng((m.seed ^ Math.imul(m.round + 11, 0x27d4eb2f)) >>> 0), me = m.world.tanks[0]
    for (let tries = 0, made = 0; tries < 400 && made < RANGE_TARGETS; tries++) {
      const a = dice.range(0, Math.PI * 2), d = 28 + made * 13 + dice.range(-4, 4)
      const x = me.pos.x + Math.cos(a) * d, z = me.pos.z + Math.sin(a) * d
      if (Math.abs(x) > HALF - 8 || Math.abs(z) > HALF - 8) continue
      const y = heightAt(terrain, x, z)
      if (y < WATER_LEVEL + 1 && tries < 300) continue
      made++
      m.world.tanks.push({ id: `target${made}`, target: true, pos: { x, y, z }, hp: 30, max: 30, shield: 0, chutes: 0, fuel: 0, alive: true, heading: a + Math.PI, elevation: 30, power: 50, weapon: 'slug' })
    }
  }
  if (m.config.mode === 'hill') {
    // the highest dry spot of a handful tried near the middle of the map
    const dice = makeRng((m.seed ^ Math.imul(m.round + 3, 0xc2b2ae35)) >>> 0), reach = compact ? 18 : 34
    let best = { x: 0, z: 0, y: -Infinity }
    for (let i = 0; i < 60; i++) {
      const x = Math.round(dice.range(-reach, reach)), z = Math.round(dice.range(-reach, reach)), y = heightAt(terrain, x, z)
      if (y > best.y && (y < 40 || best.y < WATER_LEVEL + 1)) best = { x, z, y }
    }
    if (best.y <= WATER_LEVEL + 1) {
      // nothing dry near the middle: take the highest ground anywhere
      let top = 0
      for (let i = 1; i < terrain.h.length; i++) if (terrain.h[i] > terrain.h[top]) top = i
      const cell = (2 * HALF) / (terrain.n - 1)
      best = { x: (top % terrain.n) * cell - HALF, z: Math.floor(top / terrain.n) * cell - HALF, y: terrain.h[top] }
    }
    m.hill = { x: best.x, z: best.z, r: HILL_RADIUS }
  }
  // its own dice, so that adding weather did not change which maps a seed gives
  const sky = makeRng((m.seed ^ Math.imul(m.round + 1, 0x9e3779b1)) >>> 0).next()
  m.weather = rules.weather !== 'mixed' ? rules.weather : sky < 0.5 ? 'clear' : sky < 0.72 ? 'rain' : sky < 0.85 ? 'storm' : 'fog'
  m.bolt = undefined
  if (m.weather === 'rain' || m.weather === 'storm') m.world.wet = true
  if (rules.buildings === 'on') {
    // a few towers and walls on firm, dry, fairly level ground, away from where anyone starts
    const dice = makeRng((m.seed ^ Math.imul(m.round + 7, 0x85ebca6b)) >>> 0), reach = compact ? HALF * 0.42 : HALF - 22
    const want = compact ? dice.int(2, 3) : dice.int(3, 5), structs: Struct[] = []
    for (let tries = 0; tries < 200 && structs.length < want; tries++) {
      const x = Math.round(dice.range(-reach, reach)), z = Math.round(dice.range(-reach, reach)), y = heightAt(terrain, x, z)
      const turned = dice.next() < 0.5, isTower = dice.next() < 0.55
      if (y < WATER_LEVEL + 2 || normalAt(terrain, x, z).y < 0.93) continue
      if (m.world.tanks.some(t => Math.hypot(t.pos.x - x, t.pos.z - z) < 15) || structs.some(s => Math.hypot(s.x - x, s.z - z) < 18)) continue
      structs.push(isTower
        ? { id: structs.length + 1, kind: 'tower', x, z, y: y - 1, w: 6, d: 6, h: 15, hp: 60, max: 60 }
        : { id: structs.length + 1, kind: 'wall', x, z, y: y - 1, w: turned ? 3 : 16, d: turned ? 16 : 3, h: 7, hp: 45, max: 45 })
    }
    m.world.structs = structs
  }
  m.nextWind = shiftWind(m.world.wind, rng, physics)
  m.rngState = rng.state()
  m.fires = []
  setFields(m, [])
  m.ready = []
  m.lastSurvivor = null
  m.lastTeam = null
  m.mines = []
  m.charges = []
  m.turnsThisRound = 0
  m.turn = -1
  m.crates = []
  for (let i = 0; i < CRATE_RULE[rules.crates].start; i++) dropCrate(m)
  advance(m, now, fx)
  fx.push({ e: 'state', terrain: true })
}

/** how many watchers' tallies a room keeps */
const MAX_WATCHER_TALLIES = 30

/** Round over: every watcher who named the last tank standing (or its side) gets a point, and the calls are wiped. */
export function settlePicks(m: Match): void {
  const side = (id: string) => playerOf(m, id)?.team
  for (const [who, target] of Object.entries(m.picks ?? {})) {
    const right = m.lastSurvivor === target || (m.config.teams && m.lastTeam != null && side(target) === m.lastTeam)
    if (right && m.watchers?.[who]) m.watchers[who].points++
  }
  m.picks = {}
}

function endRound(m: Match, now: number, fx: Effect[]): void {
  const alive = living(m)
  const balance = balanceOf(m.config)
  const rewards = modeRewards(m.config.mode, balance)
  for (const t of m.world!.tanks) {
    const p = playerOf(m, t.id)
    if (!p) continue
    // what the body gave for this round is not carried over, or it would pile up
    const body = tankDef(p.body, balance)
    p.items.chute = Math.max(0, t.chutes - body.chutes)
    // fuel that came free (the body's, the tracks', a mode's) is burned first and never kept: the bought stock only
    // drops once the tank holds less than was bought
    p.items.fuel = Math.min(p.items.fuel, Math.max(0, Math.floor(t.fuel)))
  }
  m.lastSurvivor = alive.length === 1 ? alive[0].id : null
  // whoever is still standing when only one side is left collects for surviving
  const won = alive.length > 0 && roundOver(m)
  m.lastTeam = won && m.config.teams ? playerOf(m, alive[0].id)?.team ?? null : null
  if (won) for (const t of alive) {
    const winner = playerOf(m, t.id)
    if (!winner) continue
    winner.money += rewards.surviveCash
    winner.score += rewards.surviveScore
  }
  // on the range, every shot not needed is worth something
  if (m.config.mode === 'range' && alive.length > 0 && !m.world!.tanks.some(t => t.target && t.alive)) {
    const p = playerOf(m, alive[0].id)
    if (p) p.score += rewards.unusedShotScore * Math.max(0, RANGE_SHOTS - (m.rangeShots ?? 0))
  }
  // insurance pays whoever was put out by someone else, and is used up by the round either way
  for (const p of m.players) {
    if (!((p.items.insurance ?? 0) > 0)) continue
    p.items.insurance--
    const t = tankOf(m, p.id)
    if (t && !t.alive && p.outBy) {
      const payout = gearEffect('insurance', 'payout', balanceOf(m.config))
      p.money += payout
      p.roundPaid = payout
    }
  }
  settlePicks(m)
  const ranked = [...m.players].sort((a, b) => b.score - a.score)
  ranked.forEach((p, place) => {
    p.money += rewards.roundCash + rewards.catchUpCash * Math.min(4, place)
    p.roundEarned = p.money - (p.roundBank ?? p.money)
  })
  m.round++
  m.fires = []
  m.charges = []
  m.ready = []
  if (m.round >= m.config.rounds) {
    m.phase = 'over'
    m.turnEndsAt = 0
    fx.push({ e: 'state' })
    return
  }
  if (m.config.mode === 'bare') {
    // no shop: the same kit again and straight on
    for (const p of m.players) Object.assign(p.ammo, STARTING_KIT)
    startRound(m, now, fx)
    return
  }
  openShop(m, now, fx)
}

/** The supply stop opens: the clock is set, nothing bought so far can be taken back, and the bots do their buying at once. */
function openShop(m: Match, now: number, fx: Effect[]): void {
  m.phase = 'shop'
  m.turnEndsAt = now + SHOP_SECS * 1000
  for (const p of m.players) p.bought = []
  for (const p of m.players) if (p.bot) for (const item of botShop(m, p.id)) purchase(p, item, rulesOf(m.config).banned, n => priced(m.config, n), balanceOf(m.config))
  fx.push({ e: 'state' })
}

/**
 * The supply stop before the first round, for a match that has one. Buying there is for players with an account: a guest
 * is counted as ready from the start, so nobody waits for someone who has nothing to do but choose a tank.
 * In a match that began without a wait in its room the stop is also where the tank is chosen, so there a guest is not
 * counted as ready: they say so themselves, and with nobody there who may buy the clock is a short one.
 */
function openFirstShop(m: Match, now: number, fx: Effect[]): void {
  for (const p of m.players) {
    // nothing left over from a match before this one is shown as a round played
    p.roundDmg = 0; p.roundKills = 0; p.roundEarned = 0
    // a banned shell is not shown in a kit it will be taken out of
    for (const id of rulesOf(m.config).banned) p.ammo[id] = 0
  }
  m.lastSurvivor = null
  m.lastTeam = null
  m.ready = noLobby(m.config) ? [] : m.players.filter(p => !p.bot && !p.member).map(p => p.id)
  openShop(m, now, fx)
  if (!humansOn(m).some(p => p.member)) m.turnEndsAt = now + PICK_SECS * 1000
}

/** Moves to the next player who can act, applying start-of-turn effects; ends the round if nobody can. */
function advance(m: Match, now: number, fx: Effect[]): void {
  const w = m.world!
  const len = m.order.length
  for (let guard = 0; guard <= len; guard++) {
    if (m.turn >= 0 && roundOver(m)) return endRound(m, now, fx)
    let found = -1
    // every place in the order that comes round on the way to the next turn, the one that gets it last
    const passed: string[] = []
    for (let i = 1; i <= len && found < 0; i++) {
      const idx = (((m.turn + i) % len) + len) % len
      const p = playerOf(m, m.order[idx]), t = tankOf(m, m.order[idx])
      passed.push(m.order[idx])
      if (p && t && t.alive && (p.bot || p.connected)) found = idx
    }
    if (found < 0) {
      // Nobody can act. If someone is here to see it, the round is over; if every human has
      // dropped, hold the match as it is until one of them comes back.
      if (humansOn(m).length > 0) return endRound(m, now, fx)
      m.phase = 'playing'
      m.turnEndsAt = now + m.config.turnSecs * 1000
      fx.push({ e: 'state' })
      return
    }
    m.turn = found
    delete m.spotted
    m.turnsThisRound = (m.turnsThisRound ?? 0) + 1
    if (m.nextWind) {
      const rng = makeRng(m.crateRng ?? m.seed)
      w.wind = m.nextWind
      m.nextWind = shiftWind(w.wind, rng, mapPhysics(m.config))
      m.crateRng = rng.state()
    }
    if (m.turnsThisRound > SUDDEN_RULE[rulesOf(m.config).sudden] * len) {
      // sudden death: the sea climbs every turn and anything under it starts to drown
      w.water = (w.water ?? WATER_LEVEL) + SEA_RISE
      const events: SimEvent[] = []
      for (const t of w.tanks) if (t.alive && t.pos.y < w.water - 0.4) events.push(...hurt(t, DROWN_DAMAGE, '', 0))
      if (events.length) fx.push({ e: 'burn', events })
      if (roundOver(m)) continue
    }
    if (m.weather === 'storm') {
      if (m.bolt) {
        // the strike that was marked last turn
        const at = m.bolt, y = heightAt(w.terrain, at.x, at.z), events: SimEvent[] = [{ k: 'bolt', t: 0, pos: { x: at.x, y, z: at.z } }]
        m.bolt = undefined
        events.push({ k: 'terrain', t: 0, ...crater(w.terrain, at.x, at.z, 6, 3) })
        for (const t of w.tanks) {
          const d = Math.hypot(t.pos.x - at.x, t.pos.z - at.z)
          if (t.alive && d < BOLT_RADIUS) events.push(...hurt(t, Math.round(BOLT_DAMAGE * (1 - d / BOLT_RADIUS)), '', 0))
        }
        events.push(...settleTanks(w, 0, ''))
        fx.push({ e: 'burn', events })
        if (roundOver(m)) continue
      } else if (m.turnsThisRound % BOLT_EVERY === 0) {
        // lightning looks for the highest ground
        const tr = w.terrain
        let top = 0
        for (let i = 1; i < tr.h.length; i++) if (tr.h[i] > tr.h[top]) top = i
        const cell = (2 * HALF) / (tr.n - 1)
        m.bolt = { x: (top % tr.n) * cell - HALF, z: Math.floor(top / tr.n) * cell - HALF }
      }
    }
    if (m.charges?.length) {
      // a Slow Fuse goes off as its owner's turn begins; one whose owner is out or away, as their turn is passed over
      for (const id of passed) blowCharges(m, id, fx)
      if (roundOver(m)) continue
    }
    for (const f of m.fires) f.turnsLeft--
    m.fires = m.fires.filter(f => f.turnsLeft > 0)
    for (const f of m.fields ?? []) f.turnsLeft--
    setFields(m, (m.fields ?? []).filter(f => f.turnsLeft > 0))
    const tank = tankOf(m, m.order[found])!, player = playerOf(m, m.order[found])!
    if (!tank.alive) continue
    // the hill and the prize are several turns' drive away, so each turn brings a fresh share of fuel
    if (tank.tankful !== undefined) tank.fuel = Math.min(tank.tankful, tank.fuel + HILL_FUEL)
    touchPrize(m, tank.id, true)
    if (m.hill && Math.hypot(tank.pos.x - m.hill.x, tank.pos.z - m.hill.z) <= m.hill.r) {
      const rewards = modeRewards(m.config.mode, balanceOf(m.config))
      player.score += rewards.hillScore
      player.money += rewards.hillCash
    }
    const balance = balanceOf(m.config)
    const mend = upgradeDef('mender', balance).step * (player.upgrades?.mender ?? 0) + tankDef(player.body, balance).mend
    if (mend) tank.hp = Math.max(tank.hp, Math.min(tank.max ?? TANK_HP, tank.hp + mend))
    const maxHull = tank.max ?? TANK_HP
    if (player.items.repair > 0 && maxHull - tank.hp >= gearEffect('repair', 'threshold', balance)) {
      player.items.repair--
      tank.hp = Math.min(maxHull, tank.hp + gearEffect('repair', 'points', balance))
    }
    const cell = cellOf(w.terrain, tank.pos.x, tank.pos.z)
    const fire = m.fires.find(f => f.cells.includes(cell))
    if (fire) {
      // a heat lining may leave nothing of it
      const events = hurt(tank, fireDamage(tank, fire.damage, balanceOf(m.config)), fire.by, 0)
      award(m, events)
      fx.push({ e: 'burn', events })
      if (!tank.alive) continue
    }
    const crateRule = CRATE_RULE[rulesOf(m.config).crates]
    if ((m.crates?.length ?? 0) < crateRule.max) {
      const rng = makeRng(m.crateRng ?? m.seed), drop = rng.next() < crateRule.chance
      m.crateRng = rng.state()
      if (drop) dropCrate(m)
    }
    m.phase = 'playing'
    // someone who is not playing their turns does not get to hold everyone up for the full clock
    m.turnWas = undefined
    m.turnEndsAt = now + ((player.idle ?? 0) >= 2 && !player.bot ? Math.min(IDLE_TURN_SECS, m.config.turnSecs) : m.config.turnSecs) * 1000
    fx.push({ e: 'state' })
    return
  }
  endRound(m, now, fx)
}

function afterShot(m: Match, now: number, fx: Effect[]): void {
  tripMines(m, fx)
  // the turn is over: what a Minelayer sowed in it is live from here on
  for (const k of m.mines ?? []) if (k.armed === false) delete k.armed
  // a decoy does not outlast the tank it was copying
  for (const t of m.world?.tanks ?? []) if (t.decoy && t.alive && !tankOf(m, t.decoy)?.alive) t.alive = false
  if (roundOver(m)) endRound(m, now, fx)
  else advance(m, now, fx)
}

/**
 * What was in the air has come down. After a real shot the turn passes; after a Spotting Round it goes back to the one
 * who fired it, with the clock where it stood. Someone who dropped out meanwhile gets no more than a dropped player does.
 */
function shotDone(m: Match, now: number, fx: Effect[]): void {
  const spot = m.spotting
  if (!spot) return afterShot(m, now, fx)
  delete m.spotting
  const p = playerOf(m, m.order[m.turn])
  const away = !!p && !p.bot && !p.connected
  m.phase = 'playing'
  // the short clock is only for as long as they stay away: back in time, they get what the turn still had
  m.turnWas = away && spot.left > DROP_GRACE_MS ? now + spot.left : undefined
  m.turnEndsAt = now + (away ? Math.min(spot.left, DROP_GRACE_MS) : spot.left)
  fx.push({ e: 'state' })
}

function shopDone(m: Match, now: number, fx: Effect[]): void {
  const here = humansOn(m)
  if (m.phase === 'shop' && here.length > 0 && here.every(p => m.ready.includes(p.id))) startRound(m, now, fx)
}

/** The first human is back after the room stood empty: restart the clock that was frozen. */
function resume(m: Match, now: number, fx: Effect[]): void {
  if (m.phase === 'shop') m.turnEndsAt = Math.max(m.turnEndsAt, now + 20000)
  if (m.phase !== 'playing') return
  const id = currentPlayerId(m)
  const p = id ? playerOf(m, id) : undefined, t = id ? tankOf(m, id) : undefined
  if (p && t && t.alive && (p.bot || p.connected)) m.turnEndsAt = now + m.config.turnSecs * 1000
  else advance(m, now, fx)
}

/** Back to the lobby with the same people, on the map most of them voted for. */
function rematch(m: Match, fx: Effect[]): void {
  if (mapVotesOpen(m.config)) m.config.map = leadingMap(mapCounts(m), m.config.map)
  delete m.votes
  // the bots that made up the numbers at an open game go: the next one waits for people again
  m.players = m.players.filter(p => (p.bot ? !m.config.queue : p.connected))
  for (const p of m.players) {
    // what the match won or lost goes with them into the next one
    if (p.bank !== undefined && p.stake !== undefined) p.bank = Math.min(MAX_BANK, Math.max(0, p.bank + p.money - p.stake))
    delete p.stake
    freshLoadout(p, m.config.cash)
  }
  Object.assign(m, { phase: 'lobby', world: null, round: 0, order: [], turn: 0, turnEndsAt: 0, fires: [], fields: [], charges: [], ready: [], lastSurvivor: null, crates: [], mines: [], lastTeam: null, nextWind: undefined, bases: undefined, prize: undefined, hill: undefined, bolt: undefined })
  fx.push({ e: 'state' })
}

/** Everyone still here has asked for another match, and there are enough of them to play one: nobody need wait for the host. */
function allWantAgain(m: Match): boolean {
  const here = humansOn(m)
  // at an open game one is enough: the table goes back to waiting for more
  return m.phase === 'over' && !m.config.tournament && here.length >= (m.config.queue ? 1 : 2) && here.every(p => m.votes?.[p.id]?.again)
}

/** An open game's roll-call is over once everyone with a seat has answered: it begins, if they are still enough to play. */
function allAnswered(m: Match, now: number, fx: Effect[]): string | null {
  if (!m.check || !m.players.every(p => m.check!.here.includes(p.id))) return null
  delete m.check
  delete m.startsAt
  // some may have gone while the rest answered: too few is a wait for more, not a game
  if (m.players.length < (queueOf(m.config.queue)?.min ?? 2)) return null
  return run(m, SYSTEM, { a: 'start' }, now, fx)
}

/**
 * An open game played in sides: nobody picked them, so they are made even by rank points as it begins. Someone without
 * a rank, and a bot, counts as a beginner. Ties go by seat, never by id, so a replay with stand-in ids splits the same way.
 */
function evenSides(m: Match): void {
  const seat = (i: number) => String(i).padStart(2, '0')
  const sides = balanceTeams(m.players.map((p, i) => ({ id: seat(i), points: (p.bot ? undefined : m.rank?.[p.id]) ?? BEGINNER })))
  m.players.forEach((p, i) => { p.team = sides[seat(i)] })
}

function run(m: Match, by: string, action: Action, now: number, fx: Effect[]): string | null {
  const sys = by === SYSTEM
  const me = playerOf(m, by)
  const host = !!me && by === m.hostId
  const inLobby = m.phase === 'lobby'
  const myTurn = m.phase === 'playing' && currentPlayerId(m) === by
  // a tournament duel is played as it was set up: nobody changes the rules, adds a bot, or plays it twice
  if (m.config.tournament && ['config', 'addBot', 'kick', 'sides', 'map', 'rematch', 'vote', 'start'].includes(action.a) && !sys) return 'not in a tournament match'
  // a club match is played as the two clubs agreed it, and once: the host starts it and nothing more, and nobody changes sides
  if (m.config.clubMatch && !sys && (['config', 'addBot', 'kick', 'sides', 'map', 'rematch', 'vote'].includes(action.a) || (action.a === 'setup' && action.team !== undefined))) return 'not in a club match'

  switch (action.a) {
    case 'pick': {
      // someone watching names the round's winner: once, before the first shot, for a point that buys nothing
      if (sys || me) return 'only for those watching'
      if (m.phase !== 'playing' || (m.turnsThisRound ?? 0) > 1) return 'the round is under way'
      if (m.picks?.[by]) return 'already chosen'
      const target = m.world?.tanks.find(t => t.id === action.target && t.alive && !t.decoy && !t.target)
      if (!target || !playerOf(m, target.id)) return 'no such tank'
      const tallies = (m.watchers ??= {})
      if (!tallies[by]) {
        if (Object.keys(tallies).length >= MAX_WATCHER_TALLIES) {
          // room is made by dropping someone with nothing to lose: no points, and no call this round
          const idle = Object.keys(tallies).find(k => tallies[k].points === 0 && !m.picks?.[k])
          if (!idle) return 'the watcher list is full'
          delete tallies[idle]
        }
        const name = (typeof action.name === 'string' ? action.name : '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) || 'Watcher'
        tallies[by] = { name, points: 0 }
      }
      (m.picks ??= {})[by] = target.id
      fx.push({ e: 'state' })
      return null
    }
    case 'bank': {
      if (!sys || !inLobby) return 'not allowed'
      const p = playerOf(m, action.id)
      if (!p || p.bot) return 'not now'
      if (typeof action.money === 'number' && Number.isFinite(action.money)) { p.bank = Math.min(MAX_BANK, Math.max(0, Math.round(action.money))); p.member = true }
      else { delete p.bank; delete p.member }
      fx.push({ e: 'state' })
      return null
    }
    case 'seed': {
      // the server makes a fresh room into one duel of a tournament, for two named players
      if (!sys || !inLobby || m.players.length > 0 || m.config.tournament) return 'not allowed'
      m.allow = action.allow.slice(0, 2)
      m.config = { ...m.config, rounds: 3, turnSecs: 40, teams: false, open: false, mode: 'classic', size: 'full', campaign: null, daily: null, custom: false, tournament: { ...action.tournament } }
      return null
    }
    case 'queue': {
      const q = queueOf(action.id)
      if (!sys || !inLobby || m.players.length > 0 || m.config.tournament || !q) return 'not allowed'
      m.config = { ...m.config, ...m.modeBase, rounds: q.rounds, turnSecs: 40, teams: !!q.teams, open: true, mode: q.mode === 'day' ? modeOfDay(dayOf(now)) : 'classic', campaign: null, daily: null, custom: false, queue: q.id }
      delete m.modeBase
      applyModeDefaults(m)
      return null
    }
    case 'war': {
      // two sides on the room's own money and rules, off the public list: only the two clubs' people sit
      const war = cleanWar(action.war)
      if (!sys || !inLobby || m.players.length > 0 || m.config.tournament || m.config.queue || !war) return 'not allowed'
      m.config = { ...m.config, teams: true, open: false, mode: 'classic', campaign: null, daily: null, custom: false, bank: false, clubMatch: war }
      return null
    }
    case 'rank': {
      if (!sys || !inLobby || !m.config.queue) return 'not allowed'
      if (!playerOf(m, action.id) || !Number.isFinite(action.points)) return 'not now'
      ;(m.rank ??= {})[action.id] = action.points
      return null
    }
    case 'here': {
      if (!me || !inLobby || !m.check) return 'nothing to answer'
      if (!m.check.here.includes(by)) m.check.here.push(by)
      fx.push({ e: 'state' })
      return allAnswered(m, now, fx)
    }
    case 'fill': {
      const q = queueOf(m.config.queue), at = fillTime(m)
      if (!q || !me || !me.connected) return 'not now'
      if (at === undefined || now < at) return 'too soon to start against bots'
      // a kept seat has been waited out by now: nobody who is not here goes into the match
      m.players = m.players.filter(p => p.connected)
      const uneven = () => m.config.teams && m.players.filter(p => p.team === 0).length !== m.players.filter(p => p.team === 1).length
      while (m.players.length < q.seats && (m.players.length < q.min || uneven())) {
        const n = m.nextBot++
        m.players.push(newPlayer(m, `bot${n}`, BOT_NAMES[(n - 1) % BOT_NAMES.length], FILL_SKILL))
      }
      delete m.startsAt
      return run(m, SYSTEM, { a: 'start' }, now, fx)
    }
    case 'join': {
      if (!sys || typeof action.id !== 'string') return 'not allowed'
      const known = playerOf(m, action.id)
      const wasEmpty = humansOn(m).length === 0
      // in a club match the side is the club's, and whoever is of neither club has no seat
      const war = m.config.clubMatch, side = war ? warSide(war, action.club) : null
      if (known && war && inLobby && known.team !== side) {
        // whoever has left their club since they sat down, or changed sides, does not keep the seat
        m.players = m.players.filter(k => k !== known)
        if (m.check) m.check.here = m.check.here.filter(id => id !== known.id)
        fixHost(m)
        fx.push({ e: 'state' })
        return 'that room is a club match'
      }
      if (known) {
        known.connected = true
        if (m.away) delete m.away[known.id]
        if (wasEmpty) resume(m, now, fx)
        giveClockBack(m, known.id)
      } else if (!inLobby) return 'match already started'
      else if (war && side === null) return 'that room is a club match'
      else if (war && m.players.filter(k => k.team === side).length >= war.size) return 'that side is full'
      else if (m.players.length >= (queueOf(m.config.queue)?.seats ?? MAX_PLAYERS)) return 'room is full'
      else if (m.check && !m.held?.[action.id]) return 'that game is starting'
      else if (m.config.daily && humansIn(m) >= 1) return 'that room is a daily challenge'
      else if (m.allow && !m.allow.includes(action.id)) return 'that room is for a tournament match'
      else {
        const p = newPlayer(m, action.id, cleanName(action.name) || 'Player', 0)
        m.players.push(p)
        // back after a reload: the seat is as they left it
        const was = m.held?.[action.id]
        // seats too old to give back are forgotten, so the note cannot grow for ever
        for (const [id, seat] of Object.entries(m.held ?? {})) if (id !== action.id && now - seat.at >= SEAT_HOLD_MS) delete m.held![id]
        if (was && now - was.at < SEAT_HOLD_MS) {
          if (!m.players.some(k => k !== p && k.color === was.color)) p.color = was.color
          p.body = was.body
          if (m.config.teams && was.team !== undefined) p.team = was.team
          if (was.host) m.hostId = p.id
        }
        if (m.held) delete m.held[action.id]
        if (side !== null) p.team = side
      }
      fixHost(m)
      fx.push({ e: 'state' })
      return null
    }
    case 'leave':
    case 'connected': {
      // at an open game's table a player may give up their own seat: pressing Leave is not a dropped connection, and is not waited for
      if (!sys && !(action.a === 'leave' && action.id === by && inLobby && m.config.queue)) return 'not allowed'
      const p = playerOf(m, action.id)
      if (!p) return null
      const on = action.a === 'connected' && action.on
      const wasEmpty = humansOn(m).length === 0
      if (on) {
        p.connected = true
        if (m.away) delete m.away[p.id]
        if (wasEmpty && !p.bot) resume(m, now, fx)
        giveClockBack(m, p.id)
      }
      else if (inLobby) {
        if (!p.bot) (m.held ??= {})[p.id] = { color: p.color, body: p.body, team: p.team, host: p.id === m.hostId, at: now }
        // at an open game a connection that went is not yet a seat given up: it is kept a short while
        if (m.config.queue && action.a === 'connected' && !p.bot) { p.connected = false; (m.away ??= {})[p.id] ??= now + SEAT_GRACE }
        else m.players = m.players.filter(k => k !== p)
        // an answer to the roll-call goes with the seat
        if (m.check) m.check.here = m.check.here.filter(id => id !== p.id)
      }
      else p.connected = false
      // someone who has gone has no say in the next match, and the rest need not wait for them
      if (!on && m.votes) delete m.votes[p.id]
      fixHost(m)
      if (!on && allWantAgain(m)) { rematch(m, fx); return null }
      if (!on && m.phase === 'playing' && currentPlayerId(m) === p.id) {
        // a reload or a network blip must not cost the turn: shorten the clock instead of skipping
        if (m.turnEndsAt > now + DROP_GRACE_MS) m.turnWas ??= m.turnEndsAt
        m.turnEndsAt = Math.min(m.turnEndsAt, now + DROP_GRACE_MS)
        fx.push({ e: 'state' })
      }
      else if (!on && m.phase === 'shop') { shopDone(m, now, fx); fx.push({ e: 'state' }) }
      else fx.push({ e: 'state' })
      return null
    }
    case 'setup': {
      // the tank and its look can still be changed in the supply stop before the first round; the name and the side cannot
      if (!me || !(inLobby || preMatch(m))) return 'not now'
      if (!inLobby && (action.name !== undefined || action.team !== undefined)) return 'not now'
      if (action.color !== undefined) {
        if (!PALETTE.includes(action.color) || m.players.some(p => p !== me && p.color === action.color)) return 'colour not available'
      }
      if (action.body !== undefined && !(Number.isInteger(action.body) && action.body >= 0 && action.body < BODIES.length)) return 'no such tank'
      if (action.team !== undefined && (!m.config.teams || ![0, 1].includes(action.team))) return 'no such side'
      if (action.team !== undefined) me.team = action.team as 0 | 1
      if (action.name !== undefined) me.name = cleanName(action.name) || me.name
      if (action.color !== undefined) me.color = action.color
      if (action.body !== undefined) me.body = action.body
      // Paint is looks only. Which schemes a player has earned is kept in their browser, so it cannot be
      // checked here and is not: anything that is not a whole number 0..5 is simply ignored.
      if (Number.isInteger(action.paint) && action.paint! >= 0 && action.paint! <= 6) me.paint = action.paint
      if (Number.isInteger(action.top) && action.top! >= 0 && action.top! <= 3) me.top = action.top
      if (Number.isInteger(action.gear) && action.gear! >= 0 && action.gear! <= 3) me.gear = action.gear
      fx.push({ e: 'state' })
      return null
    }
    case 'config': {
      if (!host || !inLobby) return 'only the host can do that'
      const c = action.config ?? {}
      const oldMode = m.config.mode ?? 'classic', oldBalance = balanceOf(m.config)
      if (typeof c.map === 'string' && MAPS.includes(c.map)) m.config.map = c.map
      if (c.size === 'full' || c.size === 'compact') m.config.size = c.size
      if (typeof c.open === 'boolean') m.config.open = c.open
      if (MODES.includes(c.mode as Mode)) m.config.mode = c.mode
      // the daily challenge is today's (or, around midnight, yesterday's): never a day picked to suit
      if (c.daily === null) m.config.daily = null
      else if (isDay(c.daily) && (c.daily === dayOf(now) || c.daily === dayOf(now - 86_400_000)) && humansIn(m) <= 1) m.config.daily = c.daily
      // the weekly twist likewise: this week's, or last week's for a day after it turns
      else if (isWeek(c.daily) && (c.daily === weekKey(now) || c.daily === weekKey(now - 86_400_000)) && humansIn(m) <= 1) m.config.daily = c.daily
      if (c.campaign === null) m.config.campaign = null
      else if (Number.isInteger(c.campaign) && c.campaign! >= 0 && c.campaign! < 10) m.config.campaign = c.campaign
      if (oldMode !== (m.config.mode ?? 'classic') || oldBalance !== balanceOf(m.config)) applyModeDefaults(m)
      const defaults = modeSetup(m.config.mode, balanceOf(m.config))
      if (typeof c.rounds === 'number' && Number.isFinite(c.rounds)) {
        m.config.rounds = c.rounds === defaults.rounds ? c.rounds : Math.min(10, Math.max(3, Math.round(c.rounds)))
        if (m.modeBase) m.modeBase.rounds = m.config.rounds
      }
      if (typeof c.turnSecs === 'number' && Number.isFinite(c.turnSecs)) {
        m.config.turnSecs = c.turnSecs === defaults.turnSecs ? c.turnSecs : Math.min(90, Math.max(15, Math.round(c.turnSecs)))
        if (m.modeBase) m.modeBase.turnSecs = m.config.turnSecs
      }
      if (c.rules && typeof c.rules === 'object') {
        const next = rulesOf(m.config), given = c.rules as Partial<Record<keyof Rules, unknown>>
        for (const key of ['gravity', 'wind', 'crates', 'sudden', 'weather', 'buildings', 'friendly'] as const) {
          if ((RULE_CHOICES[key] as readonly unknown[]).includes(given[key])) (next[key] as string) = given[key] as string
        }
        // the plain shell can never be banned, or a tank could be left with nothing to fire
        if (Array.isArray(given.banned)) next.banned = WEAPON_IDS.filter(id => id !== 'slug' && (given.banned as unknown[]).includes(id))
        m.config.rules = next
      }
      if (typeof c.bank === 'boolean') m.config.bank = c.bank
      if (typeof c.arm === 'boolean') m.config.arm = c.arm
      if (typeof c.fun === 'boolean') m.config.fun = c.fun
      if (typeof c.cash === 'number' && (CASH_CHOICES.includes(c.cash) || c.cash === defaults.cash)) {
        m.config.cash = c.cash
        if (m.modeBase) m.modeBase.cash = c.cash
        for (const p of m.players) p.money = c.cash
      }
      if (typeof c.teams === 'boolean' && c.teams !== m.config.teams) {
        m.config.teams = c.teams
        m.players.forEach((p, i) => { if (c.teams) p.team = (i % 2) as 0 | 1; else delete p.team })
      }
      fx.push({ e: 'state' })
      return null
    }
    case 'addBot': {
      if (!host || !inLobby) return 'only the host can do that'
      if (m.players.length >= MAX_PLAYERS) return 'room is full'
      if (![1, 2, 3].includes(action.skill)) return 'no such skill'
      const n = m.nextBot++
      m.players.push(newPlayer(m, `bot${n}`, BOT_NAMES[(n - 1) % BOT_NAMES.length], action.skill))
      fx.push({ e: 'state' })
      return null
    }
    case 'kick': {
      if (!host || !inLobby) return 'only the host can do that'
      if (action.target === by || !playerOf(m, action.target)) return 'cannot kick that seat'
      m.players = m.players.filter(p => p.id !== action.target)
      fx.push({ e: 'state' })
      return null
    }
    case 'sides': {
      if (!host || !inLobby) return 'only the host can do that'
      const given = action.sides
      if (!m.config.teams || !given || typeof given !== 'object' || Array.isArray(given)) return 'no such side'
      // checked in full before anyone is moved, so a refusal changes nothing
      const next = new Map(m.players.map(p => [p.id, p.team]))
      for (const [id, side] of Object.entries(given)) {
        if (!next.has(id)) return 'no such tank'
        if (side !== 0 && side !== 1) return 'no such side'
        next.set(id, side)
      }
      const sides = [...next.values()]
      if (!sides.includes(0) || !sides.includes(1)) return 'both sides need a tank'
      for (const p of m.players) p.team = next.get(p.id)
      fx.push({ e: 'state' })
      return null
    }
    case 'map': {
      if (!host || !inLobby) return 'only the host can do that'
      if (action.data === null) { m.customMap = undefined; m.config.custom = false }
      else if (!decodeMap(action.data)) return 'that is not a map'
      else { m.customMap = action.data; m.config.custom = true }
      fx.push({ e: 'state' })
      return null
    }
    case 'start': {
      // the server itself starts a tournament duel
      if (!(host || (sys && (m.config.tournament || m.config.queue))) || !inLobby) return 'only the host can start'
      syncQueueMode(m, now)
      const day = m.config.daily
      if (day) {
        // the day's match is played exactly as set, whatever was changed in the lobby after choosing it:
        // its score goes on a public table, so the rules, the map, the bots and the kit are not the browser's to pick
        const people = m.players.filter(p => !p.bot)
        if (people.length !== 1) return 'the daily challenge is for one player'
        const set = dailySetup(day)
        m.config = { ...m.config, ...set.config, custom: false }
        m.customMap = undefined
        m.players = people
        m.nextBot = 1
        for (const skill of set.bots) { const n = m.nextBot++; m.players.push(newPlayer(m, `bot${n}`, BOT_NAMES[(n - 1) % BOT_NAMES.length], skill)) }
        for (const p of m.players) freshLoadout(p, m.config.cash)
        // one match a day, the same for everyone: the day decides every roll
        m.seed = dailySeed(day)
        m.rngState = m.seed
        m.crateRng = (m.seed ^ 0x9e3779b9) >>> 0
      }
      if (m.config.clubMatch && m.players.filter(p => p.team === 0).length !== m.players.filter(p => p.team === 1).length) return 'both sides need the same number'
      // one player a side could settle a match their clubs meant to play as teams
      if (m.config.clubMatch && m.players.length < 4) return 'a club match needs at least two a side'
      if (m.config.mode === 'range' ? m.players.length !== 1 : m.players.length < 2) return m.config.mode === 'range' ? 'the range is for one player' : 'need at least two players'
      if (m.config.queue && m.config.teams && m.players.length >= 2) evenSides(m)
      if (m.config.teams && new Set(m.players.map(p => p.team)).size < 2) return 'both sides need a tank'
      // a logged-in player brings what their account holds, if that is more than the room gives everyone
      delete m.banked
      delete m.votes
      for (const p of m.players) {
        delete p.stake
        if (p.bot || p.bank === undefined || !bankOn(m.config)) continue
        if (p.bank > p.money) { p.money = p.bank; m.banked = true }
        p.stake = p.money
      }
      m.round = 0
      // with someone there who may buy, the match opens in the supply stop; with only guests and bots it begins at once,
      // unless it had no room to pick a tank in
      if (armOn(m.config) && (noLobby(m.config) || humansOn(m).some(p => p.member))) openFirstShop(m, now, fx)
      else startRound(m, now, fx)
      return null
    }
    case 'aim': {
      if (!me || !myTurn) return 'not your turn'
      if (!validAim(me, action.aim)) return 'bad aim'
      const t = tankOf(m, by)!
      const { heading, elevation, power, weapon } = action.aim
      Object.assign(t, { heading, elevation, power, weapon })
      fx.push({ e: 'aim', id: by, aim: { heading, elevation, power, weapon } })
      return null
    }
    case 'drive': {
      if (!me || !myTurn) return 'not your turn'
      const t = tankOf(m, by)!
      if (t.alive && bogged(m.world!, t)) return 'stuck in a bog'
      if (!driveTank(m.world!, by, action.dx, action.dz)) return 'cannot drive there'
      fx.push({ e: 'moved', id: by, pos: { ...t.pos }, fuel: t.fuel })
      tripMines(m, fx)
      if (touchPrize(m, by)) fx.push({ e: 'state' })
      // driving onto a mine can end the turn, or the round
      if (!t.alive) afterShot(m, now, fx)
      else if (roundOver(m)) endRound(m, now, fx)
      return null
    }
    case 'use': {
      if (!me || !myTurn) return 'not your turn'
      const item = action.item
      if (typeof item !== 'string' || !GEAR.includes(item)) return 'no such gear'
      if (!((me.items[item] ?? 0) > 0)) return 'you have none of those'
      const w = m.world!, t = tankOf(m, by)
      // a turn is never a wreck's, but nothing here is taken on trust
      if (!t || !t.alive) return 'not your turn'
      const balance = balanceOf(m.config)
      if (item === 'teleport') {
        const to = openGround(m, action.x, action.z, by)
        if (!to) return 'cannot land there'
        if (!gearInRange(item, t.pos, to.x, to.z, balance)) return 'too far away, or not open ground'
        t.pos = { x: to.x, y: heightAt(w.terrain, to.x, to.z), z: to.z }
        t.moved = true
        me.items.teleport--
        fx.push({ e: 'moved', id: by, pos: { ...t.pos }, fuel: t.fuel })
        tripMines(m, fx)
        touchPrize(m, by)
        if (!t.alive) afterShot(m, now, fx)
        else { if (roundOver(m)) endRound(m, now, fx); else fx.push({ e: 'state' }) }
      } else if (item === 'calm') {
        const remaining = 1 - gearEffect(item, 'percent', balance) / 100
        w.wind = remaining ? { x: w.wind.x * remaining, y: w.wind.y * remaining, z: w.wind.z * remaining } : { x: 0, y: 0, z: 0 }
        me.items.calm--
        fx.push({ e: 'state' })
      } else if (item === 'decoy') {
        const to = openGround(m, action.x, action.z, '')
        if (!to || !gearInRange(item, t.pos, to.x, to.z, balance)) return 'too far away, or not open ground'
        w.tanks = w.tanks.filter(k => !(k.decoy === by))
        w.tanks.push({
          id: `decoy:${by}`, decoy: by, pos: { x: to.x, y: heightAt(w.terrain, to.x, to.z), z: to.z }, hp: gearEffect(item, 'points', balance), shield: 0, chutes: 0, fuel: 0, alive: true,
          heading: t.heading, elevation: t.elevation, power: 50, weapon: 'slug',
        })
        me.items.decoy--
        fx.push({ e: 'state' })
      } else if (item === 'flare') {
        if (crateCap(m.config) <= 0) return 'no crates in this match'
        if ((m.crates?.length ?? 0) >= crateCap(m.config)) return 'as many crates are out as there can be'
        const to = openGround(m, action.x, action.z, '')
        if (!to || !gearInRange(item, t.pos, to.x, to.z, balance)) return 'too far away, or not open ground'
        // nor on top of a crate that is there already
        if ((m.crates ?? []).some(c => Math.hypot(c.x - to.x, c.z - to.z) < FLARE_CLEAR)) return 'too far away, or not open ground'
        m.crates = [...(m.crates ?? []), { id: m.nextCrate = (m.nextCrate ?? 1) + 1, x: to.x, z: to.z }]
        me.items.flare--
        fx.push({ e: 'state' })
      } else if (item === 'discharger') {
        // the turn change that follows this turn's shot takes one off straight away, as it does for the shell
        setFields(m, [...(m.fields ?? []), { kind: 'smoke', x: t.pos.x, y: t.pos.y, z: t.pos.z, r: dischargerRadius(balance), turnsLeft: gearEffect(item, 'rounds', balance) * living(m).length + 1 }])
        me.items.discharger--
        fx.push({ e: 'state' })
      } else if (item === 'cell') {
        // a fresh shield of its own size: never added to what is there, and no capacitor makes it bigger
        const points = gearEffect(item, 'points', balance)
        if (t.shield >= points) return 'your shield is at least that strong already'
        t.shield = points
        me.items.cell--
        fx.push({ e: 'state' })
      } else if (item === 'spotting') {
        const fired = Number(m.spotted ?? 0), limit = gearEffect(item, 'limit', balance)
        if (fired >= limit) return limit === 1 ? 'one spotting round a turn' : 'spotting limit reached'
        // the gun as it stands: the aim the player last showed, which was checked when it came in
        const aim: Aim = { heading: t.heading, elevation: t.elevation, power: t.power, weapon: t.weapon }
        if (![aim.heading, aim.elevation, aim.power].every(n => typeof n === 'number' && Number.isFinite(n)) || !Object.hasOwn(WEAPONS, aim.weapon)) return 'bad aim'
        me.items.spotting--
        m.spotted = fired + 1
        // it counts for nothing: no shot in anyone's record, no ranging, and nothing on the ground knows it came
        const events = spotShot(w, by, aim)
        let end = 0
        for (const e of events) end = Math.max(end, e.k === 'path' ? e.t + (e.pts.length / 3 - 1) * e.dt : e.t)
        const duration = Math.round((end + 1) * 1000) / 1000
        m.spotting = { left: Math.max(0, m.turnEndsAt - now) }
        m.phase = 'resolving'
        m.turnEndsAt = now + Math.round(duration * 1000)
        fx.push({ e: 'shot', shooter: by, aim, events, duration, spot: true })
      } else {
        if ((m.mines ?? []).some(k => Math.hypot(k.x - t.pos.x, k.z - t.pos.z) < 3)) return 'there is a mine here already'
        m.mines = [...(m.mines ?? []), { id: m.nextMine = (m.nextMine ?? 0) + 1, x: t.pos.x, z: t.pos.z, by,
          ...(balance?.gear?.mine ? {
            trigger: gearEffect('mine', 'trigger', balance),
            blast: gearEffect('mine', 'blast', balance),
            damage: gearEffect('mine', 'damage', balance),
          } : {}),
        }]
        me.items.mine--
        fx.push({ e: 'state' })
      }
      return null
    }
    case 'fire': {
      if (!me || !myTurn) return 'not your turn'
      if (!validAim(me, action.aim)) return 'bad aim'
      const { heading, elevation, power, weapon } = action.aim
      // a second lock on the ban: nothing banned leaves a barrel, however it got into the kit
      if (rulesOf(m.config).banned.includes(weapon)) return 'that shell is banned'
      const aim: Aim = { heading, elevation, power, weapon }
      if (weapon !== 'slug') me.ammo[weapon]--
      me.idle = 0
      m.rangeShots = (m.rangeShots ?? 0) + 1
      const mine = tankOf(m, by)
      const from = mine ? { ...mine.pos } : { x: 0, y: 0, z: 0 }, first = !mine?.shots, windNow = Math.hypot(m.world!.wind.x, m.world!.wind.z)
      if (mine) mine.shots = (mine.shots ?? 0) + 1
      const rng = makeRng(m.rngState)
      const shot = resolveShot(m.world!, by, aim, rng)
      m.rngState = rng.state()
      // crates are opened by the shell's own blasts, not by the mines a Sapper Charge sets off
      const pickups = collectCrates(m, by, shot)
      const sapped = sap(m, by, shot)
      const events = sapped.length ? [...shot, ...sapped].map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(k => k[0]) : shot
      award(m, events)
      shakePrize(m, events)
      // what this shot was worth, for the end-of-match table
      const st = (me.stats ??= { shots: 0, hits: 0, dmg: 0, best: 0, crates: 0 })
      const dealt = events.reduce((sum, e) => sum + (e.k === 'hit' && !allied(m, ownerOf(m, e.tank), by) && !tankOf(m, e.tank)?.decoy ? e.dmg : 0), 0)
      st.shots++
      if (dealt > 0) st.hits++
      st.dmg += dealt
      st.best = Math.max(st.best, dealt)
      st.crates += pickups.length
      noteShot((me.shooting ??= emptyShooting()), shotFacts(m, by, weapon, events, from, windNow, first))
      let end = 0
      for (const e of events) {
        end = Math.max(end, e.k === 'path' ? e.t + (e.pts.length / 3 - 1) * e.dt : e.t)
        // a fire burns until the turn has come round to everyone, as many times as its kind does
        if (e.k === 'fire') m.fires.push({ cells: e.cells, turnsLeft: Math.max(1, living(m).length * e.dur - (m.world!.wet ? 1 : 0)), by, damage: weaponEffect(weapon, FIRE_DAMAGE, balanceOf(m.config)) })
        // the turn change that follows the shot takes one off straight away
        if (e.k === 'field') setFields(m, [...(m.fields ?? []), { kind: e.kind, ...e.pos, r: e.r, turnsLeft: (e.kind === 'magnet' ? MAGNET_ROUNDS : e.kind === 'bog' ? BOG_ROUNDS : SMOKE_ROUNDS) * living(m).length + 1 }])
        if (e.k === 'drop' && e.kind === 'slowfuse') m.charges = [...(m.charges ?? []), { id: m.nextCharge = (m.nextCharge ?? 0) + 1, x: e.pos.x, z: e.pos.z, r: e.r, by }]
        // a Minelayer's mines lie idle until the turn is over, so the shot that sowed them trips none of them
        if (e.k === 'drop' && e.kind === 'minelayer') {
          // which way the ring is turned comes from a secret the server keeps, and is told to nobody: the flight everyone watched says nothing about where the mines lie
          const ring = ringTurn(m, by)
          for (const spot of sowSpots(m.world!, e.pos, ring)) {
            if ((m.mines ?? []).some(k => Math.hypot(k.x - spot.x, k.z - spot.z) < 3)) continue
            m.mines = [...(m.mines ?? []), { id: m.nextMine = (m.nextMine ?? 0) + 1, ...spot, by, armed: false, damage: weaponEffect('minelayer', MINE_DAMAGE, balanceOf(m.config)) }]
          }
        }
      }
      // the shot that settles the round is given room to be watched
      const final = roundOver(m)
      // a finisher is pictures and sound only: all it changes is how long the next turn waits
      const finish = finishFor(m, by, events, (action as { finish?: unknown }).finish)
      const duration = Math.round((end + 1.5 + (final ? 2.5 : 0) + (finish ? FINISH_SECS : 0)) * 1000) / 1000
      m.phase = 'resolving'
      m.turnEndsAt = now + Math.round(duration * 1000)
      fx.push({ e: 'shot', shooter: by, aim, events, duration, ...(pickups.length ? { pickups } : {}), ...(final ? { final } : {}), ...(finish ? { finish } : {}) })
      return null
    }
    case 'resolved': {
      if (!sys) return 'not allowed'
      if (m.phase === 'resolving') shotDone(m, now, fx)
      return null
    }
    case 'timeout': {
      if (!sys) return 'not allowed'
      if (m.phase === 'resolving') shotDone(m, now, fx)
      else if (m.phase === 'playing') {
        const idler = playerOf(m, currentPlayerId(m) ?? '')
        if (idler) idler.idle = (idler.idle ?? 0) + 1
        advance(m, now, fx)
      }
      else if (m.phase === 'shop') startRound(m, now, fx)
      else if (inLobby && m.config.queue) {
        // a seat kept for someone who dropped is given up when its time is out
        const late = m.players.filter(p => now >= (m.away?.[p.id] ?? Infinity))
        if (late.length) { m.players = m.players.filter(p => !late.includes(p)); fx.push({ e: 'state' }) }
        if (m.check) {
          // the roll-call may have been waiting for them alone
          if (now < m.check.until) return late.length ? allAnswered(m, now, fx) : null
          // whoever did not answer is left out; the rest play if they are still enough, and wait for more if not
          const here = m.check.here
          m.players = m.players.filter(p => here.includes(p.id))
          delete m.check
          delete m.startsAt
          fx.push({ e: 'state' })
          if (m.players.length >= (queueOf(m.config.queue)?.min ?? 2)) return run(m, SYSTEM, { a: 'start' }, now, fx)
        } else if (m.startsAt !== undefined && now >= m.startsAt) {
          m.check = { until: now + CHECK_MS, here: [] }
          fx.push({ e: 'state' })
        }
      }
      return null
    }
    case 'buy': {
      if (!me || m.phase !== 'shop') return 'the shop is closed'
      if (preMatch(m) && !me.member) return 'log in to buy before the first round'
      if (!purchase(me, action.item, rulesOf(m.config).banned, n => priced(m.config, n), balanceOf(m.config))) return 'cannot buy that'
      fx.push({ e: 'state' })
      return null
    }
    case 'undo': {
      if (!me || m.phase !== 'shop' || m.ready.includes(by)) return 'the shop is closed'
      if (!refund(me, balanceOf(m.config))) return 'nothing to take back'
      fx.push({ e: 'state' })
      return null
    }
    case 'ready': {
      if (!me || m.phase !== 'shop') return 'not now'
      if (!m.ready.includes(by)) m.ready.push(by)
      fx.push({ e: 'state' })
      shopDone(m, now, fx)
      return null
    }
    case 'rematch': {
      if (!host || m.phase !== 'over') return 'only the host can do that'
      rematch(m, fx)
      return null
    }
    case 'vote': {
      if (m.phase !== 'over') return 'the match is not over'
      if (!me || me.bot || !me.connected) return 'only for players in the match'
      if (action.again !== undefined && typeof action.again !== 'boolean') return 'bad vote'
      if (action.map !== undefined && !MAPS.includes(action.map)) return 'no such map'
      if (action.map !== undefined && !mapVotesOpen(m.config)) return 'the map is set for this room'
      // each vote stands in place of the last; one with nothing in it takes the vote back
      const vote: Vote = { ...(action.again ? { again: true } : {}), ...(action.map ? { map: action.map } : {}) }
      const votes = (m.votes ??= {})
      if (vote.again || vote.map) votes[by] = vote
      else delete votes[by]
      if (allWantAgain(m)) rematch(m, fx)
      else fx.push({ e: 'state' })
      return null
    }
    default:
      return 'unknown action'
  }
}

/**
 * The only way to change a match. `by` is a player id, or SYSTEM for the room.
 * Anything not allowed comes back as a single `reject` effect and changes nothing.
 */
export function apply(m: Match, by: string, action: Action, now: number): Effect[] {
  if (!action || typeof action !== 'object' || typeof action.a !== 'string') return [{ e: 'reject', to: by, why: 'bad message' }]
  const fx: Effect[] = []
  let why: string | null
  try {
    why = run(m, by, action, now, fx)
  } catch {
    why = 'bad message'
  }
  if (why) return [{ e: 'reject', to: by, why }]
  // an open game keeps its own clock: it runs while enough are seated, and only in the lobby
  const q = queueOf(m.config.queue)
  if (q) {
    const was = m.startsAt
    // the wait before bots may be asked for runs from when the table last got its first player
    if (m.phase !== 'lobby' || !m.players.some(p => !p.bot)) delete m.waiting
    else m.waiting ??= now
    // a kept seat is noted only while its player is away from the lobby
    for (const id of Object.keys(m.away ?? {})) if (m.phase !== 'lobby' || playerOf(m, id)?.connected !== false) delete m.away![id]
    if (m.away && !Object.keys(m.away).length) delete m.away
    // a rank goes with its seat
    for (const id of Object.keys(m.rank ?? {})) if (!playerOf(m, id)) delete m.rank![id]
    if (m.rank && !Object.keys(m.rank).length) delete m.rank
    // the mode of the day is the day's the game begins on, not the day the table was made
    if (m.phase === 'lobby' && syncQueueMode(m, now)) fx.push({ e: 'state' })
    if (m.phase !== 'lobby') { delete m.startsAt; delete m.check }
    // nobody is left to answer: the roll-call is off, and the table is anyone's again
    else if (m.check && !m.players.some(p => !p.bot && p.connected)) { delete m.check; delete m.startsAt }
    else if (!m.check) {
      const at = startTime(q, m.players.filter(p => !p.bot && p.connected).length, m.startsAt, now)
      if (at === undefined) delete m.startsAt
      else m.startsAt = at
    }
    if (m.startsAt !== was && !fx.some(e => e.e === 'state')) fx.push({ e: 'state' })
  }
  // several state changes in one action become a single broadcast, placed last
  const states = fx.filter(e => e.e === 'state') as Extract<Effect, { e: 'state' }>[]
  if (states.length <= 1) return fx
  const rest = fx.filter(e => e.e !== 'state')
  return [...rest, { e: 'state', terrain: states.some(s => s.terrain) || undefined }]
}
