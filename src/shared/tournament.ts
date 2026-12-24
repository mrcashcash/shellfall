import { champion, makeBracket, report, MAX_FIELD, type Bracket, type Duel } from './bracket'
import type { Rng } from './rng'

/** how long a tournament room waits for its two players before the match is given away */
export const FORFEIT_MS = 4 * 60_000

export interface CupDuel extends Duel { /** when its room was opened */ opened?: number }
export interface Cup {
  code: string
  title: string
  host: string
  status: 'signup' | 'running' | 'done'
  created: number
  entrants: { id: string; name: string }[]
  bracket: { rounds: CupDuel[][] } | null
}
/** A room the server must now create for a duel. */
export interface Opening { room: string; round: number; slot: number; players: [string, string] }

export function newCup(code: string, title: string, host: string, hostName: string, now: number): Cup {
  return { code, title: title.trim().slice(0, 40) || 'Tournament', host, status: 'signup', created: now, entrants: [{ id: host, name: hostName }], bracket: null }
}

/** Signs a player up. Null on success (or if they already were), otherwise why not. */
export function joinCup(c: Cup, id: string, name: string): string | null {
  if (c.entrants.some(e => e.id === id)) return null
  if (c.status !== 'signup') return 'that tournament has already started'
  if (c.entrants.length >= MAX_FIELD) return 'that tournament is full'
  c.entrants.push({ id, name })
  return null
}

/** Rooms for every duel that has both players and no room yet. */
function open(c: Cup, nextRoom: () => string, now: number): Opening[] {
  const out: Opening[] = []
  c.bracket!.rounds.forEach((duels, round) => duels.forEach((d, slot) => {
    if (d.winner !== null || d.room !== null || d.a === null || d.b === null) return
    d.room = nextRoom()
    d.opened = now
    out.push({ room: d.room, round, slot, players: [d.a, d.b] })
  }))
  return out
}

/** The host starts it: the draw is made. Returns the rooms to create, or why it cannot start. */
export function startCup(c: Cup, by: string, rng: Rng, nextRoom: () => string, now: number): Opening[] | string {
  if (by !== c.host) return 'only the host can start the tournament'
  if (c.status !== 'signup') return 'that tournament has already started'
  if (c.entrants.length < 2) return 'a tournament needs two players or more'
  c.bracket = makeBracket(c.entrants.map(e => e.id), rng) as Bracket
  c.status = 'running'
  return open(c, nextRoom, now)
}

/** A duel is decided. Returns the rooms that can now be opened, or null if that result is not one this duel can have. */
export function resultCup(c: Cup, round: number, slot: number, winner: string, nextRoom: () => string, now: number): Opening[] | null {
  if (c.status !== 'running' || !c.bracket || !report(c.bracket, round, slot, winner)) return null
  if (champion(c.bracket)) { c.status = 'done'; return [] }
  return open(c, nextRoom, now)
}

/** Duels whose room has been open too long without a result. The server asks each room who turned up. */
export function forfeits(c: Cup, now: number): { round: number; slot: number; room: string }[] {
  if (c.status !== 'running' || !c.bracket) return []
  return c.bracket.rounds.flatMap((duels, round) => duels.flatMap((d, slot) =>
    d.winner === null && d.room !== null && now - (d.opened ?? now) >= FORFEIT_MS ? [{ round, slot, room: d.room }] : []))
}

export interface CupView {
  code: string
  title: string
  status: Cup['status']
  players: string[]
  /** `live`: being played now. Room codes are not here: only the two who play in a room are told it */
  rounds: { a: string | null; b: string | null; winner: 'a' | 'b' | null; live: boolean; bye: boolean }[][]
  champion: string | null
  /** for the one who asked: are they the host, are they in it, and the room they play in next */
  host: boolean
  entered: boolean
  yourRoom: string | null
}

/** What anyone may see: names, never ids. */
export function viewCup(c: Cup, asker?: string): CupView {
  const name = (id: string | null) => (id === null ? null : c.entrants.find(e => e.id === id)?.name ?? 'A player')
  const rounds = (c.bracket?.rounds ?? []).map((duels, round) => duels.map(d => ({
    a: name(d.a), b: name(d.b), winner: d.winner === null ? null : d.winner === d.a ? 'a' as const : 'b' as const,
    live: d.winner === null && d.room !== null, bye: round === 0 && d.b === null,
  })))
  const mine = asker && c.bracket ? c.bracket.rounds.flat().find(d => d.winner === null && d.room !== null && (d.a === asker || d.b === asker)) : undefined
  return {
    code: c.code, title: c.title, status: c.status, players: c.entrants.map(e => e.name), rounds,
    champion: c.bracket ? name(champion(c.bracket)) : null,
    host: asker === c.host, entered: !!asker && c.entrants.some(e => e.id === asker), yourRoom: mine?.room ?? null,
  }
}
