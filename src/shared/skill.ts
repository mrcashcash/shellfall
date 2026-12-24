/**
 * How good a player is, and how sure we are of it. `r` is the estimate; `rd` is the doubt around it: wide for someone
 * new or long away, narrow for someone who plays often. A match moves an unsure player a lot and a settled one a little
 * (Glicko-1, applied to every pair in the match). Nothing here reads a clock or rolls a die.
 */
export interface Skill { r: number; rd: number }

export const RD_MAX = 350
export const RD_MIN = 60
export const START: Skill = { r: 1000, rd: RD_MAX }

/** One player in a finished match. Bots sit in the list as opponents; they are never rated themselves. */
export interface Seat { id: string; place: number; skill: Skill; bot?: number; left?: boolean; team?: number }

const Q = Math.LN10 / 400
/** how much an opponent's result is worth, given the doubt about them */
const g = (rd: number): number => 1 / Math.sqrt(1 + (3 * Q * Q * rd * rd) / (Math.PI * Math.PI))
const tenth = (n: number): number => Math.round(n * 10) / 10

/** the one name every bot goes by when counting how often a player has met them today */
export const BOT = 'bot'

/** a bot is a known quantity: its strength is fixed by its level and nothing about it is in doubt */
export function botSkill(level: number): Skill {
  return { r: level <= 1 ? 800 : level === 2 ? 1000 : 1200, rd: 0 }
}

/**
 * How much one pairing counts. The pairings of one match are one event, so they share its weight, and a bigger field
 * counts for a little more in all. A bot, someone who left, and a pair that keeps meeting each count for less.
 */
export function pairWeight(n: number, opp: { bot?: number; left?: boolean }, timesToday: number): number {
  const size = n > 1 ? (1 + 0.15 * (n - 2)) / (n - 1) : 0
  const again = timesToday >= 7 ? 0.25 : timesToday >= 3 ? 0.5 : 1
  return size * (opp.bot ? 0.5 : 1) * (opp.left ? 0.5 : 1) * again
}

/**
 * Everyone's skill after a match. Each person is compared with every opponent: all others in a free-for-all, the
 * other side in a team match. Someone who left counts as below everyone who stayed. `timesToday(a, b)` is how many
 * rated matches that pair had already played today; every bot is asked about under the one name `BOT`.
 */
export function rateMatch(seats: readonly Seat[], timesToday: (a: string, b: string) => number = () => 0): Record<string, Skill> {
  const last = Math.max(0, ...seats.map(s => s.place)) + 1
  const place = (s: Seat) => (s.left ? last : s.place)
  const out: Record<string, Skill> = {}
  for (const me of seats) {
    if (me.bot) continue
    let A = 0, B = 0
    for (const opp of seats) {
      if (opp === me || (me.team !== undefined && me.team === opp.team)) continue
      const w = pairWeight(seats.length, opp, timesToday(me.id, opp.bot ? BOT : opp.id))
      const go = g(opp.skill.rd)
      const expected = 1 / (1 + 10 ** ((-go * (me.skill.r - opp.skill.r)) / 400))
      const mine = place(me), theirs = place(opp)
      A += w * go * go * expected * (1 - expected)
      B += w * go * ((mine < theirs ? 1 : mine === theirs ? 0.5 : 0) - expected)
    }
    const rd = Math.max(me.skill.rd, 1)
    const after = 1 / (1 / (rd * rd) + Q * Q * A)
    out[me.id] = { r: tenth(me.skill.r + Q * after * B), rd: tenth(Math.min(me.skill.rd, Math.max(RD_MIN, Math.sqrt(after)))) }
  }
  return out
}

/** Time away widens the doubt: a settled player is fully unsure again after a year, and hardly changed after a week. */
export function rest(skill: Skill, days: number): Skill {
  if (!(days > 0)) return skill
  return { r: skill.r, rd: tenth(Math.min(RD_MAX, Math.sqrt(skill.rd * skill.rd + 325 * days))) }
}
