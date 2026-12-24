import { CELL, GRID, HALF, MAX_HEIGHT, MIN_HEIGHT } from './constants'
import type { Rng } from './rng'
import type { MapId, Terrain, Vec3 } from './types'

export interface Patch { x0: number; z0: number; w: number; d: number; h: number[] }

const smooth = (t: number) => t * t * (3 - 2 * t)
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export function flatTerrain(height: number): Terrain {
  return { n: GRID, cell: CELL, h: new Float32Array(GRID * GRID).fill(height) }
}

/** Layered value noise shaped into hills, with the map edges sinking to a low rim. */
export function generateTerrain(rng: Rng, map: MapId = 'hills', compact = false): Terrain {
  const n = GRID
  const acc = new Float32Array(n * n)
  const octaves: [number, number][] = [[3, 1], [6, 0.5], [12, 0.22], [24, 0.1], [48, 0.04]]
  for (const [cells, amp] of octaves) {
    const L = cells + 1
    const lattice = new Float32Array(L * L)
    for (let i = 0; i < lattice.length; i++) lattice[i] = rng.next()
    for (let z = 0; z < n; z++) {
      const fz = (z / (n - 1)) * cells
      const z0 = Math.min(cells - 1, Math.floor(fz)), tz = smooth(fz - z0)
      for (let x = 0; x < n; x++) {
        const fx = (x / (n - 1)) * cells
        const x0 = Math.min(cells - 1, Math.floor(fx)), tx = smooth(fx - x0)
        const a = lattice[z0 * L + x0], b = lattice[z0 * L + x0 + 1]
        const c = lattice[(z0 + 1) * L + x0], d = lattice[(z0 + 1) * L + x0 + 1]
        acc[z * n + x] += amp * (a + (b - a) * tx + (c + (d - c) * tx - (a + (b - a) * tx)) * tz)
      }
    }
  }
  let lo = Infinity, hi = -Infinity
  for (const v of acc) { if (v < lo) lo = v; if (v > hi) hi = v }
  const h = new Float32Array(n * n)
  // the canyon runs through the middle in a direction of its own
  const turn = map === 'canyon' ? rng.range(0, Math.PI) : 0, bend = map === 'canyon' ? rng.range(0, 6) : 0
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const v = (acc[z * n + x] - lo) / (hi - lo || 1)
      const edge = Math.max(Math.abs(x / (n - 1) - 0.5), Math.abs(z / (n - 1) - 0.5)) * 2
      const keep = 1 - smooth(clamp((edge - 0.78) / 0.22, 0, 1))
      if (map === 'islands') h[z * n + x] = clamp(1.2 + Math.pow(Math.max(0, v - 0.42) / 0.58, 1.15) * 58 * keep, 1, 70)
      else if (map === 'plains') h[z * n + x] = clamp(7 + v * 15 * keep, 4, 70)
      else if (map === 'peaks') h[z * n + x] = clamp(5 + Math.pow(v, 2.3) * 88 * keep, 4, 88)
      else if (map === 'canyon') {
        const px = (x / (n - 1) - 0.5) * 256, pz = (z / (n - 1) - 0.5) * 256
        const along = px * Math.cos(turn) + pz * Math.sin(turn)
        const off = Math.abs(-px * Math.sin(turn) + pz * Math.cos(turn) + Math.sin(along * 0.035 + bend) * 16)
        const wall = smooth(clamp((off - 9) / 24, 0, 1))
        // the high ground ends on a rounded, wandering line, not on the square of the map: from far out it is a mesa, not a block
        const round = Math.cbrt((Math.abs(px) / 128) ** 3 + (Math.abs(pz) / 128) ** 3) + 0.05 * Math.sin(px * 0.045 + bend) + 0.04 * Math.sin(pz * 0.06 - bend * 1.7)
        const hold = Math.min(keep, 1 - smooth(clamp((round - 0.76) / 0.2, 0, 1)))
        h[z * n + x] = clamp(5 + v * 4 + (24 + Math.pow(v, 1.2) * 40) * wall * hold, 4, 70)
      } else h[z * n + x] = clamp(6 + Math.pow(v, 1.35) * 62 * keep, 4, 70)
      if (compact) {
        // a small map: one island in the middle, open sea around it
        const out = smooth(clamp((Math.hypot(x / (n - 1) - 0.5, z / (n - 1) - 0.5) * 2 - 0.5) / 0.2, 0, 1))
        h[z * n + x] = h[z * n + x] * (1 - out) + 1 * out
      }
    }
  }
  return { n, cell: CELL, h }
}

export function inBounds(x: number, z: number): boolean {
  return x >= -HALF && x <= HALF && z >= -HALF && z <= HALF
}

/** Bilinear height at a world position; positions off the map read the nearest edge. */
export function heightAt(t: Terrain, x: number, z: number): number {
  const max = t.n - 1
  const gx = clamp((x + HALF) / t.cell, 0, max), gz = clamp((z + HALF) / t.cell, 0, max)
  const x0 = Math.min(max - 1, Math.floor(gx)), z0 = Math.min(max - 1, Math.floor(gz))
  const tx = gx - x0, tz = gz - z0
  const i = z0 * t.n + x0
  const a = t.h[i], b = t.h[i + 1], c = t.h[i + t.n], d = t.h[i + t.n + 1]
  const top = a + (b - a) * tx, bot = c + (d - c) * tx
  return top + (bot - top) * tz
}

export function normalAt(t: Terrain, x: number, z: number): Vec3 {
  const e = t.cell
  const dx = heightAt(t, x + e, z) - heightAt(t, x - e, z)
  const dz = heightAt(t, x, z + e) - heightAt(t, x, z - e)
  const nx = -dx, ny = 2 * e, nz = -dz
  const len = Math.hypot(nx, ny, nz) || 1
  return { x: nx / len, y: ny / len, z: nz / len }
}

/** Runs `fn` over every grid sample within `r` of (x,z) and returns the touched patch. */
export function reshape(t: Terrain, x: number, z: number, r: number, fn: (old: number, q: number) => number): Patch {
  const max = t.n - 1
  const gx = (x + HALF) / t.cell, gz = (z + HALF) / t.cell, gr = r / t.cell
  const x0 = clamp(Math.floor(gx - gr), 0, max), x1 = clamp(Math.ceil(gx + gr), 0, max)
  const z0 = clamp(Math.floor(gz - gr), 0, max), z1 = clamp(Math.ceil(gz + gr), 0, max)
  const w = x1 - x0 + 1, d = z1 - z0 + 1
  const out: number[] = new Array(w * d)
  for (let iz = z0; iz <= z1; iz++) {
    for (let ix = x0; ix <= x1; ix++) {
      const i = iz * t.n + ix
      const q = Math.hypot(ix - gx, iz - gz) / gr
      if (q < 1) t.h[i] = clamp(fn(t.h[i], q), MIN_HEIGHT, MAX_HEIGHT)
      out[(iz - z0) * w + (ix - x0)] = t.h[i]
    }
  }
  return { x0, z0, w, d, h: out }
}

/** A smooth bowl: `depth` at the centre, nothing at radius `r`. */
export function crater(t: Terrain, x: number, z: number, r: number, depth: number): Patch {
  return reshape(t, x, z, r, (old, q) => old - depth * (1 - q * q))
}

export function mound(t: Terrain, x: number, z: number, r: number, height: number): Patch {
  return reshape(t, x, z, r, (old, q) => old + height * 0.5 * (1 + Math.cos(Math.PI * q)))
}

/** Levels a pad of radius `r` at the centre's height and blends it into the surroundings. */
export function flatten(t: Terrain, x: number, z: number, r: number): void {
  const level = heightAt(t, x, z)
  const outer = r * 1.8
  reshape(t, x, z, outer, (old, q) => {
    const k = smooth(clamp((q * outer - r) / (outer - r), 0, 1))
    return level + (old - level) * k
  })
}

export function applyPatch(t: Terrain, p: Patch): void {
  for (let dz = 0; dz < p.d; dz++) {
    for (let dx = 0; dx < p.w; dx++) t.h[(p.z0 + dz) * t.n + p.x0 + dx] = p.h[dz * p.w + dx]
  }
}
