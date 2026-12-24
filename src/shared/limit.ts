/** One more hit at `now`: allowed if fewer than `max` happened in the last `windowMs`. Returns the times to keep. */
export function hit(times: readonly number[], now: number, max: number, windowMs: number): { ok: boolean; times: number[] } {
  const recent = times.filter(t => now - t < windowMs)
  return recent.length < max ? { ok: true, times: [...recent, now] } : { ok: false, times: recent }
}
