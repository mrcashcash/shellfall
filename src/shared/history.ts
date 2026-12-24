/** One finished match as the record books keep it: `players` is best score first, as a list or as the JSON text of one. */
export interface StoredMatch { at: number; mode: string; map: string; ranked: number | boolean; players: string | unknown[] }
/** The same match as one of its players sees it in their list. */
export interface HistoryRow { at: number; mode: string; map: string; ranked: boolean; place: number; of: number; won: boolean; score: number; others: string[] }

interface Seat { id?: unknown; name?: unknown; score?: unknown; place?: unknown }

/** A player's matches as rows for their page. A row that cannot be read, or that they are not in, is left out. */
export function historyRows(matches: readonly StoredMatch[], me: string): HistoryRow[] {
  const rows: HistoryRow[] = []
  for (const m of matches) {
    if (!m) continue
    let seats: Seat[]
    try { seats = (typeof m.players === 'string' ? JSON.parse(m.players) : m.players) as Seat[] } catch { continue }
    if (!Array.isArray(seats)) continue
    const mine = seats.find(s => s && s.id === me)
    if (!mine) continue
    const place = Number(mine.place) || seats.length
    rows.push({
      at: Number(m.at) || 0, mode: String(m.mode), map: String(m.map), ranked: !!m.ranked,
      place, of: seats.length, won: place === 1 && seats.length > 1, score: Math.round(Number(mine.score) || 0),
      others: seats.filter(s => s && s !== mine).map(s => String(s.name ?? '')),
    })
  }
  return rows
}

/** How long ago, in the largest whole unit; a time ahead of the clock reads as just now. */
export function whenText(at: number, now: number): { unit: 'now' | 'min' | 'hour' | 'day'; n: number } {
  const ago = Math.max(0, now - at)
  if (ago < 60_000) return { unit: 'now', n: 0 }
  if (ago < 3_600_000) return { unit: 'min', n: Math.floor(ago / 60_000) }
  if (ago < 86_400_000) return { unit: 'hour', n: Math.floor(ago / 3_600_000) }
  return { unit: 'day', n: Math.floor(ago / 86_400_000) }
}
