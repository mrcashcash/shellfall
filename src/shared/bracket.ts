import type { Rng } from './rng'

/** One meeting of two players. A null seat is not yet known, or in round one is a bye. */
export interface Duel { a: string | null; b: string | null; winner: string | null; room: string | null }
/** A knock-out: rounds[0] is the first round, the last round is the final. */
export interface Bracket { rounds: Duel[][] }

export const MIN_FIELD = 2, MAX_FIELD = 16

/** Draws a knock-out for 2 to 16 players. A short field gets byes, spread so that nobody meets an empty seat twice. */
export function makeBracket(ids: string[], rng: Rng): Bracket {
  if (ids.length < MIN_FIELD || ids.length > MAX_FIELD) throw new Error('a tournament takes 2 to 16 players')
  const order = [...ids]
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]]
  }
  let size = 2
  while (size < order.length) size *= 2
  const first: Duel[] = Array.from({ length: size / 2 }, (_, i) => ({ a: order[i], b: order[size / 2 + i] ?? null, winner: null, room: null }))
  const rounds = [first]
  for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, winner: null, room: null })))
  const b = { rounds }
  first.forEach((d, slot) => { if (d.b === null) report(b, 0, slot, d.a!) })
  return b
}

/** Writes a duel's winner in and moves them on. False if that is not a result this duel can have. */
export function report(b: Bracket, round: number, slot: number, winner: string): boolean {
  const d = b.rounds[round]?.[slot]
  if (!d || d.winner !== null || (winner !== d.a && winner !== d.b)) return false
  // only a first-round bye may be won without an opponent
  if ((d.a === null || d.b === null) && round > 0) return false
  d.winner = winner
  const next = b.rounds[round + 1]?.[slot >> 1]
  if (next) { if (slot % 2 === 0) next.a = winner; else next.b = winner }
  return true
}

export function champion(b: Bracket): string | null {
  return b.rounds[b.rounds.length - 1][0].winner
}

/** The duel a player must play now: both seats filled and no winner yet. */
export function duelOf(b: Bracket, id: string): { round: number; slot: number } | null {
  for (let round = 0; round < b.rounds.length; round++) {
    const slot = b.rounds[round].findIndex(d => d.winner === null && d.a !== null && d.b !== null && (d.a === id || d.b === id))
    if (slot >= 0) return { round, slot }
  }
  return null
}
