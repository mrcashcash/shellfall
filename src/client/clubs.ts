import { auth } from './net'

/** Every word the game says to the clubs server is in this file, so it can be checked against the server in one place. */
export type ClubRole = 'owner' | 'officer' | 'member'
export type ClubJoin = 'open' | 'request'
export interface ClubRow { id: string; name: string; tag: string; colour: number; join: ClubJoin; members: number; points: number }
export interface ClubMember { id: string; name: string; role: ClubRole; points: number; placed: boolean }
export type ClubFull = ClubRow & { members: ClubMember[] }
/** A member's own view of their club: requests come only to the owner and officers. */
export interface ClubMine { role: ClubRole; requests: { id: string; name: string }[] }
/** What /api/me says of the asker's club. */
export interface MyClub { id: string; name: string; tag: string; colour: number; role: ClubRole }
/** Every answer is either what was asked for or a short reason in English. */
export type Answer<T> = T | { error: string }

/** the most members a club holds */
export const CLUB_MAX = 30
export const NAME_MIN = 3, NAME_MAX = 24, TAG_MIN = 2, TAG_MAX = 4

/** A tag as it is kept: capital letters and digits, four at most. Used on every keystroke of the tag box. */
export const cleanTag = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, TAG_MAX)

/** What is wrong with a new club's name or tag, as a word key, before the server is asked. Null when both will do. */
export function formProblem(name: string, tag: string): string | null {
  const n = name.trim().length
  if (n < NAME_MIN || n > NAME_MAX) return 'club.new.badName'
  if (tag.length < TAG_MIN || tag.length > TAG_MAX) return 'club.new.badTag'
  return null
}

/** Whether someone of role `mine` may remove someone of role `theirs`: the owner anyone else, an officer only plain members. */
export function mayRemove(mine: ClubRole, theirs: ClubRole): boolean {
  if (theirs === 'owner') return false
  return mine === 'owner' || (mine === 'officer' && theirs === 'member')
}

/** The reason out of an answer, or null when it went well. */
export const errorOf = (a: unknown): string | null => (a && typeof a === 'object' && typeof (a as { error?: unknown }).error === 'string' ? (a as { error: string }).error : null)

/** One ask. A server that cannot be reached, or that answers with something other than JSON, reads as the error 'unreachable'. */
async function ask<T>(path: string, body?: Record<string, unknown>): Promise<Answer<T>> {
  try {
    const res = await fetch(`/api/clubs${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...auth(), ...body }) } : undefined)
    const got = (await res.json()) as Answer<T> | null
    if (!got || typeof got !== 'object') return { error: 'unreachable' }
    // a refusal without a reason still must not pass for a good answer
    return res.ok || errorOf(got) ? got : { error: 'refused' }
  } catch { return { error: 'unreachable' } }
}
const at = (id: string, what: string) => `/${encodeURIComponent(id)}/${what}`

/** the name this player goes by, for a club's lists until a finished match has put one in the books */
const myName = (): string => { try { return localStorage.getItem('shellfall.name') ?? '' } catch { return '' } }

export const clubs = {
  /** the best 50 by points; `q` narrows by name or tag */
  list: (q = '') => ask<{ clubs: ClubRow[] }>(q ? `?q=${encodeURIComponent(q)}` : ''),
  get: (id: string) => ask<{ club: ClubFull }>(`/${encodeURIComponent(id)}`),
  create: (c: { name: string; tag: string; colour: number; join: ClubJoin }) => ask<{ club: ClubRow }>('', { ...c, as: myName() }),
  join: (id: string) => ask<{ ok: true; state: 'member' | 'asked' }>(at(id, 'join'), { as: myName() }),
  leave: (id: string) => ask<{ ok: true }>(at(id, 'leave'), {}),
  answer: (id: string, target: string, accept: boolean) => ask<{ ok: true }>(at(id, 'answer'), { target, accept }),
  kick: (id: string, target: string) => ask<{ ok: true }>(at(id, 'kick'), { target }),
  role: (id: string, target: string, role: 'officer' | 'member') => ask<{ ok: true }>(at(id, 'role'), { target, role }),
  settings: (id: string, s: { join?: ClubJoin; colour?: number }) => ask<{ club: ClubRow }>(at(id, 'settings'), s),
  mine: (id: string) => ask<ClubMine>(at(id, 'mine'), {}),
  /** the club's own private room: the same code for every member while it stands */
  room: (id: string) => ask<{ code: string }>(at(id, 'room'), {}),
}
