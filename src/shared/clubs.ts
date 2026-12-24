/**
 * Clubs: a named group of up to thirty players with a short tag and a colour. A player is in one club at most.
 * These are the rules only; the server keeps the clubs and asks here what is allowed.
 */
export type ClubRole = 'owner' | 'officer' | 'member'
/** 'open': anyone may walk in. 'request': they ask, and the owner or an officer answers. */
export type ClubJoin = 'open' | 'request'
/** A club as lists show it. */
export interface ClubRow { id: string; name: string; tag: string; colour: number; join: ClubJoin; members: number; points: number }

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
