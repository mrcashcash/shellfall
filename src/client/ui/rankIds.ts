/** The players whose rank is worth asking for: each person once, in the order given. Bots have none, nor does a line with no sender. */
export function rankIds(players: readonly { id: string; bot?: number | boolean }[]): string[] {
  return [...new Set(players.filter(p => p.id && !p.bot).map(p => p.id))]
}
