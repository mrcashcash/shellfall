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
  /** played in two sides */
  teams?: boolean
  /** 'day': the mode is the mode of the day */
  mode?: 'day'
  /** the most rank points a placed player may have to sit here */
  max?: number
}

export const QUEUES: readonly Queue[] = [
  { id: 'duel', seats: 2, min: 2, rounds: 3 },
  { id: 'skirmish', seats: 4, min: 2, rounds: 3 },
  { id: 'battle', seats: 8, min: 3, rounds: 3 },
  { id: 'rookie', seats: 4, min: 2, rounds: 3, max: 600 },
  { id: 'pairs', seats: 4, min: 4, rounds: 3, teams: true },
  { id: 'squads', seats: 8, min: 6, rounds: 3, teams: true },
  { id: 'day', seats: 4, min: 2, rounds: 3, mode: 'day' },
]

/** how long a full table waits before it begins */
export const FULL_WAIT = 10_000
/** how long a table with enough players, but seats to spare, waits for more */
export const MIN_WAIT = 60_000
/** how long everyone has to say they are still there */
export const CHECK_MS = 15_000
/** how long a table with too few waits, from its first player sitting down, before they may start against bots */
export const FILL_WAIT = 120_000
/** how long a seat is kept for a player whose connection went */
export const SEAT_GRACE = 20_000
/** the bots that make up the numbers: "steady" */
export const FILL_SKILL = 2

export function queueOf(id: unknown): Queue | undefined {
  return QUEUES.find(q => q.id === id)
}

const DAY_MODES = ['hill', 'flag', 'bare'] as const

/** The mode every "mode of the day" table plays on this UTC day (written as 2026-01-31): one after another, the same for everyone. */
export function modeOfDay(day: string): 'hill' | 'flag' | 'bare' {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000)
  return DAY_MODES[Number.isFinite(n) ? ((n % 3) + 3) % 3 : 0]
}

/** Whether someone of this rank may sit at a table of this kind: a beginners' table is closed to a placed player at its limit or over. */
export function mayJoin(q: Queue, rank: { placed: boolean; points: number } | undefined): boolean {
  return q.max === undefined || !rank?.placed || rank.points < q.max
}

/** how many full or running tables the public list offers to watch */
export const MAX_WATCH = 10

/** What the public list shows of the rooms it knows, given newest first: those with a seat, then a few that can only be watched. A seat held at a table nobody has reached is not shown. */
export function shown<T extends { players: number; watch?: boolean }>(rooms: readonly T[], max: number): T[] {
  return [...rooms.filter(r => !r.watch && r.players > 0).slice(0, max), ...rooms.filter(r => r.watch).slice(0, MAX_WATCH)]
}

/** When the game should begin, given how many are seated and when it was already going to; undefined while too few are. */
export function startTime(q: Queue, seated: number, startsAt: number | undefined, now: number): number | undefined {
  if (seated < q.min) return undefined
  if (seated >= q.seats) return Math.min(startsAt ?? Infinity, now + FULL_WAIT)
  return startsAt ?? now + MIN_WAIT
}

/** The table of one kind to sit at: the fullest with a seat left, skipping any just tried and any that can only be watched. Null: open a new one. */
export function seatAt(rooms: readonly { code: string; players: number; seats: number; queue?: string; watch?: boolean }[], id: string, skip: readonly string[] = []): string | null {
  const free = rooms.filter(r => r.queue === id && !r.watch && r.players < r.seats && !skip.includes(r.code))
  return [...free].sort((a, b) => b.players - a.players)[0]?.code ?? null
}
