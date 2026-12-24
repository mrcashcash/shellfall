import { t, td } from './i18n'
import { campaignStars, matchRecord } from './progress'

/** What a player has done on this device, as far as paint is concerned. */
export interface Counters { played: number; won: number; stars: number }

export interface Paint {
  /** the English name; what the player sees comes from `paintName` */
  name: string
  /** what opens it, in English words (see `paintRule`); empty for the one that is always open */
  rule: string
  /** the counts that open it; every one given must be reached */
  need: Partial<Counters>
}

/**
 * Ways of painting a tank over the player's colour. The position in this list is the number sent to
 * the server and drawn by `buildTank`, so new schemes go on the end.
 */
export const PAINTS: readonly Paint[] = [
  { name: 'Plain', rule: '', need: {} },
  { name: 'Stripes', rule: 'Play 1 match', need: { played: 1 } },
  { name: 'Camo', rule: 'Win 3 matches', need: { won: 3 } },
  { name: 'Hazard', rule: 'Earn 5 campaign stars', need: { stars: 5 } },
  { name: 'Two-tone', rule: 'Play 10 matches', need: { played: 10 } },
  { name: 'Chrome', rule: 'Earn 15 campaign stars', need: { stars: 15 } },
]

/** What stands on the turret. Like paint, the position is the number sent to the server, so new ones go on the end. */
export const TOPS: readonly Paint[] = [
  { name: 'Standard', rule: '', need: {} },
  { name: 'Stowage rack', rule: 'Play 3 matches', need: { played: 3 } },
  { name: 'Sensor mast', rule: 'Win 5 matches', need: { won: 5 } },
]

/** What runs along the sides of the hull. */
export const GEARS: readonly Paint[] = [
  { name: 'Standard', rule: '', need: {} },
  { name: 'Armour skirts', rule: 'Play 6 matches', need: { played: 6 } },
  { name: 'Cage armour', rule: 'Earn 10 campaign stars', need: { stars: 10 } },
]

/** Which looks of a list are open for these counts, in the list's order. Counts that are not numbers are taken as none. */
export function unlocked(c: Counters, list: readonly Paint[] = PAINTS): boolean[] {
  const have = (n: number) => (Number.isFinite(n) ? n : 0)
  return list.map(p => (Object.keys(p.need) as (keyof Counters)[]).every(k => have(c[k]) >= p.need[k]!))
}

/** The counts kept in this browser. */
export function readCounters(): Counters {
  const rec = matchRecord()
  return { played: rec.played, won: rec.won, stars: campaignStars().reduce((a, n) => a + n, 0) }
}

/** How far along a locked scheme is, e.g. "Win 3 matches (1 of 3)". */
export function progressText(i: number, c: Counters): string {
  const p = PAINTS[i]
  if (!p) return ''
  const k = (Object.keys(p.need) as (keyof Counters)[])[0]
  return k ? t('paint.progress', { rule: paintRule(i), have: Math.min(p.need[k]!, Number.isFinite(c[k]) ? c[k] : 0), need: p.need[k]! }) : paintRule(i)
}

/** A scheme's name in the player's language. */
export const paintName = (i: number): string => (PAINTS[i] ? td(`paint.${i}.name`) : '')
/** What opens a scheme, in the player's language; empty for the one that is always open. */
export const paintRule = (i: number): string => (PAINTS[i]?.rule ? td(`paint.${i}.rule`) : '')

/** The three shelves of looks a player chooses from, by the word used for them in the setup message and the dictionary. */
export const LOOKS = { paint: PAINTS, top: TOPS, gear: GEARS } as const
export type LookKind = keyof typeof LOOKS

/** A look's name, what opens it, and how far along it is, in the player's language. */
export const lookName = (kind: LookKind, i: number): string => (LOOKS[kind][i] ? td(`${kind}.${i}.name`) : '')
export const lookRule = (kind: LookKind, i: number): string => (LOOKS[kind][i]?.rule ? td(`${kind}.${i}.rule`) : '')
export function lookProgress(kind: LookKind, i: number, c: Counters): string {
  const p = LOOKS[kind][i]
  if (!p) return ''
  const k = (Object.keys(p.need) as (keyof Counters)[])[0]
  return k ? t('paint.progress', { rule: lookRule(kind, i), have: Math.min(p.need[k]!, Number.isFinite(c[k]) ? c[k] : 0), need: p.need[k]! }) : lookRule(kind, i)
}
