export interface Open { code: string; players: number; /** how many of those are people, connected; bots must not make a room look busy */ people?: number; seats: number; /** plays by rules a host has changed */ custom?: boolean }

/**
 * The room a quick match should join: one with a seat, plain rules before changed ones, the fullest first
 * (so games start sooner), skipping any that were just tried and turned out full. Null means: open a new one.
 */
export function pickRoom(rooms: readonly Open[], skip: readonly string[] = []): string | null {
  const free = rooms.filter(r => r.players < r.seats && !skip.includes(r.code))
  const best = [...free].sort((a, b) => Number(!!a.custom) - Number(!!b.custom) || (b.people ?? b.players) - (a.people ?? a.players))[0]
  return best?.code ?? null
}
