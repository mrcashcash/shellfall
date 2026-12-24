import * as THREE from 'three'
import { CELL, GRID, HALF } from '../../../shared/constants'

/** Cells of margin around the playable square, wide enough for the drawn land beyond it. */
export const FIELD_PAD = 48
export const FIELD_N = GRID + FIELD_PAD * 2
/** World position of the field's first sample, on both axes. */
export const FIELD_ORIGIN = -HALF - FIELD_PAD * CELL
const SEA_FLOOR = -20

export interface FieldPoint { x: number; y: number; z: number; grass: number }

/**
 * What the ground is like at every grid point, as a texture the grass can read while it is drawn:
 * height, how grassy it is, how scorched, and the ground's own light and dark tone.
 */
export interface GroundField {
  data: Float32Array
  texture: THREE.DataTexture
  set(ix: number, iz: number, height: number, grass: number, scorch: number, tone: number): void
  /** Draws one triangle of land into the margin. The playable square is never touched. */
  triangle(a: FieldPoint, b: FieldPoint, c: FieldPoint): void
  clearMargin(): void
  /** A tank drove over this place: the grass there is left thin and short. */
  tread(x: number, z: number): void
  /** Height of the drawn ground, margin included. */
  height(x: number, z: number): number
  /** How grassy the drawn ground is, 0..1. */
  grass(x: number, z: number): number
  /** Dry points on the land beyond the square, kept up to date by the terrain mesh. */
  shore: () => { x: number; y: number; z: number }[]
  /** Fire on these grid points blackens the ground there; set by the terrain mesh. */
  singe: (cells: number[]) => void
}

const inside = (i: number) => i >= FIELD_PAD && i < FIELD_PAD + GRID

export function createGroundField(): GroundField {
  const N = FIELD_N, data = new Float32Array(N * N * 4)
  for (let i = 0; i < N * N; i++) data[i * 4] = SEA_FLOOR
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType)
  texture.minFilter = texture.magFilter = THREE.NearestFilter
  texture.needsUpdate = true

  const sample = (x: number, z: number, ch: number): number => {
    const gx = Math.min(N - 1.001, Math.max(0, (x - FIELD_ORIGIN) / CELL)), gz = Math.min(N - 1.001, Math.max(0, (z - FIELD_ORIGIN) / CELL))
    const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz
    const at = (dx: number, dz: number) => data[((iz + dz) * N + ix + dx) * 4 + ch]
    const a = at(0, 0), b = at(1, 0), c = at(0, 1), d = at(1, 1)
    // the ground mesh flips the diagonal of every other cell
    if ((ix + iz) % 2 === 0) return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz)
    return fz > fx ? a + (d - c) * fx + (c - a) * fz : a + (b - a) * fx + (d - b) * fz
  }

  return {
    data, texture,
    set(ix, iz, height, grass, scorch, tone) {
      const i = (iz * N + ix) * 4
      data[i] = height; data[i + 1] = grass; data[i + 2] = scorch; data[i + 3] = tone
    },
    triangle(a, b, c) {
      const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)
      if (Math.abs(area) < 1e-6) return
      const cell = (v: number) => (v - FIELD_ORIGIN) / CELL
      const x0 = Math.max(0, Math.ceil(cell(Math.min(a.x, b.x, c.x)))), x1 = Math.min(N - 1, Math.floor(cell(Math.max(a.x, b.x, c.x))))
      const z0 = Math.max(0, Math.ceil(cell(Math.min(a.z, b.z, c.z)))), z1 = Math.min(N - 1, Math.floor(cell(Math.max(a.z, b.z, c.z))))
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        if (inside(ix) && inside(iz)) continue
        const x = FIELD_ORIGIN + ix * CELL, z = FIELD_ORIGIN + iz * CELL
        const v = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area
        const w = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area
        if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) continue
        const u = 1 - v - w
        this.set(ix, iz, a.y * u + b.y * v + c.y * w, a.grass * u + b.grass * v + c.grass * w, 0, 1)
      }
    },
    clearMargin() {
      for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) if (!inside(ix) || !inside(iz)) this.set(ix, iz, SEA_FLOOR, 0, 0, 1)
    },
    tread(x, z) {
      const ix = Math.floor((x - FIELD_ORIGIN) / CELL), iz = Math.floor((z - FIELD_ORIGIN) / CELL)
      if (ix < 0 || iz < 0 || ix >= N - 1 || iz >= N - 1) return
      for (const i of [iz * N + ix, iz * N + ix + 1, (iz + 1) * N + ix, (iz + 1) * N + ix + 1]) data[i * 4 + 1] = Math.min(data[i * 4 + 1], 0.5)
      texture.needsUpdate = true
    },
    height: (x, z) => sample(x, z, 0),
    grass: (x, z) => sample(x, z, 1),
    shore: () => [],
    singe: () => {},
  }
}

/** The one field of the running game: written by the terrain mesh, read by grass and scenery. */
export const groundField = createGroundField()
