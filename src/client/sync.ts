import { further } from '../shared/tutorial'
import { SYNC_KEYS, type Progress } from '../shared/account'

const parse = (text: string | undefined): unknown => {
  if (text === undefined) return undefined
  try { return JSON.parse(text) } catch { return undefined }
}
const count = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)

/** The better of two bests for a day or a week: the later day wins, and on the same day the higher score. */
function laterBest(a: string | undefined, b: string | undefined): string | undefined {
  const x = parse(a) as { day?: unknown; best?: unknown } | undefined, y = parse(b) as { day?: unknown; best?: unknown } | undefined
  const ok = (v: typeof x): v is { day: string; best: number } => !!v && typeof v.day === 'string' && typeof v.best === 'number'
  if (!ok(x)) return ok(y) ? b : undefined
  if (!ok(y)) return a
  if (x.day !== y.day) return x.day > y.day ? a : b
  return x.best >= y.best ? a : b
}

/**
 * What a device has, joined with what an account has, keeping the best of each. Used the first time an account is
 * logged in to, so that what was earned as a guest on that device is not lost. After that the account is simply what is shown.
 */
export function mergeProgress(device: Progress, account: Progress): Progress {
  const out: Progress = {}
  // the account's own choice where there is one, else the device's
  for (const key of ['name', 'look', 'coached'] as const) { const v = account[key] ?? device[key]; if (v !== undefined) out[key] = v }

  // the walk-through: whichever is further along, so nobody is sent back through steps they finished elsewhere
  if (device.tutorial !== undefined || account.tutorial !== undefined) out.tutorial = further(device.tutorial, account.tutorial)

  const a = parse(device.campaign), b = parse(account.campaign)
  const stars = (v: unknown): number[] => (Array.isArray(v) ? v.map(n => Math.min(3, count(n))) : [])
  const sa = stars(a), sb = stars(b)
  if (sa.length || sb.length) out.campaign = JSON.stringify(Array.from({ length: Math.max(sa.length, sb.length) }, (_, i) => Math.max(sa[i] ?? 0, sb[i] ?? 0)))

  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const medals = [...new Set([...list(parse(account.medals)), ...list(parse(device.medals))])]
  if (medals.length) out.medals = JSON.stringify(medals)

  const ra = parse(device.record) as { played?: unknown; won?: unknown } | undefined, rb = parse(account.record) as { played?: unknown; won?: unknown } | undefined
  const played = Math.max(count(ra?.played), count(rb?.played)), won = Math.max(count(ra?.won), count(rb?.won))
  if (played) out.record = JSON.stringify({ played, won: Math.min(won, played) })

  for (const key of ['daily', 'weekly'] as const) { const v = laterBest(device[key], account[key]); if (v !== undefined) out[key] = v }

  // drawn maps: the account's first, then any of the device's that are not the same drawing, up to what the editor keeps
  const maps = (v: unknown): { name: string; data: string }[] => (Array.isArray(v) ? v.filter((m): m is { name: string; data: string } => !!m && typeof m.name === 'string' && typeof m.data === 'string') : [])
  const all = [...maps(parse(account.maps))]
  for (const m of maps(parse(device.maps))) if (!all.some(k => k.data === m.data)) all.push(m)
  if (all.length) out.maps = JSON.stringify(all.slice(0, 12))
  return out
}

/** The notes as one text, in a fixed order, to tell whether anything has changed since they were last saved. */
export const progressKey = (p: Progress): string => JSON.stringify(SYNC_KEYS.map(k => p[k] ?? null))
