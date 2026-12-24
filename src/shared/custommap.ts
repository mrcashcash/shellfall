import { GRID, HALF, MAX_HEIGHT } from './constants'
import { reshape, type Patch } from './terrain'
import type { Terrain } from './types'

/** Heights are kept as one byte each: fine enough that nobody can see the steps. */
const STEP = MAX_HEIGHT / 255
const CELLS = GRID * GRID
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
/** how long a packed map is, always */
export const MAP_CHARS = Math.ceil((CELLS * 4) / 3)

/** A ground's heights as text that can be sent, saved and shared. */
export function encodeMap(h: ArrayLike<number>): string {
  let out = ''
  const byte = (i: number) => (i < CELLS ? Math.max(0, Math.min(255, Math.round(h[i] / STEP))) : 0)
  for (let i = 0; i < CELLS; i += 3) {
    const n = (byte(i) << 16) | (byte(i + 1) << 8) | byte(i + 2)
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < CELLS ? B64[(n >> 6) & 63] : '') + (i + 2 < CELLS ? B64[n & 63] : '')
  }
  return out
}

/** The heights a packed map holds, or null if the text is not a whole map. */
export function decodeMap(text: unknown): Float32Array | null {
  if (typeof text !== 'string' || text.length !== MAP_CHARS) return null
  const h = new Float32Array(CELLS)
  let at = 0
  for (let i = 0; i < text.length; i += 4) {
    let n = 0
    for (let k = 0; k < 4; k++) {
      const v = i + k < text.length ? B64.indexOf(text[i + k]) : 0
      if (v < 0) return null
      n = (n << 6) | v
    }
    for (const b of [n >> 16, (n >> 8) & 255, n & 255]) if (at < CELLS) h[at++] = b * STEP
  }
  return h
}

export type Brush = 'raise' | 'lower' | 'smooth' | 'flatten'

/** One dab of a map-editor brush at (x, z). `level` is the height a flatten pulls toward. */
export function brush(t: Terrain, kind: Brush, x: number, z: number, r: number, strength: number, level = 0): Patch {
  const soft = (q: number) => 0.5 * (1 + Math.cos(Math.PI * q))
  if (kind === 'raise') return reshape(t, x, z, r, (old, q) => old + strength * soft(q))
  if (kind === 'lower') return reshape(t, x, z, r, (old, q) => old - strength * soft(q))
  if (kind === 'flatten') return reshape(t, x, z, r, (old, q) => old + (level - old) * Math.min(1, strength * 0.12) * (q < 0.6 ? 1 : soft((q - 0.6) / 0.4)))
  // smooth: each point moves toward the average of its neighbours, as they were before this dab
  const before = t.h.slice(), n = t.n
  const patch = reshape(t, x, z, r, old => old)
  for (let iz = patch.z0; iz < patch.z0 + patch.d; iz++) {
    for (let ix = patch.x0; ix < patch.x0 + patch.w; ix++) {
      const q = Math.hypot(ix * t.cell - HALF - x, iz * t.cell - HALF - z) / r
      if (q >= 1) continue
      let sum = 0, count = 0
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const jx = ix + dx, jz = iz + dz
        if (jx < 0 || jz < 0 || jx >= n || jz >= n) continue
        sum += before[jz * n + jx]; count++
      }
      const i = iz * n + ix
      t.h[i] = before[i] + (sum / count - before[i]) * Math.min(1, strength * 0.2) * soft(q)
      patch.h[(iz - patch.z0) * patch.w + (ix - patch.x0)] = t.h[i]
    }
  }
  return patch
}

/** how many shared maps one person may keep on the server, and how many it keeps in all */
export const MAPS_EACH = 5, MAPS_ALL = 2000
/** a shared map is kept this long, so a store that fills up empties again by itself */
export const MAP_LIFE_MS = 60 * 86_400_000
/** how many lapsed maps one upload clears away */
export const LAPSE_BATCH = 40
export interface SharedMap { code: string; owner: string; at: number; /** given by its maker when they chose to list it for everyone */ name?: string; likes?: number; reports?: number; /** how many of its reports the operator has looked at and set aside */ forgiven?: number }

/**
 * Adds a shared map to the list. A person over their allowance loses their own oldest, never anyone else's;
 * when the store is full of other people's maps the new one is refused.
 */
export function admitMap(index: readonly SharedMap[], owner: string, code: string, at: number, most = MAPS_ALL, name?: string): { index: SharedMap[]; dropped: string[]; refused?: boolean } {
  // oldest first, and only a batch at a time: storage deletes a limited number of keys in one go
  const lapsed = index.filter(m => at - m.at > MAP_LIFE_MS).sort((a, b) => a.at - b.at).slice(0, LAPSE_BATCH).map(m => m.code)
  const mine = index.filter(m => m.owner === owner && !lapsed.includes(m.code)).sort((a, b) => a.at - b.at)
  const dropped = [...lapsed, ...mine.slice(0, Math.max(0, mine.length - MAPS_EACH + 1)).map(m => m.code)]
  const kept = index.filter(m => !dropped.includes(m.code))
  if (kept.length >= most) return { index: [...index], dropped: [], refused: true }
  return { index: [...kept, { code, owner, at, ...(name ? { name } : {}) }], dropped }
}

/** this many different people reporting a listed map takes it off the list until someone has looked */
export const REPORTS_TO_HIDE = 3

/** Reports nobody has looked at yet. */
const openReports = (m: SharedMap): number => (m.reports ?? 0) - (m.forgiven ?? 0)

/** Reported off the list: by at least REPORTS_TO_HIDE people, and by at least half as many as like it, so a few cannot remove what many enjoy. */
export const reportedAway = (m: SharedMap): boolean => openReports(m) >= Math.max(REPORTS_TO_HIDE, Math.ceil((m.likes ?? 0) / 2))

/** A name for a listed map: letters, digits and spaces of any language, single-spaced, at most 24 long. Null if nothing is left. */
export function mapName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const plain = raw.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim()
  return plain || null
}

/** The maps anyone may browse: listed by their makers and not reported away. Newest or best liked first. */
export function publicMaps(index: readonly SharedMap[], sort: 'new' | 'liked', most = 30): { code: string; name: string; likes: number; at: number }[] {
  return index.filter(m => m.name && !reportedAway(m))
    .map(m => ({ code: m.code, name: m.name!, likes: m.likes ?? 0, at: m.at }))
    .sort((a, b) => (sort === 'liked' ? b.likes - a.likes || b.at - a.at : b.at - a.at)).slice(0, most)
}

/** What the operator has to look at: listed maps with open reports, those already hidden first. */
export function reportedMaps(index: readonly SharedMap[], most = 100): { code: string; name: string; likes: number; reports: number; at: number; hidden: boolean }[] {
  return index.filter(m => m.name && openReports(m) > 0)
    .map(m => ({ code: m.code, name: m.name!, likes: m.likes ?? 0, reports: openReports(m), at: m.at, hidden: reportedAway(m) }))
    .sort((a, b) => Number(b.hidden) - Number(a.hidden) || b.reports - a.reports || b.at - a.at).slice(0, most)
}

/** The operator found nothing wrong: the reports so far no longer count. Whoever sent them cannot send them again. */
export function clearReports(index: readonly SharedMap[], code: string): SharedMap[] {
  return index.map(m => (m.code === code ? { ...m, forgiven: m.reports ?? 0 } : m))
}

/** One more voter on a like or a report: counted once a person, and not at all once the list is full. */
export function vote(voters: readonly string[], who: string, most = 500): { voters: string[]; added: boolean } {
  if (voters.includes(who) || voters.length >= most) return { voters: [...voters], added: false }
  return { voters: [...voters, who], added: true }
}
