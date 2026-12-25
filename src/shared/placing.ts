import { DECOY_RANGE, FLARE_CLEAR, FLARE_RANGE, HALF, TANK_RADIUS, WATER_LEVEL } from './constants'
import { inStruct } from './sim'
import { heightAt } from './terrain'
import type { Crate, Struct, Tank, Terrain } from './types'

/** Why a teleport, a decoy or a supply flare cannot go down on a spot. */
export type PlaceProblem = 'edge' | 'far' | 'wet' | 'building' | 'tank' | 'crate'

/** What a screen knows of the ground it is choosing a spot on. */
export interface PlaceScene { terrain: Terrain; water?: number; structs?: readonly Struct[]; tanks: readonly Tank[]; crates?: readonly Crate[] }

/**
 * The first thing wrong with a spot chosen for a piece of gear, or null when the rules will take it. This is the
 * player's screen saying why before it asks: the rules decide for themselves (`openGround` and the `use` action in
 * match.ts), and a test holds the two to the same answer.
 */
export function placeProblem(item: 'teleport' | 'decoy' | 'flare', by: string, x: number, z: number, s: PlaceScene): PlaceProblem | null {
  const me = s.tanks.find(t => t.id === by)
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > HALF - 6 || Math.abs(z) > HALF - 6) return 'edge'
  if (heightAt(s.terrain, x, z) < (s.water ?? WATER_LEVEL) + 0.5) return 'wet'
  if ((s.structs ?? []).some(b => inStruct(b, { x, y: b.y, z }, 1))) return 'building'
  // a jump may land where the jumper stands; a dummy or a crate may not be put on top of them
  if (s.tanks.some(t => t.alive && (item !== 'teleport' || t.id !== by) && Math.hypot(t.pos.x - x, t.pos.z - z) < TANK_RADIUS * 2.5)) return 'tank'
  if (item !== 'teleport' && me && Math.hypot(x - me.pos.x, z - me.pos.z) > (item === 'decoy' ? DECOY_RANGE : FLARE_RANGE)) return 'far'
  if (item === 'flare' && (s.crates ?? []).some(c => Math.hypot(c.x - x, c.z - z) < FLARE_CLEAR)) return 'crate'
  return null
}
