import { isFinisher, type Finish } from './finish'
import { apply, type Action, type Match } from './match'
import type { Aim, Charge, Field, MapId, SimEvent, Struct, Tank, Vec3, Weather } from './types'

/** Replay codes: 8 characters, with no letters or digits that are easily mistaken for one another. */
export const REPLAY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const REPLAY_CODE = /^[A-HJKMNP-Z2-9]{8}$/
/** how many replays are kept; the oldest goes when a new one would make more */
export const MAX_REPLAYS = 500
/** one replay, as JSON text, may be no longer than this */
export const MAX_REPLAY_CHARS = 400_000

/** Who a tank in a replay belongs to. Ids are stand-ins made for the replay, not the room's own. */
export interface ReplayPlayer { id: string; name: string; color: number; body: number; bot: 0 | 1 | 2 | 3; team?: 0 | 1; /** looks only: paint scheme and what the tank carries; left out when plain */ paint?: number; top?: number; gear?: number }

/** Everything needed to show the shot that ended a round, to anyone, without the room it happened in. */
export interface ReplayData {
  v: 1
  /** when the shot was fired (ms) */
  at: number
  /** rounds completed before this one, and how many the match has */
  round: number
  rounds: number
  teams: boolean
  map: MapId
  /** which of the clear-weather skies the players saw; see clearSky */
  sky: number
  weather: Weather
  wind: Vec3
  water: number
  players: ReplayPlayer[]
  /** the tanks, buildings and ground as they were just before the shot */
  tanks: Tank[]
  structs: Struct[]
  fires: number[][]
  fields: Field[]
  /** Slow Fuses that lay on the ground; left out when there were none */
  charges?: Charge[]
  /** heights to 2 decimals, row by row */
  terrain: number[]
  shot: { shooter: string; aim: Aim; events: SimEvent[]; duration: number; /** the finisher the shot earned, on which tank and when; left out when it earned none */ finish?: Finish }
  /** the room had funny moments switched off, so the shot is shown with no shame moment; left out when they were on */
  serious?: true
}

export function randomReplayCode(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(8))): string {
  return [...bytes.slice(0, 8)].map(b => REPLAY_ALPHABET[b % REPLAY_ALPHABET.length]).join('')
}

/** A replay as the text that is stored, or null if it is too big to keep. */
export function packReplay(data: ReplayData): string | null {
  const text = JSON.stringify(data)
  return text.length <= MAX_REPLAY_CHARS ? text : null
}

/**
 * Adds a code to the list of kept replays, oldest first. Returns the new list and the codes that fell off the front.
 * A code already on the list keeps its place.
 */
export function admitReplay(order: readonly string[], code: string, max = MAX_REPLAYS): { order: string[]; dropped: string[] } {
  const next = order.includes(code) ? [...order] : [...order, code]
  const over = Math.max(0, next.length - max)
  return { order: next.slice(over), dropped: next.slice(0, over) }
}

// ---------- a whole match ----------

/**
 * Which set of rules a recorded match was played under. A whole match is kept as how it began and what was done, and is shown
 * by running the rules again, so a change to anything that decides how a match plays out (the rules, the shot physics, the
 * ground, the weapons and their numbers, what a bot buys) makes older records play out differently. Raise this with every
 * such change: records made under another number are refused, never played wrongly. tests/matchReplay.test.ts trips when one is missed.
 */
export const RULES_VERSION = 14
/** how many whole matches are kept; the oldest goes when a new one would make more */
export const MAX_MATCH_REPLAYS = 200
/** one whole match, as JSON text, may be no longer than this */
export const MAX_MATCH_REPLAY_CHARS = 200_000

/** One thing that was done: by whom, what, and when. In a stored replay the time is counted from the start of the match. */
export type MatchStep = [by: string, action: Action, at: number]

/** What a room writes down while a match is played. The ids in it are the room's own; it never leaves the room as it is. */
export interface Recording {
  /** the lobby as it stood when the host pressed start */
  setup: Match
  at: number
  steps: MatchStep[]
  /** roughly how long this would be as text */
  chars: number
  /** given up: it grew too long, or something was done that cannot be written down. Such a match is not offered for keeping */
  full?: true
}

/**
 * A whole match, for anyone with its code: the lobby as it stood at the start (seed, settings, players, a drawn map if one was
 * used) and every action that changed the match, in order. Players have stand-in ids and the room's code is not in it.
 */
export interface MatchReplay {
  v: 2
  kind: 'match'
  rules: number
  /** when the match began (ms) */
  at: number
  setup: Match
  steps: MatchStep[]
  /** a mark of how the match ended, so a run that came out differently is noticed */
  check: number
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * An action as it is written down: only the fields the rules read, so nothing else a browser put in the message is kept.
 * null means it is left out (a watcher's guess decides nothing); 'no' means it cannot be written down faithfully.
 */
function plain(a: Action): Action | null | 'no' {
  switch (a.a) {
    case 'start': case 'ready': case 'timeout': case 'resolved': case 'here': case 'fill': return { a: a.a }
    case 'aim': case 'fire': {
      const { heading, elevation, power, weapon } = a.aim
      if (!(num(heading) && num(elevation) && num(power) && typeof weapon === 'string')) return 'no'
      // the finisher a shot has armed goes with it; anything else in its place is no finisher, as it was to the rules
      const finish = a.a === 'fire' ? (a as { finish?: unknown }).finish : undefined
      return { a: a.a, aim: { heading, elevation, power, weapon }, ...(isFinisher(finish) ? { finish } : {}) }
    }
    case 'drive': return num(a.dx) && num(a.dz) ? { a: 'drive', dx: a.dx, dz: a.dz } : 'no'
    case 'use': return typeof a.item === 'string' ? { a: 'use', item: a.item, ...(num(a.x) && num(a.z) ? { x: a.x, z: a.z } : {}) } : 'no'
    case 'buy': return typeof a.item === 'string' ? { a: 'buy', item: a.item } : 'no'
    case 'undo': return { a: 'undo' }
    // a tank chosen in the supply stop before the first round: the body decides how the match plays, the rest is looks
    case 'setup': {
      const out: Extract<Action, { a: 'setup' }> = { a: 'setup' }
      for (const key of ['color', 'body', 'paint', 'top', 'gear'] as const) if (num(a[key])) out[key] = a[key]
      return a.name === undefined && a.team === undefined ? out : 'no'
    }
    // someone already in the match coming back: the name they give is not used
    case 'join': return typeof a.id === 'string' ? { a: 'join', id: a.id, name: '' } : 'no'
    case 'leave': return typeof a.id === 'string' ? { a: 'leave', id: a.id } : 'no'
    case 'connected': return typeof a.id === 'string' ? { a: 'connected', id: a.id, on: !!a.on } : 'no'
    case 'pick': return null
    default: return 'no'
  }
}

export function newRecording(setup: Match, now: number): Recording {
  return { setup, at: now, steps: [], chars: JSON.stringify(setup).length + 200 }
}

/**
 * Writes down an action the rules have just accepted. An aim preview only moves a gun, and the next preview or the shot
 * itself moves it again: so a preview is kept only when it is the last word before something else happens (a decoy copies
 * the gun's angle, a turn can run out with the gun where it was left). The rest changed nothing that lasted.
 */
export function record(rec: Recording, by: string, action: Action, now: number): void {
  if (rec.full) return
  const what = plain(action)
  if (what === null) return
  if (what === 'no') { rec.full = true; rec.steps = []; return }
  const last = rec.steps[rec.steps.length - 1]
  if ((what.a === 'aim' || what.a === 'fire') && last && last[1].a === 'aim' && last[0] === by) rec.chars -= JSON.stringify(rec.steps.pop()).length + 1
  const step: MatchStep = [by, what, now]
  rec.steps.push(step)
  rec.chars += JSON.stringify(step).length + 1
  if (rec.chars > MAX_MATCH_REPLAY_CHARS) { rec.full = true; rec.steps = [] }
}

/**
 * A short mark of how a match stands, made only of whole numbers that do not depend on who the players are. What each
 * player holds is in it, so a change to what a shop sells, a crate gives or a bot buys shows as surely as one to the shooting.
 */
export function matchFingerprint(m: Match): number {
  // the same text whatever order a kit was filled in, and nothing for what a player has none of
  const held = (kit: Partial<Record<string, number>> | undefined) => Object.keys(kit ?? {}).sort().flatMap(k => (kit![k] ? [`${k}:${kit![k] === Infinity ? 'all' : kit![k]}`] : [])).join()
  const text = JSON.stringify([
    m.phase, m.round, m.rngState, m.crateRng,
    m.players.map(p => [p.score, p.kills, p.money, p.stats?.shots ?? 0, p.stats?.hits ?? 0, p.stats?.dmg ?? 0, held(p.ammo), held(p.items), held(p.upgrades)]),
    (m.world?.tanks ?? []).map(t => [t.alive ? 1 : 0, Math.round(t.hp)]),
  ])
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** A whole match as the text that is stored, or null if it is too big to keep. */
export function packMatchReplay(data: MatchReplay): string | null {
  const text = JSON.stringify(data)
  return text.length <= MAX_MATCH_REPLAY_CHARS ? text : null
}

/** True for anything that says it is a whole-match replay, whatever rules it was made under. */
export function isMatchReplay(d: unknown): d is { kind: 'match'; rules: unknown } {
  return !!d && typeof d === 'object' && (d as { kind?: unknown }).kind === 'match'
}

export type MatchRun =
  | { ok: true; match: Match; /** for each round, the step that began it */ rounds: number[] }
  /** version: made under other rules. damaged: not a replay. differs: run again, it does not come out as it was played */
  | { ok: false; why: 'version' | 'damaged' | 'differs' }

/**
 * Runs a kept match through the rules: all of it, or only its first `upTo` steps. A replay made under other rules is
 * refused before anything is run. A full run must end as the match really ended, or it is refused too.
 */
export function runMatchReplay(r: MatchReplay, upTo?: number): MatchRun {
  if (!isMatchReplay(r) || typeof r.rules !== 'number') return { ok: false, why: 'damaged' }
  if (r.rules !== RULES_VERSION) return { ok: false, why: 'version' }
  try {
    if (r.v !== 2 || !num(r.at) || !Array.isArray(r.steps) || !r.setup || r.setup.phase !== 'lobby' || r.setup.world !== null || !Array.isArray(r.setup.players)) return { ok: false, why: 'damaged' }
    const match = structuredClone(r.setup), rounds: number[] = []
    const n = upTo === undefined ? r.steps.length : Math.max(0, Math.min(r.steps.length, upTo))
    for (let i = 0; i < n; i++) {
      const step = r.steps[i]
      if (!Array.isArray(step) || typeof step[0] !== 'string' || !num(step[2])) return { ok: false, why: 'damaged' }
      const fx = apply(match, step[0], step[1], r.at + step[2])
      if (fx.some(e => e.e === 'reject')) return { ok: false, why: 'differs' }
      if (fx.some(e => e.e === 'state' && e.terrain)) rounds.push(i)
    }
    if (upTo === undefined && (match.phase !== 'over' || matchFingerprint(match) !== r.check)) return { ok: false, why: 'differs' }
    return { ok: true, match, rounds }
  } catch {
    return { ok: false, why: 'damaged' }
  }
}
