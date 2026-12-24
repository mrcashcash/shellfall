import { makeRng } from './rng'
import { generateTerrain } from './terrain'
import type { MapId } from './types'

/** every sketch is drawn from this one roll of the dice, so a map's picture never changes */
const SKETCH_SEED = 20261224
/** ground at or below this is under the sea */
export const SEA_LEVEL = 2.6

/**
 * A small picture of a kind of map: `size` by `size` heights, row by row. 0 is sea; land runs from 1 at the shore to 255 at the
 * highest ground. It is one example of the map, not the ground a match will be played on, which is rolled afresh each time.
 */
export function mapSketch(map: MapId, size: number): Uint8Array {
  const n = Number.isFinite(size) ? Math.max(0, Math.floor(size)) : 0
  const out = new Uint8Array(n * n)
  if (!n) return out
  const t = generateTerrain(makeRng(SKETCH_SEED), map)
  let top = SEA_LEVEL + 1
  for (const h of t.h) if (h > top) top = h
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    // the nearest ground square to the middle of this picture square
    const gx = Math.min(t.n - 1, Math.floor(((x + 0.5) / n) * t.n)), gz = Math.min(t.n - 1, Math.floor(((z + 0.5) / n) * t.n))
    const h = t.h[gz * t.n + gx]
    out[z * n + x] = h <= SEA_LEVEL ? 0 : 1 + Math.round(((h - SEA_LEVEL) / (top - SEA_LEVEL)) * 254)
  }
  return out
}
