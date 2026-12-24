/** What a player is shown of an open game: the small sums behind the home buttons and the wait in the room. No screen is drawn here. */

/** How many are waiting for a game of one kind: those at the fullest table that still has a seat, the one a new player would be sat at. */
export function waitingAt(rooms: readonly { players: number; seats: number; queue?: string }[], id: string): number {
  return Math.max(0, ...rooms.filter(r => r.queue === id && r.players < r.seats).map(r => r.players))
}

/** Time left as minutes and seconds: 0:42. A second that has started still counts. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Where the wait stands for one player: too few seated, counting down, asked whether they are there, or answered. */
export type OpenStage = 'short' | 'count' | 'call' | 'answered'

export function openStage(v: { startsAt?: number; check?: { until: number; here: string[] } }, you: string): OpenStage {
  if (v.check) return v.check.here.includes(you) ? 'answered' : 'call'
  return v.startsAt !== undefined ? 'count' : 'short'
}
