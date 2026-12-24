interface Seen { id: string; hp: number; alive: boolean }

/**
 * Remembers each tank's hull from one look to the next and reports what came back in between:
 * repairs at the start of a turn. A new round's fresh hull is not a repair.
 */
export function hullWatch(): { see(round: number, tanks: readonly Seen[]): { id: string; gain: number }[] } {
  const last = new Map<string, number>()
  let was = -1
  return {
    see(round, tanks) {
      const out: { id: string; gain: number }[] = []
      if (round !== was) { last.clear(); was = round }
      for (const t of tanks) {
        const before = last.get(t.id)
        if (t.alive && before !== undefined && t.hp > before) out.push({ id: t.id, gain: Math.round(t.hp - before) })
        // a wreck is forgotten: the tank that stands there next is a new one, not this one mended
        if (t.alive) last.set(t.id, t.hp)
        else last.delete(t.id)
      }
      return out
    },
  }
}
