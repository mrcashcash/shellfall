/** How even a match is, judged by the gap between its strongest and weakest player. */
export type Fairness = 'even' | 'leaning' | 'lopsided'

const EVEN_SPREAD = 150
const LEANING_SPREAD = 350

function safe(points: number): number {
  return Number.isFinite(points) ? points : 0
}

/** Rates a match from its players' points, so the lobby can warn before an uneven game starts. */
export function fairness(points: readonly number[]): Fairness {
  if (points.length < 2) return 'even'
  let low = Infinity
  let high = -Infinity
  for (const raw of points) {
    const value = safe(raw)
    if (value < low) low = value
    if (value > high) high = value
  }
  const spread = high - low
  if (spread <= EVEN_SPREAD) return 'even'
  if (spread <= LEANING_SPREAD) return 'leaning'
  return 'lopsided'
}

/**
 * Splits players into two teams of near-equal strength and size.
 * The answer depends only on the ids and points, never on the order given.
 */
export function balanceTeams(seats: readonly { id: string; points: number }[]): Record<string, 0 | 1> {
  const ordered = seats
    .map((seat) => ({ id: seat.id, points: safe(seat.points) }))
    .sort((a, b) => b.points - a.points || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const cap = Math.ceil(ordered.length / 2)
  const totals: [number, number] = [0, 0]
  const counts: [number, number] = [0, 0]
  const picks = new Map<string, 0 | 1>()

  for (const seat of ordered) {
    let team: 0 | 1 = totals[1] < totals[0] ? 1 : 0
    if (counts[team] >= cap) team = team === 0 ? 1 : 0
    totals[team] += seat.points
    counts[team] += 1
    picks.set(seat.id, team)
  }

  return Object.fromEntries(picks)
}
