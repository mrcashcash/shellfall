/** The day's missions: three things to do with a gun, the same for everyone, paid in experience. */
import type { Shooting } from './shooting'

/** What a mission counts. All but `best` add up over the day's matches; `best` is the best single shot. */
export type MissionMetric = 'hits' | 'direct' | 'long' | 'windHits' | 'first' | 'kills' | 'dmg' | 'best'
export type MissionSize = 'easy' | 'medium' | 'hard'
export interface Mission { id: string; size: MissionSize; metric: MissionMetric; goal: number; xp: number }

const PAY: Record<MissionSize, number> = { easy: 40, medium: 70, hard: 120 }
/** on top of the three, for doing all of them in one day */
export const MISSION_BONUS = 100

const make = (size: MissionSize, metric: MissionMetric, goal: number): Mission => ({ id: `${metric}${goal}`, size, metric, goal, xp: PAY[size] })

/** Every mission there is. A day takes one of each size. */
export const POOL: readonly Mission[] = [
  make('easy', 'hits', 4), make('easy', 'dmg', 200), make('easy', 'kills', 1), make('easy', 'direct', 1), make('easy', 'best', 40),
  make('medium', 'hits', 8), make('medium', 'dmg', 450), make('medium', 'kills', 3), make('medium', 'direct', 3), make('medium', 'first', 1), make('medium', 'windHits', 2), make('medium', 'long', 1),
  make('hard', 'hits', 14), make('hard', 'dmg', 800), make('hard', 'kills', 5), make('hard', 'direct', 5), make('hard', 'first', 3), make('hard', 'windHits', 4), make('hard', 'long', 3), make('hard', 'best', 90),
]

/** A number from a day's name, the same wherever it is worked out. */
function seedOf(day: string): number {
  let hash = 2166136261
  for (let i = 0; i < day.length; i++) hash = Math.imul(hash ^ day.charCodeAt(i), 16777619)
  return hash >>> 0
}

/** The three missions of a day: an easy one, a medium one and a hard one, no two counting the same thing. */
export function missionsFor(day: string): Mission[] {
  let seed = seedOf(day)
  const next = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return seed }
  const out: Mission[] = []
  for (const size of ['easy', 'medium', 'hard'] as const) {
    const free = POOL.filter(m => m.size === size && !out.some(o => o.metric === m.metric))
    out.push(free[next() % free.length])
  }
  return out
}

/** Stored progress read back: one whole number per mission, nothing for what cannot be read. */
export function cleanProgress(raw: unknown): number[] {
  let list: unknown = raw
  if (typeof raw === 'string') { try { list = JSON.parse(raw) } catch { list = null } }
  const at = (i: number) => { const v = Array.isArray(list) ? list[i] : 0; return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0 }
  return [at(0), at(1), at(2)]
}

/**
 * What one finished match does to the day's missions: the progress afterwards (never past a goal), which missions it
 * finished, and the experience that is owed for them, with the bonus when the last of the three falls.
 */
export function advance(list: readonly Mission[], progress: readonly number[], match: Shooting): { progress: number[]; finished: number[]; xp: number } {
  const next: number[] = [], finished: number[] = []
  let xp = 0
  list.forEach((m, i) => {
    const had = Math.min(m.goal, progress[i] ?? 0), raw = match[m.metric]
    const got = typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
    const now = Math.min(m.goal, m.metric === 'best' ? Math.max(had, got) : had + got)
    next.push(now)
    if (had < m.goal && now >= m.goal) { finished.push(i); xp += m.xp }
  })
  if (finished.length && next.every((n, i) => n >= list[i].goal)) xp += MISSION_BONUS
  return { progress: next, finished, xp }
}

export interface MissionView { day: string; list: (Mission & { progress: number; done: boolean })[]; bonus: number; allDone: boolean }

/** The day's missions as a page shows them. */
export function missionView(day: string, progress: readonly number[]): MissionView {
  const list = missionsFor(day).map((m, i) => { const p = Math.min(m.goal, progress[i] ?? 0); return { ...m, progress: p, done: p >= m.goal } })
  return { day, list, bonus: MISSION_BONUS, allDone: list.every(m => m.done) }
}
