/** What one finished match is worth in experience, and how experience turns into a level. */

/** for seeing a match through to its end */
export const XP_FINISH = 40
/** on top, for first place */
export const XP_WIN = 60
export const XP_KILL = 15
/** the most that score can add; one point of experience for every ten of score */
export const XP_SCORE_CAP = 60
export const MAX_LEVEL = 50

export interface MatchPart {
  place: number
  players: number
  kills: number
  score: number
  /** 'bots' when no other person played */
  rivals: 'people' | 'bots'
  /** false for a player who left before the end */
  finished: boolean
}

const whole = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0)

/** Experience for one player's part in one match. Against bots alone it is worth half. */
export function xpFor(r: MatchPart): number {
  if (!r.finished) return 0
  const sum = XP_FINISH + (r.place === 1 ? XP_WIN : 0) + XP_KILL * whole(r.kills) + Math.min(XP_SCORE_CAP, whole(r.score / 10))
  return r.rivals === 'bots' ? Math.floor(sum / 2) : sum
}

/** experience needed in all to stand at this level: each level costs 100 more than the one before */
const total = (level: number): number => 50 * level * (level - 1)

/** The level this much experience makes, how far into it, and how much the whole level takes. At the top there is nothing left to earn. */
export function levelOf(xp: number): { level: number; into: number; need: number } {
  const have = whole(xp)
  let level = 1
  while (level < MAX_LEVEL && have >= total(level + 1)) level++
  return level === MAX_LEVEL ? { level, into: 0, need: 0 } : { level, into: have - total(level), need: 100 * level }
}
