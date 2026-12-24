/**
 * Friends, for accounts only. Each account keeps a list of the accounts it has asked for; two are friends when each is on the
 * other's list. So asking, accepting and being friends are one act done by one side or by both, and removing undoes it for both.
 */
export type FriendLink = 'none' | 'asked' | 'asking' | 'friends'
/** the most accounts one account may ask for */
export const MAX_FRIENDS = 200
const ID = /^[0-9a-f]{16}$/

/** How I stand to someone: `mine` is whether I asked for them, `theirs` whether they asked for me. */
export function linkOf(mine: boolean, theirs: boolean): FriendLink {
  return mine ? (theirs ? 'friends' : 'asked') : theirs ? 'asking' : 'none'
}

/** My lists, from the accounts I asked for and the accounts that asked for me, each in the order given. */
export function friendLists(mine: readonly string[], theirs: readonly string[]): { friends: string[]; asked: string[]; asking: string[] } {
  return { friends: mine.filter(id => theirs.includes(id)), asked: mine.filter(id => !theirs.includes(id)), asking: theirs.filter(id => !mine.includes(id)) }
}

/**
 * Why `me` may not ask for `other`, or null if they may. `names` holds the accounts among the two, as the account book gives them:
 * an id missing from it is a guest. `have` is how many `me` has asked for already. `met` is whether `me` has played with `other`,
 * or `other` has already asked for `me`: nobody else can be asked, and a stranger is told the same thing whether or not they
 * are an account, so the answer cannot be used to find out who has one.
 */
export function mayAdd(me: string, other: string, names: Record<string, string>, have: number, met = false): 'self' | 'login' | 'stranger' | 'guest' | 'full' | null {
  if (!(me in names)) return 'login'
  if (me === other) return 'self'
  if (!met || !ID.test(other)) return 'stranger'
  if (!(other in names)) return 'guest'
  return have >= MAX_FRIENDS ? 'full' : null
}

/**
 * The name to show for someone on a list. A login name is shown only between friends: until both have asked, it is the name
 * they played under, so asking for someone never reveals what they log in as.
 */
export function shownName(link: FriendLink, username: string, played: string | undefined): string {
  return link === 'friends' ? username : played || 'A player'
}

/** What a room says about itself, as far as finding a friend goes. */
export interface Whereabouts { code: string; phase: string; players: number; /** its host has put it on the public list */ open?: boolean; /** the people in it now */ ids?: readonly string[]; /** not one a newcomer can be seated in: a set challenge, a duel, a one-player mode */ closed?: boolean }

/**
 * The room each friend is waiting in, where it can still be joined: on the public list, between matches, with a seat to spare.
 * A private room is never named: its code is the invitation, and only its host hands that out.
 */
export function friendRooms(friends: readonly string[], rooms: readonly Whereabouts[], seats: number): Record<string, string> {
  const out: Record<string, string> = {}, mine = new Set(friends)
  for (const r of rooms) {
    if (!r.open || r.phase !== 'lobby' || r.closed || r.players >= seats) continue
    for (const id of r.ids ?? []) if (mine.has(id) && !(id in out)) out[id] = r.code
  }
  return out
}
