import { WATER_LEVEL } from '../../../shared/constants'

/** Everything that can stand on the land. The order is the order of the instanced meshes in scenery.ts. */
export const KINDS = ['pine', 'broadleaf', 'dead', 'boulder', 'outcrop', 'scree', 'bush', 'flower', 'reed'] as const
export type Kind = (typeof KINDS)[number]

export interface Spot {
  /** height of the ground, and how level it is (1 flat, 0 a wall) */
  y: number
  up: number
  /** slow noise, 0..1: where the woods are, and where the meadows are */
  forest: number
  meadow: number
  /** a random number for this spot, 0..1 */
  roll: number
  /** 1 on the outer rim of the map where the hills break off, 0 elsewhere */
  band: number
}

/** Decides what, if anything, stands at a spot. */
export function choosePlant({ y, up, forest, meadow, roll, band }: Spot): Kind | null {
  const above = y - WATER_LEVEL
  if (above < -0.6) return null
  if (above < 0.7) return roll < 0.04 ? 'boulder' : up > 0.8 && meadow > 0.5 && roll < 0.9 ? 'reed' : null
  if (above < 1.8) return roll < 0.05 ? 'boulder' : null
  if (up < 0.82) {
    // cliffs: ledges of rock, loose stone, a few bushes that found a crack
    if (roll < (band ? 0.12 : 0.05)) return 'outcrop'
    if (roll < (band ? 0.2 : 0.09)) return 'boulder'
    if (roll < (band ? 0.3 : 0.14)) return up > 0.7 ? 'scree' : null
    // firs keep a foothold on the ledges of the rim
    if (band && up > 0.62 && forest > 0.44 && roll < 0.52) return y > 44 ? 'dead' : y > 13 ? 'pine' : 'broadleaf'
    if (forest > 0.46 && up > 0.62 && roll > (band ? 0.62 : 0.93) && y < 46) return 'bush'
    return null
  }
  if (roll < 0.025) return 'boulder'
  if (roll < (up < 0.9 ? 0.14 : 0.045)) return 'scree'
  if (y > 43) return roll > 0.93 && forest > 0.4 ? 'dead' : null
  if (band && roll > 0.8) return roll > 0.88 ? 'bush' : y > 18 ? 'pine' : 'broadleaf'
  if (forest > 0.56 && up > 0.9 && above > 1.4) {
    if (y > 30 && roll > 0.9) return 'dead'
    return y > 20 + (roll - 0.5) * 14 ? 'pine' : 'broadleaf'
  }
  // the edge of the wood is bushes, and open ground has flowers
  if (forest > 0.5 && roll > 0.72) return 'bush'
  if (roll > 0.985) return 'bush'
  if (meadow > 0.54 && up > 0.88 && roll > 0.25 && y < 38) return 'flower'
  return null
}

/** Of everything standing on the land, the living leafy trees within `r` of a place, nearest first and no more than `cap`. */
export function shedders<T extends { kind: Kind; x: number; z: number; alive: boolean; burnt?: boolean }>(items: readonly T[], x: number, z: number, r: number, cap: number): T[] {
  const far = (t: T) => (t.x - x) ** 2 + (t.z - z) ** 2
  return items.filter(t => t.alive && !t.burnt && (t.kind === 'pine' || t.kind === 'broadleaf') && far(t) <= r * r).sort((a, b) => far(a) - far(b)).slice(0, cap)
}
