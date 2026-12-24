import type { Match } from './match'
import type { Shooting } from './shooting'

export const START_RATING = 1000

export interface Placed { id: string; place: number }
/** `finished` is false for a person who had left by the end; absent in results written before it was kept, which count as finished */
export interface ResultPlayer extends Placed { name: string; score: number; bot: number; kills: number; finished?: boolean; /** which side, in a team match */ team?: number; /** a person's shooting in this match */ shooting?: Shooting }
/** What a finished match leaves behind for the record books. */
export interface MatchResult {
  at: number
  mode: string
  map: string
  rounds: number
  /** counts toward ratings: at least one person and two players, an ordinary match that everyone began on the same money */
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
  const teams = !!m.config.teams
  // in a team match the side is what places: everyone on it shares the place its total earns
  const total = (team: number | undefined) => m.players.reduce((sum, q) => sum + (q.team === team ? q.score : 0), 0)
  const worth = (p: Match['players'][number]) => (teams ? total(p.team) : p.score)
  // a person who walked out comes after everyone who stayed, whatever they had scored
  const stayed = (p: Match['players'][number]) => !!p.bot || p.connected !== false
  const ahead = (q: Match['players'][number], p: Match['players'][number]) => (stayed(q) !== stayed(p) ? stayed(q) : q.score > p.score)
  const sorted = [...m.players].sort((a, b) => (teams ? worth(b) - worth(a) : Number(stayed(b)) - Number(stayed(a))) || b.score - a.score)
  const sides = teams ? [...new Set(m.players.map(p => p.team))] : []
  const placeOf = (p: Match['players'][number]) => 1 + (teams ? sides.filter(t => total(t) > total(p.team)).length : sorted.filter(q => ahead(q, p)).length)
  const players = sorted.map(p => ({ id: p.id, name: p.name, score: p.score, bot: p.bot ?? 0, kills: p.kills ?? 0, finished: !!p.bot || p.connected !== false, place: placeOf(p), ...(teams && p.team !== undefined ? { team: p.team } : {}), ...(!p.bot && p.shooting ? { shooting: p.shooting } : {}) }))
  const people = players.filter(p => !p.bot).length, mode = m.config.mode ?? 'classic'
  return {
    at: now, mode, map: m.config.custom ? 'custom' : m.config.map ?? 'hills', rounds: m.config.rounds,
    ranked: people >= 1 && players.length >= 2 && mode !== 'range' && !m.config.daily && m.config.campaign == null && !m.banked,
    ...(m.config.daily ? { daily: m.config.daily } : {}),
    // a duel must have a winner: level on score, the one with more kills goes through, then whoever is listed first
    ...(m.config.tournament && players.length ? { tournament: { ...m.config.tournament, winner: [...players].sort((a, b) => a.place - b.place || b.kills - a.kills)[0].id } } : {}),
    players,
  }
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
/** how many places of a finished season are remembered */
export const SEASON_PLACES = 3
