/**
 * Crash reports: what a browser tells the server when the game breaks on it, so that somebody finds out.
 * A report says what went wrong and where in the code. It never says who: no player, no room, no address typed into a link.
 */
export interface Oops { key: string; msg: string; stack: string; page: string; ua: string; build: string }

export const OOPS_MAX_PER_VISIT = 5
/** how many different faults the server keeps; the oldest-seen goes when a new one arrives */
export const OOPS_KEPT = 200

/** Any web address, taken down to its path: the host, the query and the fragment are dropped, a `:line:column` tail stays. */
const bare = (text: string): string => text.replace(/\b(?:https?|wss?):\/\/[^\s/)]+([^\s)?#]*)(?:[?#][^\s):]*)?/g, (_, path: string) => path || '/')
const text = (v: unknown, most: number): string => (typeof v === 'string' ? bare(v).trim().slice(0, most) : '')

/** FNV-1a, as eight hex digits: enough to tell one fault from another. */
function hash(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** A report made safe to send and to store, or null when it is not a report. */
export function tidyOops(raw: unknown): Oops | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const msg = text(r.msg, 300)
  if (!msg) return null
  const stack = text(r.stack, 2000)
  // which kind of screen: the first part of the path and nothing after it
  const first = typeof r.page === 'string' ? /^\/([a-z]{1,8})(?:\/|$)/.exec(r.page)?.[1] : undefined
  return { key: hash(`${msg}\n${stack.split('\n').slice(0, 3).join('\n')}`), msg, stack, page: first ? `/${first}` : '/', ua: text(r.ua, 200), build: text(r.build, 60) }
}

/** Says whether this visit may send a report with this key: each fault once, and only a few faults in all. */
export function oopsGate(): (key: string) => boolean {
  const sent = new Set<string>()
  return key => {
    if (sent.has(key) || sent.size >= OOPS_MAX_PER_VISIT) return false
    sent.add(key)
    return true
  }
}
