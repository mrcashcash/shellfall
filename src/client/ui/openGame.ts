/** What a player is shown of an open game: the small sums behind the home buttons and the wait in the room. No screen is drawn here. */
import { modeOfDay, type Queue } from '../../shared/queue'

/** How many are waiting for a game of one kind: those at the fullest table that still has a seat, the one a new player would be sat at. */
export function waitingAt(rooms: readonly { players: number; seats: number; queue?: string; watch?: boolean }[], id: string): number {
  // a table listed to be watched is already playing: a seat left empty there is not one to wait at
  return Math.max(0, ...rooms.filter(r => r.queue === id && !r.watch && r.players < r.seats).map(r => r.players))
}

/** The few words under a kind's name on its button, as a language key: who it is for, the mode it plays today, or how many it seats. */
export function sizeNote(q: Queue, day: string): { key: string; args: Record<string, number> } {
  if (q.max !== undefined) return { key: 'open.size.max', args: { n: q.max } }
  if (q.mode === 'day') return { key: `mode.${modeOfDay(day)}.name`, args: {} }
  if (q.seats === 2) return { key: 'open.size.two', args: {} }
  if (q.min >= q.seats) return { key: 'open.size.exact', args: { n: q.seats } }
  return q.teams ? { key: 'open.size.range', args: { min: q.min, n: q.seats } } : { key: 'open.size.upTo', args: { n: q.seats } }
}

/** The two sides of a table, in seat order. Null until everyone seated has a side. */
export function sidesOf<P extends { team?: number }>(players: readonly P[]): [P[], P[]] | null {
  if (!players.length || players.some(p => p.team !== 0 && p.team !== 1)) return null
  return [players.filter(p => p.team === 0), players.filter(p => p.team === 1)]
}

/** Time left as minutes and seconds: 0:42. A second that has started still counts. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** the roll-call already rung for, by when it ends: the table and the bar are each drawn afresh on every change, and between them ring once */
let rung = 0

/** True the first time it is asked about a roll-call: that is when the chime rings. */
export function firstRing(until: number): boolean {
  if (rung === until) return false
  rung = until
  return true
}

/** Where the wait stands for one player: too few seated, counting down, asked whether they are there, or answered. */
export type OpenStage = 'short' | 'count' | 'call' | 'answered'

export function openStage(v: { startsAt?: number; check?: { until: number; here: string[] } }, you: string): OpenStage {
  if (v.check) return v.check.here.includes(you) ? 'answered' : 'call'
  return v.startsAt !== undefined ? 'count' : 'short'
}
