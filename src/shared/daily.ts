import type { Action, Config, Rules } from './match'
import { MAPS } from './match'

/** The day a moment falls on, in UTC, as the daily challenge names it. */
export function dayOf(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** The week a moment falls in (Monday to Sunday, UTC), as the weekly twist names it. */
export function weekKey(now: number): string {
  // 1 January 1970 was a Thursday: three days back is the Monday before
  return `wk-${Math.floor((now / 86_400_000 + 3) / 7)}`
}
export const isWeek = (s: unknown): s is string => typeof s === 'string' && /^wk-\d{4,5}$/.test(s)
/** A day's challenge or a week's twist: both are set matches that the server plays as written. */
export const isChallenge = (s: unknown): s is string => isDay(s) || isWeek(s)

/** The weekly twists, taken in turn so that no two weeks running are alike. */
export const TWISTS = ['moon', 'gale', 'bounty', 'bare', 'flood', 'heavy'] as const
export type Twist = (typeof TWISTS)[number]
export const twistOf = (week: string): Twist => TWISTS[Number(week.slice(3)) % TWISTS.length]
const TWIST_RULES: Record<Twist, Partial<Rules>> = {
  moon: { gravity: 'low' }, gale: { wind: 'wild', weather: 'storm' }, bounty: { crates: 'many' }, bare: {},
  flood: { sudden: 'early', weather: 'rain' }, heavy: { gravity: 'high', weather: 'fog' },
}

/** The match seed a day stands for: the same for everyone, everywhere. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 0x01000193)
  return (h ^ (h >>> 15)) >>> 0
}

/** The day's match: its settings and the bots in it. The server plays exactly this, whatever a browser asks for. */
export function dailySetup(day: string): { config: Partial<Config>; bots: (1 | 2 | 3)[] } {
  if (isWeek(day)) {
    const twist = twistOf(day)
    const rules: Rules = { friendly: 'on', gravity: 'normal', wind: 'normal', crates: 'normal', sudden: 'normal', banned: [], weather: 'clear', buildings: 'on', ...TWIST_RULES[twist] }
    return { config: { daily: day, campaign: null, teams: false, open: false, mode: twist === 'bare' ? 'bare' : 'classic', size: 'full', cash: 1500, rounds: 3, turnSecs: 60, map: MAPS[dailySeed(day) % MAPS.length], rules }, bots: [2, 2, 3] }
  }
  let s = dailySeed(day)
  const pick = <T>(from: readonly T[]): T => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return from[(s >>> 8) % from.length] }
  const rules: Rules = {
    friendly: 'on',
    gravity: pick(['normal', 'normal', 'normal', 'low', 'high'] as const),
    wind: pick(['normal', 'normal', 'wild', 'none'] as const),
    crates: 'normal', sudden: 'normal', banned: [],
    weather: pick(['clear', 'rain', 'fog', 'storm', 'mixed'] as const),
    buildings: pick(['on', 'on', 'off'] as const),
  }
  const bots = pick([[1, 2], [2, 2], [1, 2, 2], [2, 3], [1, 2, 3]] as const)
  return { config: { daily: day, campaign: null, teams: false, open: false, mode: 'classic', size: 'full', cash: 1500, rounds: 3, turnSecs: 60, map: pick(MAPS), rules }, bots: [...bots] }
}

/** What the host sends to turn a fresh one-player lobby into that day's challenge and start it. */
export function dailyActions(day: string): Action[] {
  const set = dailySetup(day)
  return [{ a: 'config', config: set.config }, ...set.bots.map(skill => ({ a: 'addBot', skill }) as Action), { a: 'start' }]
}
