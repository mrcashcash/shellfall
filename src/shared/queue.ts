/**
 * Open games: public rooms nobody hosts. A player takes a seat, and the game begins by itself: ten seconds after the
 * last seat is taken, or a minute after enough are seated to play, whichever comes first. Before it begins everyone is
 * asked whether they are still there, and whoever does not answer is left out.
 */
export interface Queue {
  id: string
  seats: number
  /** the fewest players a game of this kind is played with */
  min: number
  rounds: number
}

export const QUEUES: readonly Queue[] = [
  { id: 'duel', seats: 2, min: 2, rounds: 3 },
  { id: 'skirmish', seats: 4, min: 2, rounds: 3 },
  { id: 'battle', seats: 8, min: 3, rounds: 3 },
]

/** how long a full table waits before it begins */
export const FULL_WAIT = 10_000
/** how long a table with enough players, but seats to spare, waits for more */
export const MIN_WAIT = 60_000
/** how long everyone has to say they are still there */
export const CHECK_MS = 15_000

export function queueOf(id: unknown): Queue | undefined {
  return QUEUES.find(q => q.id === id)
}

/** When the game should begin, given how many are seated and when it was already going to; undefined while too few are. */
export function startTime(q: Queue, seated: number, startsAt: number | undefined, now: number): number | undefined {
  if (seated < q.min) return undefined
  if (seated >= q.seats) return Math.min(startsAt ?? Infinity, now + FULL_WAIT)
  return startsAt ?? now + MIN_WAIT
}

/** The table of one kind to sit at: the fullest with a seat left, skipping any just tried. Null: open a new one. */
export function seatAt(rooms: readonly { code: string; players: number; seats: number; queue?: string }[], id: string, skip: readonly string[] = []): string | null {
  const free = rooms.filter(r => r.queue === id && r.players < r.seats && !skip.includes(r.code))
  return [...free].sort((a, b) => b.players - a.players)[0]?.code ?? null
}
