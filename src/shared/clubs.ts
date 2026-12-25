/**
 * Clubs: a named group of up to thirty players with a short tag and a colour. A player is in one club at most.
 * These are the rules only; the server keeps the clubs and asks here what is allowed.
 */
export type ClubRole = 'owner' | 'officer' | 'member'
/** 'open': anyone may walk in. 'request': they ask, and the owner or an officer answers. */
export type ClubJoin = 'open' | 'request'
/** A club as lists show it. `wins` and `losses` are its matches against other clubs. */
export interface ClubRow { id: string; name: string; tag: string; colour: number; join: ClubJoin; members: number; points: number; wins: number; losses: number }

export const MAX_MEMBERS = 30
/** a club is judged by this many of its best placed members, so a small strong club can stand beside a full one */
export const CLUB_BEST = 5
/** colours are seats of the game's PALETTE */
const COLOURS = 8
export const CLUB_ID = /^[a-z0-9]{8}$/
const ID_LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function newClubId(): string {
  return [...crypto.getRandomValues(new Uint8Array(8))].map(b => ID_LETTERS[b % ID_LETTERS.length]).join('')
}

/** A club's name as it will be kept, or null if it cannot be one. Cleaned the way a player's name is, and 3 to 24 characters after that. */
export function cleanClubName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim()
  return name.length >= 3 && name.length <= 24 ? name : null
}

/** What two names are compared by: the same letters in other capitals are the same club. */
export const nameKey = (name: string): string => name.toLowerCase()

/** A club's tag in capitals, or null: 2 to 4 of A-Z and 0-9 and nothing else. */
export function cleanTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const tag = raw.trim().toUpperCase()
  return /^[A-Z0-9]{2,4}$/.test(tag) ? tag : null
}

export const goodColour = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < COLOURS
export const goodJoin = (j: unknown): j is ClubJoin => j === 'open' || j === 'request'

/** A club's points: the rounded average rank points of its best few placed members. Nobody placed, no points. */
export function clubPoints(members: readonly { points: number; placed: boolean }[]): number {
  const best = members.filter(m => m.placed).map(m => m.points).sort((a, b) => b - a).slice(0, CLUB_BEST)
  return best.length ? Math.round(best.reduce((sum, p) => sum + p, 0) / best.length) : 0
}

/**
 * Who the club passes to when `leaving` (its owner) goes: the officer who has been in longest, or with no officers the
 * member who has. Null when nobody is left, and the club goes with its owner.
 */
export function heir(members: readonly { id: string; role: ClubRole; since: number }[], leaving: string): string | null {
  const rest = members.filter(m => m.id !== leaving).sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1))
  return (rest.find(m => m.role === 'officer') ?? rest[0])?.id ?? null
}

/** The owner and officers answer those asking to join. */
export const mayAnswer = (role: ClubRole): boolean => role !== 'member'
/** The owner removes anyone else; an officer removes members only. */
export const mayKick = (role: ClubRole, target: ClubRole): boolean => (role === 'owner' ? target !== 'owner' : role === 'officer' && target === 'member')
/** Roles and settings are the owner's alone. */
export const mayRule = (role: ClubRole): boolean => role === 'owner'

// ---------- the message board ----------

/** the longest a line on the board may be: the same as a line of chat */
const POST_MAX = 200
/** a member's next line waits this long after their last */
export const POST_GAP_MS = 5000
/** a club keeps this many of its newest lines, and a member is shown this many */
export const POSTS_KEPT = 200
export const POSTS_SHOWN = 50

/** A line for the board as it will be kept, or null if nothing is left of it. Cleaned the way the room cleans a line of chat. */
export function cleanPost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  return raw.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, POST_MAX) || null
}

/** A line is taken down by whoever wrote it, by the owner or by an officer. */
export const mayUnpost = (role: ClubRole, author: boolean): boolean => author || role !== 'member'

// ---------- the weekly goal ----------

/** experience each member is given the first time the club reaches its goal in a week */
export const GOAL_REWARD = 150

/** How many daily missions a club of this size is to finish in a week: three a member, held between six and forty-five so one person can reach it and thirty need not all play. */
export const goalTarget = (members: number): number => Math.min(45, Math.max(6, members * 3))

// ---------- invitations ----------

/** the most invitations one club may have waiting */
export const MAX_INVITES = 20
/** The owner and officers invite. */
export const mayInvite = (role: ClubRole): boolean => role !== 'member'

// ---------- what a visitor sees ----------

/** how many of its members' newest matches a club's page shows */
export const RECENT_SHOWN = 5
/** One match on a club's page: who played and where they came, and which of them are the club's. No ids: anyone may read this. */
export interface ClubMatch { at: number; mode: string; players: { name: string; place: number; member: boolean }[] }

/**
 * The matches a club's page shows, from rows of the books given newest first. A match of one was practice and is left out.
 * `players` is whatever the books kept for the match: anything in it that is not a player is passed over.
 */
export function recentMatches(rows: readonly { at: number; mode: string; players: unknown }[], members: readonly string[]): ClubMatch[] {
  const ours = new Set(members), out: ClubMatch[] = []
  for (const r of rows) {
    const players = (Array.isArray(r.players) ? r.players : []).filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null)
      .map(p => ({ name: typeof p.name === 'string' && p.name ? p.name : 'A player', place: typeof p.place === 'number' && Number.isFinite(p.place) ? p.place : 0, member: typeof p.id === 'string' && ours.has(p.id) }))
      .sort((a, b) => a.place - b.place)
    if (players.length > 1) out.push({ at: r.at, mode: r.mode, players })
    if (out.length >= RECENT_SHOWN) break
  }
  return out
}

// ---------- club matches: one club against another ----------

/** the most challenges one club may have sent and not yet had answered */
export const MAX_CHALLENGES = 5
/** how many a side a club match may be */
export const WAR_SIZES: readonly number[] = [2, 3, 4]
/** how far ahead the two clubs may say they mean to play */
const WAR_AHEAD_MS = 60 * 86_400_000
/** a challenge nobody answered or played is dropped after this long */
export const CHALLENGE_KEPT_MS = 30 * 86_400_000

/** One side of a club match, as the room and the lists show it. */
export interface ClubSide { id: string; tag: string; colour: number }
/** What a room is told when it is the room of a club match: the challenge it settles, how many a side, and the two clubs. `a` plays as side 0. */
export interface ClubWar { id: string; size: number; a: ClubSide; b: ClubSide }
/** What the books are told when a club match ends. `winner` is a club's id, or empty for a draw. */
export interface ClubWarResult { id: string; a: string; b: string; winner: string }
/** A challenge as a member sees it. `code` is the room of an agreed match, once someone has asked for it. */
export interface ClubChallenge { id: string; against: { id: string; name: string; tag: string; colour: number }; size: number; at: number | null; code?: string }
/** One club match a club has played, as its page shows it. `won` is null for a draw. */
export interface ClubWarRow { at: number; against: { id: string; name: string; tag: string; colour: number }; won: boolean | null }

/** The owner and officers send a challenge, answer one and take one back. */
export const mayChallenge = (role: ClubRole): boolean => role !== 'member'

/**
 * Why club `from` may not challenge club `to`, or null if it may. `sent` is how many of its challenges wait for an
 * answer, and `between` whether the two already have one that has not been played.
 */
export function challengeProblem(from: string, to: string, size: unknown, sent: number, between: boolean): string | null {
  if (from === to) return 'a club cannot challenge itself'
  if (!WAR_SIZES.includes(size as number)) return 'a club match is 2, 3 or 4 a side'
  if (between) return 'there is already a challenge between these clubs'
  if (sent >= MAX_CHALLENGES) return 'too many challenges are waiting'
  return null
}

/** When the two clubs mean to play: a moment to come, null when none was given, undefined when what was given cannot be one. */
export function warTime(raw: unknown, now: number): number | null | undefined {
  if (raw === undefined || raw === null) return null
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= now && raw <= now + WAR_AHEAD_MS ? Math.round(raw) : undefined
}

function cleanSide(raw: unknown): ClubSide | null {
  const s = (raw ?? {}) as Record<string, unknown>
  return typeof s.id === 'string' && CLUB_ID.test(s.id) && typeof s.tag === 'string' && /^[A-Z0-9]{2,4}$/.test(s.tag) && goodColour(s.colour) ? { id: s.id, tag: s.tag, colour: s.colour } : null
}

/** A club match as a room will keep it, with nothing else that came with it; null if any part does not read. */
export function cleanWar(raw: unknown): ClubWar | null {
  const w = (raw ?? {}) as Record<string, unknown>, a = cleanSide(w.a), b = cleanSide(w.b)
  if (typeof w.id !== 'string' || !CLUB_ID.test(w.id) || !WAR_SIZES.includes(w.size as number) || !a || !b || a.id === b.id) return null
  return { id: w.id, size: w.size as number, a, b }
}

/** The side someone of this club plays on, or null: they are of neither club and can only watch. */
export const warSide = (war: ClubWar, club: string | undefined): 0 | 1 | null => (club === war.a.id ? 0 : club === war.b.id ? 1 : null)

/** How a finished club match is counted: for the club whose side came first, or for neither when they are level or one side is not there. */
export function warResult(war: ClubWar, players: readonly { team?: number; place: number }[]): ClubWarResult {
  const first = (side: number) => players.some(p => p.team === side && p.place === 1), there = (side: number) => players.some(p => p.team === side)
  const winner = !there(0) || !there(1) || first(0) === first(1) ? '' : first(0) ? war.a.id : war.b.id
  return { id: war.id, a: war.a.id, b: war.b.id, winner }
}

/** Which of the ids asked about are in a room now, in the order asked. */
export function inRooms(ids: readonly string[], rooms: readonly { ids?: readonly string[] }[]): string[] {
  const there = new Set(rooms.flatMap(r => r.ids ?? []))
  return ids.filter(id => there.has(id))
}
