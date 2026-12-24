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

/** the shape of a player id: sixteen hex characters, for a guest and for an account alike */
const PLAYER_ID = /^[0-9a-f]{16}$/
interface Part { id: string; name: string; place: number; score: number; kills: number; bot: number; finished?: boolean }
interface Finished { mode: string; players: readonly Part[] }
const peopleOf = (r: Finished): Part[] => r.players.filter(p => !p.bot && PLAYER_ID.test(p.id))

/** What a finished match gives each person in it. Nothing on the range; nothing to bots or to anyone who left early. */
export function gainsOf(r: Finished): { id: string; xp: number }[] {
  if (r.mode === 'range') return []
  const people = peopleOf(r)
  return people
    .map(p => ({ id: p.id, xp: xpFor({ place: p.place, players: r.players.length, kills: p.kills, score: p.score, rivals: people.length > 1 ? 'people' : 'bots', finished: p.finished !== false }) }))
    .filter(g => g.xp > 0)
}

/** Every pair of people who played together, both ways round, with the other one's name as it was in the match. */
export function metIn(r: Finished): { id: string; other: string; name: string }[] {
  const people = peopleOf(r)
  return people.flatMap(p => people.filter(q => q.id !== p.id).map(q => ({ id: p.id, other: q.id, name: q.name })))
}

/** Where a player with a record from before levels were kept starts: what those matches would have paid at the least. */
export function startXp(played: number, won: number): number {
  return XP_FINISH * whole(played) + XP_WIN * Math.min(whole(played), whole(won))
}

/** How full the level bar is, 0 to 100. Full at the top level, where there is nothing left to earn. */
export function levelShare(xp: number): number {
  const at = levelOf(xp)
  return at.need > 0 ? Math.floor((at.into / at.need) * 100) : 100
}
