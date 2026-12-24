import type { Action, Config, Rules } from './match'
import { MAPS } from './match'

/** The day a moment falls on, in UTC, as the daily challenge names it. */
export function dayOf(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

export const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** The match seed a day stands for: the same for everyone, everywhere. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 0x01000193)
  return (h ^ (h >>> 15)) >>> 0
}

/** The day's match: its settings and the bots in it. The server plays exactly this, whatever a browser asks for. */
export function dailySetup(day: string): { config: Partial<Config>; bots: (1 | 2 | 3)[] } {
  let s = dailySeed(day)
  const pick = <T>(from: readonly T[]): T => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return from[(s >>> 8) % from.length] }
  const rules: Rules = {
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
