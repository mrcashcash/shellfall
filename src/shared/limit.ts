/** One more hit at `now`: allowed if fewer than `max` happened in the last `windowMs`. Returns the times to keep. */
export function hit(times: readonly number[], now: number, max: number, windowMs: number): { ok: boolean; times: number[] } {
  const recent = times.filter(t => now - t < windowMs)
  return recent.length < max ? { ok: true, times: [...recent, now] } : { ok: false, times: recent }
}

/** The key an address is counted under: an IPv4 address is itself, an IPv6 address is its /64, which is what one customer is given. */
export function netKey(ip: string): string {
  if (!ip) return 'unknown'
  if (!ip.includes(':')) return ip
  const [head, tail = ''] = ip.split('%')[0].split('::')
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : []
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left
  return groups.slice(0, 4).map(g => (parseInt(g, 16) || 0).toString(16)).join(':')
}

/** Drops keys with no hit inside the window; if there are still more than `most`, the stalest go first. */
export function prune(hits: Map<string, number[]>, now: number, windowMs: number, most: number): void {
  for (const [key, times] of hits) if (!times.some(t => now - t < windowMs)) hits.delete(key)
  if (hits.size <= most) return
  const stalest = [...hits].sort((a, b) => Math.max(...a[1]) - Math.max(...b[1]))
  for (const [key] of stalest.slice(0, hits.size - most)) hits.delete(key)
}

/** May `net` open one more connection, given the addresses of those already held (in any state)? */
export function mayConnect(held: readonly string[], net: string, perNet: number, total: number): boolean {
  return held.length < total && held.filter(n => n === net).length < perNet
}
