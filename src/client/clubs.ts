import { auth } from './net'
import { WAR_SIZES, warTime, type ClubChallenge, type ClubWarRow } from '../shared/clubs'
export { WAR_SIZES, type ClubChallenge, type ClubWarRow }

/** Every word the game says to the clubs server is in this file, so it can be checked against the server in one place. */
export type ClubRole = 'owner' | 'officer' | 'member'
export type ClubJoin = 'open' | 'request'
export interface ClubRow { id: string; name: string; tag: string; colour: number; join: ClubJoin; members: number; points: number; /** club matches won and lost */ wins?: number; losses?: number }
export interface ClubMember { id: string; name: string; role: ClubRole; points: number; placed: boolean }
/** Someone by id and the name the books show for them. */
export interface Person { id: string; name: string }
/** One counted match a member played, as anyone may see it: who came where, and which of them are members. */
export interface ClubMatch { at: number; mode: string; players: { name: string; place: number; member: boolean }[] }
/** The hardest single shot by a member in a match this week. */
export interface ClubBest { name: string; dmg: number; at: number }
/** An invitation as the invited player sees it. */
export interface ClubInvite { id: string; name: string; tag: string; colour: number }
/** The week's shared goal: daily missions finished by all members together. */
export interface ClubGoal { week: string; done: number; target: number; reward: number; met: boolean }
export type ClubFull = ClubRow & { members: ClubMember[]; goal?: ClubGoal; recent?: ClubMatch[]; best?: ClubBest | null; /** the club matches it played, newest first */ matches?: ClubWarRow[] }
/** A member's view of their club's challenges: those to answer, those sent, and the matches agreed and not yet played. */
export interface ClubChallenges { incoming: ClubChallenge[]; outgoing: ClubChallenge[]; agreed: ClubChallenge[] }
export type ClubSort = 'points' | 'wins'
/** One line on a club's message board. `role` is empty when the writer has since left. */
export interface ClubPost { id: number; by: string; role: ClubRole | ''; mine: boolean; text: string; at: number }
/** A member's own view of their club: requests come only to the owner and officers. */
export interface ClubMine { role: ClubRole; requests: { id: string; name: string }[]; /** invitations not yet answered: owner and officers only */ invites?: Person[]; /** the members in a room right now */ online?: string[] }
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

/** the longest message the board takes, and how often an open club page asks for the board again */
export const POST_MAX = 200, BOARD_EVERY_MS = 20_000
const ROLES: readonly string[] = ['owner', 'officer', 'member']
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The weekly goal as it is drawn: never past its target, with how full the bar is. Null when the server sent none or an odd one. */
export function goalOf(raw: unknown): { done: number; target: number; reward: number; met: boolean; share: number } | null {
  const g = raw as Partial<ClubGoal> | null | undefined
  if (!g || !num(g.done) || !num(g.target) || g.target <= 0) return null
  const done = Math.max(0, Math.min(g.target, Math.floor(g.done)))
  return { done, target: g.target, reward: num(g.reward) ? g.reward : 0, met: g.met === true || done >= g.target, share: done / g.target }
}

/** The board's posts as the screen may trust them: anything not shaped like a post is left out. */
export function cleanPosts(raw: unknown): ClubPost[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((p): p is ClubPost => !!p && num(p.id) && typeof p.by === 'string' && typeof p.text === 'string' && num(p.at))
    .map(p => ({ id: p.id, by: p.by, role: ROLES.includes(p.role) ? p.role : '', mine: p.mine === true, text: p.text, at: p.at }))
}

/** Whether a post may be deleted by someone of role `mine`: their own always, anyone's for the owner and officers. */
export const mayUnpost = (mine: ClubRole, own: boolean): boolean => own || mine !== 'member'

/** Whether a message is worth sending: something in it, and no longer than the board takes. */
export const postFits = (text: string): boolean => { const n = text.trim().length; return n >= 1 && n <= POST_MAX }

/** the most invitations a club may have waiting, how many people the invite list offers, and how many matches a club's page shows */
export const INVITES_MAX = 20, INVITE_SHOW = 30, RECENT_SHOW = 5
const people = (raw: unknown): Person[] => (Array.isArray(raw) ? raw : [])
  .filter((p): p is Person => !!p && typeof p.id === 'string' && !!p.id).map(p => ({ id: p.id, name: typeof p.name === 'string' ? p.name : '' }))

/**
 * Who the invite list offers: friends first, then the people played with, the latest first, each once, and nobody in
 * `taken` (the members and those already invited). Whether someone is in another club only the server knows.
 */
export function invitable(friends: unknown, met: unknown, taken: Iterable<string>): Person[] {
  const seen = new Set(taken)
  const late = (Array.isArray(met) ? [...met] : []).sort((a, b) => (num(b?.last) ? b.last : 0) - (num(a?.last) ? a.last : 0))
  return [...people(friends), ...people(late)].filter(p => !seen.has(p.id) && !!seen.add(p.id)).slice(0, INVITE_SHOW)
}

/** The invitations a player has received, as their page may trust them. */
export function cleanInvites(raw: unknown): ClubInvite[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((c): c is ClubInvite => !!c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.tag === 'string')
    .map(c => ({ id: c.id, name: c.name, tag: c.tag, colour: num(c.colour) ? c.colour : 0 }))
}

/** A club's latest matches as its page draws them: each in order of place, the newest few, nothing oddly shaped. */
export function cleanRecent(raw: unknown): ClubMatch[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((m): m is ClubMatch => !!m && num(m.at) && typeof m.mode === 'string' && Array.isArray(m.players))
    .map(m => ({ at: m.at, mode: m.mode, players: m.players.filter(p => !!p && typeof p.name === 'string' && num(p.place))
      .map(p => ({ name: p.name, place: p.place, member: p.member === true })).sort((a, b) => a.place - b.place) }))
    .filter(m => m.players.length > 0).slice(0, RECENT_SHOW)
}

/** The week's best shot, the damage as a whole number. Null when there is none yet. */
export function bestOf(raw: unknown): ClubBest | null {
  const b = raw as Partial<ClubBest> | null | undefined
  if (!b || typeof b.name !== 'string' || !num(b.dmg) || b.dmg <= 0) return null
  return { name: b.name, dmg: Math.round(b.dmg), at: num(b.at) ? b.at : 0 }
}

// ---------- club matches: one club against another ----------

/** how many club matches a club's page shows */
export const WARS_SHOW = 10
const whole = (v: unknown): number => (num(v) && v > 0 ? Math.floor(v) : 0)

/** What follows /api/clubs when the list is asked for: what to look for, and the order when it is not by points. */
export function clubsPath(q: string, sort: ClubSort): string {
  const parts = [q && `q=${encodeURIComponent(q)}`, sort === 'wins' && 'sort=wins'].filter(Boolean)
  return parts.length ? `?${parts.join('&')}` : ''
}

/** The day and time typed into the challenge form: a moment to come, null when left empty, undefined when it cannot be played then. */
export function warAt(text: string, now: number): number | null | undefined {
  if (!text.trim()) return null
  const ms = new Date(text).getTime()
  return Number.isFinite(ms) ? warTime(ms, now) : undefined
}

/** The other club of a challenge or a played match. One that has since gone comes with nothing in it. */
function against(raw: unknown): ClubChallenge['against'] | null {
  const c = raw as Partial<ClubChallenge['against']> | null | undefined
  if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.tag !== 'string') return null
  return { id: c.id, name: c.name, tag: c.tag, colour: num(c.colour) ? c.colour : 0 }
}

/** A club's challenges as its page may trust them. A room's code is followed only when it is shaped like one. */
export function cleanChallenges(raw: unknown): ClubChallenges {
  const all = (raw ?? {}) as Record<string, unknown>
  const list = (v: unknown): ClubChallenge[] => (Array.isArray(v) ? v : []).flatMap((h: Partial<ClubChallenge> | null) => {
    const other = against(h?.against)
    if (!h || !other || !other.id || typeof h.id !== 'string' || !WAR_SIZES.includes(h.size as number)) return []
    return [{ id: h.id, against: other, size: h.size as number, at: num(h.at) ? h.at : null, ...(typeof h.code === 'string' && /^[A-Z]{5}$/.test(h.code) ? { code: h.code } : {}) }]
  })
  return { incoming: list(all.incoming), outgoing: list(all.outgoing), agreed: list(all.agreed) }
}

/** The club matches a club played, as its page draws them: anything but won or lost reads as a draw. */
export function cleanWars(raw: unknown): ClubWarRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((m: Partial<ClubWarRow> | null) => {
    const other = against(m?.against)
    return m && other && num(m.at) ? [{ at: m.at, against: other, won: typeof m.won === 'boolean' ? m.won : null }] : []
  }).slice(0, WARS_SHOW)
}

/** A club's matches won and lost, as whole numbers: an older server sends neither. */
export const recordOf = (raw: unknown): { wins: number; losses: number } => {
  const c = (raw ?? {}) as { wins?: unknown; losses?: unknown }
  return { wins: whole(c.wins), losses: whole(c.losses) }
}

/** Why a club match cannot start yet, as a word key: each side needs someone, and both the same number. Null when it can. */
export function warWait(players: readonly { team?: number }[]): string | null {
  const a = players.filter(p => p.team === 0).length, b = players.filter(p => p.team === 1).length
  if (!a || !b) return 'lobby.war.needBoth'
  if (a !== b) return 'lobby.war.uneven'
  return a < 2 ? 'lobby.war.two' : null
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
  /** the best 50 by points, or by club matches won; `q` narrows by name or tag */
  list: (q = '', sort: ClubSort = 'points') => ask<{ clubs: ClubRow[] }>(clubsPath(q, sort)),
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
  /** the message board, newest first: members only */
  board: (id: string) => ask<{ posts: ClubPost[] }>(at(id, 'board'), {}),
  post: (id: string, text: string) => ask<{ ok: true }>(at(id, 'post'), { text }),
  unpost: (id: string, post: number) => ask<{ ok: true }>(at(id, 'unpost'), { post }),
  /** owner and officers: someone invited may join at once, whatever the join rule */
  invite: (id: string, target: string) => ask<{ ok: true }>(at(id, 'invite'), { target }),
  uninvite: (id: string, target: string) => ask<{ ok: true }>(at(id, 'uninvite'), { target }),
  /** the invited player turns an invitation down */
  refuse: (id: string) => ask<{ ok: true }>(at(id, 'refuse'), {}),
  /** owner and officers of club `id` ask club `to` for a match of `size` a side, at a time if one is meant */
  challenge: (id: string, to: string, size: number, when: number | null) => ask<{ ok: true }>(at(id, 'challenge'), { to, size, ...(when === null ? {} : { at: when }) }),
  challenges: (id: string) => ask<ClubChallenges>(at(id, 'challenges'), {}),
  answerChallenge: (id: string, challenge: string, accept: boolean) => ask<{ ok: true }>(at(id, 'challenge/answer'), { challenge, accept }),
  withdraw: (id: string, challenge: string) => ask<{ ok: true }>(at(id, 'challenge/withdraw'), { challenge }),
  /** the one room of an agreed match: the same code for every member of both clubs */
  war: (id: string, challenge: string) => ask<{ code: string }>(at(id, 'war'), { challenge }),
}

/** The asker's friends, as the profile's friend list gets them. Empty for a guest, or when the server cannot be reached. */
export async function myFriends(): Promise<Person[]> {
  try {
    const res = await fetch('/api/friends', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(auth()) })
    return res.ok ? people(((await res.json()) as { friends?: unknown } | null)?.friends) : []
  } catch { return [] }
}
