import type { Match } from './match'

export const START_RATING = 1000
const K = 32

export interface Placed { id: string; place: number }
/** `finished` is false for a person who had left by the end; absent in results written before it was kept, which count as finished */
export interface ResultPlayer extends Placed { name: string; score: number; bot: number; kills: number; finished?: boolean }
/** What a finished match leaves behind for the record books. */
export interface MatchResult {
  at: number
  mode: string
  map: string
  rounds: number
  /** counts toward ratings: two or more people, no bots, an ordinary match that everyone began on the same money */
  ranked: boolean
  /** the day, when this was that day's challenge */
  daily?: string
  /** when this was a tournament duel: which one, and who goes through */
  tournament?: { code: string; round: number; slot: number; winner: string }
  players: ResultPlayer[]
}

/** The result of a match that is over, best score first; null while it is still going. */
export function resultOf(m: Match, now: number): MatchResult | null {
  if (m.phase !== 'over') return null
  const sorted = [...m.players].sort((a, b) => b.score - a.score)
  const players = sorted.map(p => ({ id: p.id, name: p.name, score: p.score, bot: p.bot ?? 0, kills: p.kills ?? 0, finished: !!p.bot || p.connected !== false, place: 1 + sorted.filter(q => q.score > p.score).length }))
  const people = players.filter(p => !p.bot).length, mode = m.config.mode ?? 'classic'
  return {
    at: now, mode, map: m.config.custom ? 'custom' : m.config.map ?? 'hills', rounds: m.config.rounds,
    ranked: people >= 2 && people === players.length && mode !== 'range' && !m.config.daily && m.config.campaign == null && !m.banked,
    ...(m.config.daily ? { daily: m.config.daily } : {}),
    // a duel must have a winner: level on score, the one with more kills goes through, then whoever is listed first
    ...(m.config.tournament && players.length ? { tournament: { ...m.config.tournament, winner: [...players].sort((a, b) => a.place - b.place || b.kills - a.kills)[0].id } } : {}),
    players,
  }
}

/**
 * How much each player's rating moves after a match: every pair is one small game, won by the better place.
 * Ratings missing from `ratings` start level.
 */
export function rate(ratings: Record<string, number>, placed: Placed[]): Record<string, number> {
  const out: Record<string, number> = {}
  const n = placed.length
  for (const p of placed) {
    let sum = 0
    for (const q of placed) {
      if (q === p) continue
      const mine = ratings[p.id] ?? START_RATING, theirs = ratings[q.id] ?? START_RATING
      const expected = 1 / (1 + 10 ** ((theirs - mine) / 400))
      sum += (p.place < q.place ? 1 : p.place === q.place ? 0.5 : 0) - expected
    }
    out[p.id] = n > 1 ? Math.round((K * sum) / (n - 1)) : 0
  }
  return out
}

/** Which week a moment falls in: weeks begin on Monday, UTC, and are numbered from 1970. */
export function weekOf(at: number): number {
  // 1 January 1970 was a Thursday: three days back is the Monday before
  return Math.floor((at / 86_400_000 + 3) / 7)
}

/** Which season a moment falls in: one per calendar month, UTC, numbered so that the next month is one more. */
export function seasonOf(at: number): number {
  const d = new Date(at)
  return d.getUTCFullYear() * 12 + d.getUTCMonth()
}
export const seasonLabel = (season: number): string => `${Math.floor(season / 12)}-${String((season % 12) + 1).padStart(2, '0')}`
/** At a season's end every rating moves a third of the way back to the start, so a new season is worth playing. */
export const regress = (rating: number): number => Math.round(START_RATING + ((rating - START_RATING) * 2) / 3)
/** how many places of a finished season are remembered */
export const SEASON_PLACES = 3
