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
 * an id missing from it is a guest. `have` is how many `me` has asked for already.
 */
export function mayAdd(me: string, other: string, names: Record<string, string>, have: number): 'self' | 'login' | 'guest' | 'full' | null {
  if (!(me in names)) return 'login'
  if (me === other) return 'self'
  if (!ID.test(other) || !(other in names)) return 'guest'
  return have >= MAX_FRIENDS ? 'full' : null
}
