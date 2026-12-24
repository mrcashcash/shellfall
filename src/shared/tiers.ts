import type { Skill } from './skill'

/** The number a player is shown and sorted by: the estimate less twice the doubt, so it rises only as we grow sure. */
export const rankPoints = (s: Skill): number => Math.max(0, Math.round(s.r - 2 * s.rd))

/** rated matches before a player has a rank */
export const PLACEMENT = 5
/** a tier is kept until the player is this far under its floor */
const HOLD = 25

export const TIERS = [
  { id: 'recruit', from: 0 }, { id: 'gunner', from: 400 }, { id: 'sergeant', from: 600 }, { id: 'captain', from: 800 },
  { id: 'major', from: 1000 }, { id: 'colonel', from: 1200 }, { id: 'general', from: 1400 },
] as const
export type TierId = (typeof TIERS)[number]['id']

/** A tier as a number to compare by: 1 for the lowest up to 7 for the highest, and 0 for no rank yet or a tier there is none of. */
export const tierLevel = (tierId: string, placed: boolean): number => (placed ? TIERS.findIndex(t => t.id === tierId) + 1 : 0)

/**
 * A player's standing. `division` runs 3 (lowest) to 1, or 0 in the top tier, which has none. `into` of `span` is how
 * far through the division they are. Until `placed`, there is no rank to show and `left` matches remain.
 */
export interface Rank { tier: TierId; division: 0 | 1 | 2 | 3; points: number; into: number; span: number; placed: boolean; left: number }

/** `was` is the tier held before: it is kept through a small dip below its floor, so one loss does not strip it. */
export function rankOf(s: Skill, rated: number, was?: string): Rank {
  const points = rankPoints(s)
  let i = TIERS.length - 1
  while (i > 0 && points < TIERS[i].from) i--
  if (i + 1 < TIERS.length && TIERS[i + 1].id === was && points >= TIERS[i + 1].from - HOLD) i++
  const tier = TIERS[i], next = TIERS[i + 1]
  const base = { tier: tier.id, points, placed: rated >= PLACEMENT, left: Math.max(0, PLACEMENT - rated) }
  if (!next) return { ...base, division: 0, into: Math.max(0, points - tier.from), span: 0 }
  const third = (next.from - tier.from) / 3, over = Math.max(0, points - tier.from)
  const band = Math.min(2, Math.floor(over / third))
  return { ...base, division: (3 - band) as 1 | 2 | 3, into: Math.round(over - band * third), span: Math.round(third) }
}

/** Whether a match took the player up or down a division or tier. A move inside one, or out of placement, is neither. */
export function rankChange(before: Rank, after: Rank): 'up' | 'down' | null {
  if (!before.placed || !after.placed) return null
  const height = (r: Rank) => TIERS.findIndex(t => t.id === r.tier) * 4 + (r.division ? 3 - r.division : 0)
  const a = height(before), b = height(after)
  return b > a ? 'up' : b < a ? 'down' : null
}
