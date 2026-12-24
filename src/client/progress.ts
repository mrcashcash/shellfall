/** Best stars so far for each campaign level, as kept in the browser. Missing or damaged notes count as none. */
export function campaignStars(): number[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('shellfall.campaign') ?? '[]')
    return Array.isArray(raw) ? raw.map(n => (Number.isInteger(n) ? Math.min(3, Math.max(0, n as number)) : 0)) : []
  } catch { return [] }
}

/** The best score in today's daily challenge on this device, or null if it has not been played today. */
export function dailyBest(day: string): number | null {
  try {
    // a day's best and a week's best are kept apart, so playing one does not forget the other
    const raw = JSON.parse(localStorage.getItem(day.startsWith('wk-') ? 'shellfall.weekly' : 'shellfall.daily') ?? 'null') as { day?: unknown; best?: unknown } | null
    return raw && raw.day === day && typeof raw.best === 'number' ? raw.best : null
  } catch { return null }
}

/** Ids of the medals won so far, as kept in the browser. */
export function medalsWon(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('shellfall.medals') ?? '[]')
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

/** Matches finished and won on this device, as kept in the browser. Missing or damaged notes count as none. */
export function matchRecord(): { played: number; won: number } {
  const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)
  try {
    const raw = JSON.parse(localStorage.getItem('shellfall.record') ?? 'null') as { played?: unknown; won?: unknown } | null
    return { played: count(raw?.played), won: count(raw?.won) }
  } catch { return { played: 0, won: 0 } }
}
