import type { Aim, Field, MapId, SimEvent, Struct, Tank, Vec3, Weather } from './types'

/** Replay codes: 8 characters, with no letters or digits that are easily mistaken for one another. */
export const REPLAY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const REPLAY_CODE = /^[A-HJKMNP-Z2-9]{8}$/
/** how many replays are kept; the oldest goes when a new one would make more */
export const MAX_REPLAYS = 500
/** one replay, as JSON text, may be no longer than this */
export const MAX_REPLAY_CHARS = 400_000

/** Who a tank in a replay belongs to. Ids are stand-ins made for the replay, not the room's own. */
export interface ReplayPlayer { id: string; name: string; color: number; body: 0 | 1 | 2 | 3; bot: 0 | 1 | 2 | 3; team?: 0 | 1 }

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
  /** which of the four clear-weather skies the players saw */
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
  /** heights to 2 decimals, row by row */
  terrain: number[]
  shot: { shooter: string; aim: Aim; events: SimEvent[]; duration: number }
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
