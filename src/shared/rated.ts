import type { MatchResult } from './ranking'
import { BOT, RD_MAX, RD_MIN, START, botSkill, rateMatch, rest, type Seat, type Skill } from './skill'
import { TIERS, rankOf, rankPoints, type Rank, type TierId } from './tiers'

const DAY = 86_400_000
/** at or under this much doubt a rank is called settled */
export const SURE_RD = 110

/** What the record books hold about one player's rating: `last` is when they last played a rated match, 0 for never. */
export interface Book { skill: Skill; rated: number; last: number; tier: string }
/** why a match moved a rating less than usual */
export type RatedNote = 'repeat' | 'left' | 'bots' | null
/** `win` is a win worth a line on the weekly and season tables: first place with at least one other person beaten */
export interface Rated { skill: Skill; delta: number; before: Rank; after: Rank; note: RatedNote; win: boolean }

const fresh = (): Book => ({ skill: START, rated: 0, last: 0, tier: '' })

/**
 * What a finished match does to the rating of each person in it; nothing at all when the match does not count.
 * `timesToday(a, b)` is how many rated matches that pair had already played today. `delta` is the change in rank
 * points, the figure a player sees.
 */
export function applyResult(r: MatchResult, books: Record<string, Book>, timesToday: (a: string, b: string) => number): Record<string, Rated> {
  const out: Record<string, Rated> = Object.create(null) as Record<string, Rated>
  if (!r.ranked || r.players.length < 2) return out
  const bookOf = (id: string): Book => (Object.hasOwn(books, id) ? books[id] : fresh())
  const seats: Seat[] = r.players.map(p => {
    if (p.bot) return { id: p.id, place: p.place, skill: botSkill(p.bot), bot: p.bot, ...(p.team !== undefined ? { team: p.team } : {}) }
    const b = bookOf(p.id)
    return { id: p.id, place: p.place, skill: b.last > 0 ? rest(b.skill, (r.at - b.last) / DAY) : b.skill, ...(p.finished === false ? { left: true } : {}), ...(p.team !== undefined ? { team: p.team } : {}) }
  })
  const after = rateMatch(seats, timesToday)
  for (const me of seats) {
    if (me.bot) continue
    const b = bookOf(me.id), skill = after[me.id]
    const foes = seats.filter(s => s !== me && (me.team === undefined || s.team !== me.team))
    // where they stood as the match began, time away already counted: a win is never charged for the absence
    const before = rankOf(me.skill, b.rated, b.tier)
    out[me.id] = {
      skill, before, after: rankOf(skill, b.rated + 1, before.tier), delta: rankPoints(skill) - before.points,
      // a win for the tables: a person actually beaten, and not the same one for the fourth time today
      win: me.place === 1 && !me.left && foes.some(s => !s.bot && (s.left || s.place > me.place) && timesToday(me.id, s.id) < 3),
      note: foes.some(s => timesToday(me.id, s.bot ? BOT : s.id) >= 3) ? 'repeat' : foes.some(s => s.left) ? 'left' : foes.some(s => s.bot) ? 'bots' : null,
    }
  }
  return out
}

/** A rating from before doubt was kept: the number stays, and the more matches behind it the surer we start. */
export function migrate(rating: number, ranked: number): Skill {
  const n = Number.isFinite(ranked) && ranked > 0 ? ranked : 0
  return { r: Number.isFinite(rating) ? rating : START.r, rd: Math.max(RD_MIN, RD_MAX - 30 * n) }
}

/** A new season: everyone is a little less sure, so its first matches count for more. Nobody's estimate moves. */
export function soften(s: Skill): Skill {
  return { r: s.r, rd: Math.round(Math.min(RD_MAX, Math.sqrt(s.rd * s.rd + 100 * 100)) * 10) / 10 }
}

export interface LogRow { at: number; points: number; delta: number }
export interface ProfileRank {
  rank: Rank
  /** rated matches played */
  rated: number
  sure: boolean
  /** the next division or tier up and how many points away it is; null at the top */
  next: { points: number; tier: TierId; division: 0 | 1 | 2 | 3 } | null
  history: LogRow[]
}

/** What a profile shows of a rating, from the stored row and the newest log rows (in any order). */
export function profileRank(row: { rating: number; rd: number; ranked: number; tier: string }, log: readonly LogRow[]): ProfileRank {
  const rank = rankOf({ r: row.rating, rd: row.rd }, row.ranked, row.tier)
  const i = TIERS.findIndex(t => t.id === rank.tier), up = TIERS[i + 1]
  let next: ProfileRank['next'] = null
  if (up) {
    const third = (up.from - TIERS[i].from) / 3
    // inside a tier the next step is the division above; from division I it is the tier above
    const at = rank.division > 1 ? Math.ceil(TIERS[i].from + (4 - rank.division) * third) : up.from
    next = { points: Math.max(1, at - rank.points), tier: rank.division > 1 ? rank.tier : up.id, division: rank.division > 1 ? ((rank.division - 1) as 1 | 2) : TIERS[i + 2] ? 3 : 0 }
  }
  return { rank, rated: row.ranked, sure: row.rd <= SURE_RD, next, history: [...log].sort((a, b) => a.at - b.at) }
}
