/** The beat a hit holds: a moment where the picture nearly stops, so a kill reads as a kill. */

/** how long a kill holds, in real seconds, and how fast the scene runs while it does */
export const KILL_HOLD = 0.12
export const HOLD_RATE = 0.1
/** a shell that lands on the tank itself for at least this much holds half as long */
export const HARD_HIT = 40

export interface Struck {
  kill: boolean
  direct: boolean
  dmg: number
  /** the shot that ends the round: its own slow motion already runs, so nothing is added */
  last: boolean
}

/** How long to hold and at what rate. `calm` is a player who asked for less motion: every hold is halved. */
export function beatFor(e: Struck, calm = false): { hold: number; rate: number } {
  const hold = e.last ? 0 : e.kill ? KILL_HOLD : e.direct && e.dmg >= HARD_HIT ? KILL_HOLD / 2 : 0
  return hold > 0 ? { hold: calm ? hold / 2 : hold, rate: HOLD_RATE } : { hold: 0, rate: 1 }
}

/** how long a piece of wreckage tumbles before it is taken to have come to rest, in seconds */
export const DEBRIS_SETTLE = 9
/** how many resting pieces may lie about at once; older ones are cleared first */
export const DEBRIS_KEPT = 24

/**
 * What becomes of a piece of wreckage: it flies, then lies where it fell until the round is cleared.
 * `order` counts the newer pieces thrown since this one. Nothing is left lying on the low setting or under the sea.
 */
export function debrisFate(c: { age: number; underwater: boolean; order: number; low: boolean }): 'fly' | 'rest' | 'go' {
  if (c.age <= DEBRIS_SETTLE) return 'fly'
  return c.low || c.underwater || c.order >= DEBRIS_KEPT ? 'go' : 'rest'
}
