/** How well a player shoots over their whole career: the counters kept per shot, the figures made from them, and a marksman grade. */

/** What one kind of shell has done for a player. */
export interface ShellTally { shots: number; hits: number; dmg: number }

/** A player's shooting counters. Everything but kills, own and shells counts aimed shells only. */
export interface Shooting {
  /** aimed shells fired, and how many of them hurt somebody */
  shots: number; hits: number; direct: number
  /** opening shots of a round that hit, out of how many were tried */
  first: number; firstTries: number
  /** hits from far away, and the farthest of them */
  long: number; longest: number
  /** shots in a strong wind, and how many of them hit */
  windShots: number; windHits: number
  /** kills, own tanks hurt, damage dealt and the best single shot */
  kills: number; own: number; dmg: number; best: number
  /** shots it took to find the range, summed, and how many times that was measured */
  toRange: number; ranged: number
  /** every shell fired, aimed or not, by shell id */
  shells: Record<string, ShellTally>
}

/** a hit from at least this far away is a long shot */
/** aimed shots, among the recent ones, before a grade is trusted and a player is listed among the marksmen */
export const MARKSMAN_SHOTS = 50
export const LONG_SHOT = 120
/** wind at least this hard makes a shot a wind shot */
export const STRONG_WIND = 5
/** shell ids that are NOT aimed at a tank and so never count toward hit rate */
export const UNAIMED: ReadonlySet<string> = new Set(['mud', 'smoke', 'magnet', 'slowfuse', 'sapper', 'minelayer', 'mire', 'patch'])

/** A record with nothing in it yet. */
export function emptyShooting(): Shooting {
  return {
    shots: 0, hits: 0, direct: 0, first: 0, firstTries: 0, long: 0, longest: 0, windShots: 0, windHits: 0,
    kills: 0, own: 0, dmg: 0, best: 0, toRange: 0, ranged: 0, shells: {},
  }
}

/** One shell that has landed, as the match saw it. */
export interface Shot {
  weapon: string
  /** damage it did to others; more than 0 makes it a hit */
  dealt: number
  direct: boolean
  distance: number
  wind: number
  firstOfRound: boolean
  kills: number
  own: number
  /** for each target this shot found the range of, how many shots that took */
  ranged: number[]
}

/** The tally for one shell id, made if it is not there yet. Safe for ids like 'constructor' and '__proto__'. */
function tallyOf(shells: Record<string, ShellTally>, id: string): ShellTally {
  if (Object.hasOwn(shells, id)) return shells[id]
  const tally: ShellTally = { shots: 0, hits: 0, dmg: 0 }
  Object.defineProperty(shells, id, { value: tally, enumerable: true, writable: true, configurable: true })
  return tally
}

/** Writes one shot into a record. Changes the record it is given. */
export function noteShot(s: Shooting, shot: Shot): void {
  const hit = shot.dealt > 0
  const tally = tallyOf(s.shells, shot.weapon)
  tally.shots += 1
  if (hit) tally.hits += 1
  tally.dmg += shot.dealt
  s.kills += shot.kills
  s.own += shot.own
  if (UNAIMED.has(shot.weapon)) return

  s.shots += 1
  if (hit) {
    s.hits += 1
    s.dmg += shot.dealt
    s.best = Math.max(s.best, shot.dealt)
    s.longest = Math.max(s.longest, shot.distance)
    if (shot.direct) s.direct += 1
    if (shot.distance >= LONG_SHOT) s.long += 1
  }
  if (shot.firstOfRound) {
    s.firstTries += 1
    if (hit) s.first += 1
  }
  if (shot.wind >= STRONG_WIND) {
    s.windShots += 1
    if (hit) s.windHits += 1
  }
  for (const n of shot.ranged) {
    s.toRange += n
    s.ranged += 1
  }
}

/** Two records put together into a new one. Neither of the two is changed. */
export function addShooting(a: Shooting, b: Shooting): Shooting {
  const shells: Record<string, ShellTally> = {}
  for (const from of [a.shells, b.shells]) {
    for (const id of Object.keys(from)) {
      const to = tallyOf(shells, id)
      to.shots += from[id].shots
      to.hits += from[id].hits
      to.dmg += from[id].dmg
    }
  }
  return {
    shots: a.shots + b.shots, hits: a.hits + b.hits, direct: a.direct + b.direct,
    first: a.first + b.first, firstTries: a.firstTries + b.firstTries,
    long: a.long + b.long, longest: Math.max(a.longest, b.longest),
    windShots: a.windShots + b.windShots, windHits: a.windHits + b.windHits,
    kills: a.kills + b.kills, own: a.own + b.own, dmg: a.dmg + b.dmg, best: Math.max(a.best, b.best),
    toRange: a.toRange + b.toRange, ranged: a.ranged + b.ranged,
    shells,
  }
}

/**
 * The part of a list of per-match records that the grade looks at: the newest matches, not more than
 * `maxMatches` of them and not more than `maxShots` shots between them, but always the newest one.
 * The list is oldest first, and so is what comes back.
 */
export function trimRecent(list: readonly Shooting[], maxShots = 200, maxMatches = 20): Shooting[] {
  if (list.length === 0) return []
  let from = Math.max(0, list.length - Math.max(1, Math.floor(maxMatches) || 0))
  let shots = 0
  for (let i = from; i < list.length; i++) shots += list[i].shots
  while (from < list.length - 1 && shots > maxShots) shots -= list[from++].shots
  return list.slice(from)
}

/** a over b, and 0 when there is nothing to divide by */
const ratio = (a: number, b: number): number => {
  const r = b > 0 ? a / b : 0
  return Number.isFinite(r) ? r : 0
}

/** The readable figures made from a record's counters. Nothing here is ever NaN or Infinity. */
export function figures(s: Shooting): { hitRate: number; directRate: number; firstRate: number; longShare: number; windRate: number; dmgPerShot: number; shotsPerKill: number; toRange: number; favourite: string | null } {
  let favourite: string | null = null
  for (const id of Object.keys(s.shells).sort()) {
    if (favourite === null || s.shells[id].shots > s.shells[favourite].shots) favourite = id
  }
  return {
    hitRate: ratio(s.hits, s.shots),
    directRate: ratio(s.direct, s.hits),
    firstRate: ratio(s.first, s.firstTries),
    longShare: ratio(s.long, s.hits),
    windRate: ratio(s.windHits, s.windShots),
    dmgPerShot: ratio(s.dmg, s.shots),
    shotsPerKill: ratio(s.shots, s.kills),
    toRange: ratio(s.toRange, s.ranged),
    favourite,
  }
}

/**
 * The marksman grade for a record of recent shooting: a score from 0 to 100, its letter, and how far
 * the score is to be trusted (it is scaled down until there are 50 shots to judge by).
 */
export function grade(recent: Shooting): { score: number; letter: 'S' | 'A' | 'B' | 'C' | 'D'; trust: number } {
  const f = figures(recent)
  const trust = Math.min(1, Math.max(0, ratio(recent.shots, 50)))
  const score = Math.round(100 * (0.40 * f.hitRate + 0.20 * f.directRate + 0.15 * f.firstRate + 0.15 * f.longShare + 0.10 * f.windRate) * trust)
  const letter = score >= 85 ? 'S' : score >= 70 ? 'A' : score >= 55 ? 'B' : score >= 40 ? 'C' : 'D'
  return { score, letter, trust }
}

/** the most any one counter may hold after cleaning */
const MAX_COUNT = 1_000_000
/** the most kinds of shell a cleaned record keeps */
const MAX_SHELLS = 30
const SHELL_ID = /^[a-z]{1,12}$/
const COUNTERS = ['shots', 'hits', 'direct', 'first', 'firstTries', 'long', 'longest', 'windShots', 'windHits', 'kills', 'own', 'dmg', 'best', 'toRange', 'ranged'] as const

/** an object's own field as a whole number from 0 to MAX_COUNT, 0 for anything else */
function count(from: object, key: string): number {
  if (!Object.hasOwn(from, key)) return 0
  const n: unknown = (from as Record<string, unknown>)[key]
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.min(MAX_COUNT, Math.round(n)) : 0
}

/**
 * A record rebuilt from data that crossed the network or came out of storage: only the known counters,
 * each a sane whole number, and only shells with a plausible id. Never throws; rubbish gives an empty record.
 */
export function cleanShooting(raw: unknown): Shooting {
  try {
    const out = emptyShooting()
    if (typeof raw !== 'object' || raw === null) return out
    for (const key of COUNTERS) out[key] = count(raw, key)
    const shells: unknown = Object.hasOwn(raw, 'shells') ? (raw as Record<string, unknown>).shells : null
    if (typeof shells !== 'object' || shells === null) return out
    let kept = 0
    for (const id of Object.keys(shells)) {
      if (kept >= MAX_SHELLS) break
      if (!SHELL_ID.test(id)) continue
      const tally: unknown = (shells as Record<string, unknown>)[id]
      const from: object = typeof tally === 'object' && tally !== null ? tally : {}
      const clean: ShellTally = { shots: count(from, 'shots'), hits: count(from, 'hits'), dmg: count(from, 'dmg') }
      Object.defineProperty(out.shells, id, { value: clean, enumerable: true, writable: true, configurable: true })
      kept++
    }
    return out
  } catch {
    return emptyShooting()
  }
}

/** What the record books keep of one player's shooting: everything ever, the last few matches, and the grade those earn. */
export interface KeptShooting { total: Shooting; recent: Shooting[]; recentShots: number; grade: number }

/**
 * A player's record with one more match in it. `total` and `recent` are whatever was stored (anything else counts as
 * nothing); a match with no shooting in it changes neither.
 */
export function keepShooting(total: unknown, recent: unknown, match: unknown): KeptShooting {
  const was = cleanShooting(total), list = Array.isArray(recent) ? recent.slice(-20).map(cleanShooting) : [], now = cleanShooting(match)
  const shot = now.shots > 0 || Object.keys(now.shells).length > 0
  const kept = shot ? trimRecent([...list, now]) : list
  const sum = kept.reduce(addShooting, emptyShooting())
  return { total: shot ? addShooting(was, now) : was, recent: kept, recentShots: sum.shots, grade: grade(sum).score }
}
