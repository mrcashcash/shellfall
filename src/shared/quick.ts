export interface Open {
  code: string; players: number
  /** how many of those are people, connected; bots must not make a room look busy */
  people?: number
  seats: number
  /** plays by rules a host has changed */
  custom?: boolean
  /** the average rank points of the people in it, where known */
  level?: number
}

/** how far apart in rank points still counts as a fair room to walk into */
export const NEAR = 300
/** what someone without a rank yet is taken to be worth */
export const BEGINNER = 300

/** near the player's level comes first, a room of unknown level next, a far one last; all the same when the player's level is not known */
function distance(r: Open, points: number | undefined): number {
  if (points === undefined || !Number.isFinite(points)) return 0
  if (r.level === undefined || !Number.isFinite(r.level)) return 1
  return Math.abs(r.level - points) <= NEAR ? 0 : 2
}

/**
 * The room a quick match should join: one with a seat, plain rules before changed ones, then one near the player's
 * rank, then the fullest (so games start sooner), skipping any that were just tried and turned out full.
 * A far room is still better than waiting alone. Null means: open a new one.
 */
export function pickRoom(rooms: readonly Open[], skip: readonly string[] = [], points?: number): string | null {
  const free = rooms.filter(r => r.players < r.seats && !skip.includes(r.code))
  const best = [...free].sort((a, b) =>
    Number(!!a.custom) - Number(!!b.custom) || distance(a, points) - distance(b, points) || (b.people ?? b.players) - (a.people ?? a.players))[0]
  return best?.code ?? null
}

/** The level a room is listed at: the average rank points of the people in it. Nobody there: not known. */
export function roomLevel(ids: readonly string[], ranks: Record<string, { placed: boolean; points: number } | undefined>): number | undefined {
  if (!ids.length) return undefined
  const worth = (id: string) => { const r = ranks[id]; return r && r.placed && Number.isFinite(r.points) ? r.points : BEGINNER }
  return Math.round(ids.reduce((sum, id) => sum + worth(id), 0) / ids.length)
}
