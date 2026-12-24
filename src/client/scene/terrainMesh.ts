import * as THREE from 'three'
import { HALF } from '../../shared/constants'
import type { Patch } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'
import { WATER_Y } from './stage'
import { FIELD_PAD, groundField, type FieldPoint } from './ground/field'
import { groundMaterial } from './ground/surfaces'
import { worldFbm } from './textures'

export interface TerrainMesh {
  group: THREE.Group
  /** Call after the terrain's heights changed; with a patch only that area is refreshed. */
  sync(p?: Patch): void
  /** Swap in a whole new terrain (a new round). `frost` is how much of it lies under snow, 0 to 1. */
  rebuild(t: Terrain, frost?: number): void
  /** Dry points on the land beyond the playable square, for scenery to stand on. */
  shore(): { x: number; y: number; z: number }[]
}

const sstep = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

/** The ground: smooth-shaded, textured by height and slope, scorched where dug, with a shore that runs out under the sea. */
export function createTerrainMesh(initial: Terrain): TerrainMesh {
  let t = initial, frost = 0
  const n = t.n
  const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3)
  const wA = new Float32Array(n * n * 4), wB = new Float32Array(n * n * 2)
  const shown = new Float32Array(n * n), scorch = new Float32Array(n * n)
  const index: number[] = []
  for (let z = 0; z < n - 1; z++) {
    for (let x = 0; x < n - 1; x++) {
      const a = z * n + x, b = a + 1, c = a + n, d = c + 1
      if ((x + z) % 2 === 0) index.push(a, c, b, b, c, d)
      else index.push(a, c, d, a, d, b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('wA', new THREE.BufferAttribute(wA, 4))
  geo.setAttribute('wB', new THREE.BufferAttribute(wB, 2))
  geo.setIndex(index)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40, 0), 320)
  const material = groundMaterial()
  const mesh = new THREE.Mesh(geo, material)
  mesh.receiveShadow = true
  mesh.castShadow = true

  // the shore: rings stepping outward from the map edge and down under the water
  const edge: { i: number; dx: number; dz: number }[] = []
  for (let i = 0; i < n; i++) edge.push({ i, dx: 0, dz: -1 })
  for (let i = 1; i < n; i++) edge.push({ i: i * n + n - 1, dx: 1, dz: 0 })
  for (let i = n - 2; i >= 0; i--) edge.push({ i: (n - 1) * n + i, dx: 0, dz: 1 })
  for (let i = n - 2; i >= 1; i--) edge.push({ i: i * n, dx: -1, dz: 0 })
  for (const e of edge) {
    const x = e.i % n, z = (e.i - x) / n
    // corners fan out diagonally so the shore stays closed
    const cx = x === 0 ? -1 : x === n - 1 ? 1 : 0, cz = z === 0 ? -1 : z === n - 1 ? 1 : 0
    const len = Math.hypot(cx, cz) || 1
    e.dx = cx / len * (cx && cz ? Math.SQRT2 : 1)
    e.dz = cz / len * (cx && cz ? Math.SQRT2 : 1)
  }
  // how far along the slope each ring sits (0 the map edge, 1 the waterline), then three rings running out under the sea
  const RUN = [0, 0.1, 0.22, 0.36, 0.52, 0.68, 0.84, 1, 1.25, 1.9, 4.2], SEA = [0, 0, 0, 0, 0, 0, 0, -0.5, -2.4, -7, -16]
  const RINGS = RUN
  const E = edge.length, R = RINGS.length
  const sPos = new Float32Array(E * R * 3), sCol = new Float32Array(E * R * 3), sWA = new Float32Array(E * R * 4), sWB = new Float32Array(E * R * 2)
  const sIndex: number[] = []
  for (let k = 0; k < E; k++) {
    const k2 = (k + 1) % E
    for (let r = 0; r < R - 1; r++) sIndex.push(k * R + r, k2 * R + r, k * R + r + 1, k2 * R + r, k2 * R + r + 1, k * R + r + 1) // wound to face the sky
  }
  const sGeo = new THREE.BufferGeometry()
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3))
  sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3))
  sGeo.setAttribute('wA', new THREE.BufferAttribute(sWA, 4))
  sGeo.setAttribute('wB', new THREE.BufferAttribute(sWB, 2))
  sGeo.setIndex(sIndex)
  sGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 600)
  const shore = new THREE.Mesh(sGeo, material)
  shore.receiveShadow = true

  const H = (x: number, z: number) => t.h[Math.min(n - 1, Math.max(0, z)) * n + Math.min(n - 1, Math.max(0, x))]

  /** Notes what was dug or heaped since the last look, and singes a ring around every fresh hole. */
  const wear = (x0: number, z0: number, x1: number, z1: number) => {
    const dug: number[] = []
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const i = z * n + x, y = t.h[i]
      if (y < shown[i] - 0.05) { scorch[i] = Math.min(1, scorch[i] + 0.4 + (shown[i] - y) * 0.09); dug.push(i) }
      else if (y > shown[i] + 0.05) scorch[i] = Math.min(scorch[i], 0.35) + 0.3
      shown[i] = y
    }
    for (const i of dug) {
      const cx = i % n, cz = (i - cx) / n
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx, z = cz + dz
        if (x < 0 || z < 0 || x >= n || z >= n || dx * dx + dz * dz > 5) continue
        const heat = dx * dx + dz * dz > 2 ? 0.14 : 0.26
        scorch[z * n + x] = Math.max(scorch[z * n + x], heat)
      }
    }
  }

  const paint = (x0: number, z0: number, x1: number, z1: number, coast = x0 === 0 || z0 === 0 || x1 === n - 1 || z1 === n - 1) => {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const i = z * n + x, y = t.h[i]
        const wx = -HALF + x * t.cell, wz = -HALF + z * t.cell
        pos[i * 3] = wx; pos[i * 3 + 1] = y; pos[i * 3 + 2] = wz
        const dx = H(x + 1, z) - H(x - 1, z), dz = H(x, z + 1) - H(x, z - 1)
        const nl = Math.hypot(dx, 2 * t.cell, dz)
        nor[i * 3] = -dx / nl; nor[i * 3 + 1] = (2 * t.cell) / nl; nor[i * 3 + 2] = -dz / nl
        const slope = 1 - (2 * t.cell) / nl
        const n1 = worldFbm(wx * 0.022, wz * 0.022, 3), n2 = worldFbm(wx * 0.09, wz * 0.09, 17)

        let grass = 1, rock = 0, dirt = 0, sand = 0, snow = 0, char = 0
        dirt = sstep(0.56, 0.7, n1) * 0.85
        sand = sstep(WATER_Y + 3.4, WATER_Y + 1.0, y + (n2 - 0.5) * 2)
        // turf climbs some faces and slides off others, in tongues wider than a tank; more so where the hills break off at the rim
        const rim = sstep(0.62, 0.8, Math.max(Math.abs(wx), Math.abs(wz)) / HALF)
        const hold = worldFbm(wx * 0.045 + 31, wz * 0.045 - 12, 41) - 0.5
        rock = sstep(0.13, 0.26, slope + (n2 - 0.5) * 0.09 - hold * (0.12 + rim * 1.9) - rim * 0.07)
        // but nothing grows on a near-vertical face, where the grass picture would only be stretched into strings
        rock = Math.max(rock, sstep(0.45, 0.68, slope + (n2 - 0.5) * 0.3))
        snow = sstep(50, 60, y + (n1 - 0.5) * 16) * sstep(0.42, 0.2, slope)
        // a fall of snow lies in patches: thicker with height, thin on slopes, none on the wet sand
        if (frost > 0) snow = Math.max(snow, frost * 0.85 * sstep(0.44, 0.66, n1 * 0.5 + n2 * 0.3 + (y - WATER_Y - 3) / 70) * sstep(0.4, 0.16, slope) * sstep(WATER_Y + 1.5, WATER_Y + 4.5, y))
        const s = scorch[i]
        char = sstep(0.5, 1, s) * 0.92
        const dug = sstep(0.05, 0.5, s)
        dirt = Math.max(dirt, dug)
        rock *= 1 - dug * 0.6
        snow *= 1 - dug
        sand *= 1 - rock
        grass = Math.max(0, 1 - dirt) * (1 - sand) * (1 - rock)
        dirt *= (1 - sand) * (1 - rock)
        const keep = (1 - snow) * (1 - char)
        grass *= keep; rock *= keep; dirt *= keep; sand *= keep
        snow *= 1 - char
        const sum = grass + rock + dirt + sand + snow + char || 1
        wA[i * 4] = grass / sum; wA[i * 4 + 1] = rock / sum; wA[i * 4 + 2] = dirt / sum; wA[i * 4 + 3] = sand / sum
        wB[i * 2] = snow / sum; wB[i * 2 + 1] = char / sum

        // large-scale tint, darker in hollows, and a wet tone under the waterline
        const hollow = (H(x + 2, z) + H(x - 2, z) + H(x, z + 2) + H(x, z - 2)) / 4 - y
        const ao = 1 - Math.min(0.42, Math.max(0, hollow) * 0.09)
        const wet = Math.min(1, Math.max(0, (WATER_Y + 0.4 - y) / 2.5))
        const tone = (0.86 + n1 * 0.3) * ao
        col[i * 3] = tone * (1.02 + (n2 - 0.5) * 0.14) * (1 - wet * 0.55)
        col[i * 3 + 1] = tone * (1 - wet * 0.38)
        col[i * 3 + 2] = tone * (0.96 - (n2 - 0.5) * 0.1) * (1 - wet * 0.3)
        groundField.set(FIELD_PAD + x, FIELD_PAD + z, y, wA[i * 4], s, tone)
      }
    }
    for (const a of ['position', 'normal', 'color', 'wA', 'wB']) geo.attributes[a].needsUpdate = true
    groundField.texture.needsUpdate = true
    // the land beyond the square hangs from its edge, so it only moves when the edge does
    if (!coast) return

    for (let k = 0; k < E; k++) {
      const e = edge[k], i = e.i, ey = pos[i * 3 + 1]
      // where the hills inside stand high over their own edge, the land outside banks up against them in spurs
      const cx = i % n, cz = (i - cx) / n
      let high = ey
      for (let q = 5; q <= 17; q += 3) high = Math.max(high, H(cx - Math.sign(e.dx) * q, cz - Math.sign(e.dz) * q))
      const spur = Math.min(17, (high - ey) * 0.42) * sstep(0.38, 0.62, worldFbm(pos[i * 3] * 0.034 + 3, pos[i * 3 + 2] * 0.034 - 9, 57))
      for (let r = 0; r < R; r++) {
        const j = k * R + r
        // The land carries on past the playable square as a hillside falling to the sea: the higher the edge, the longer the slope,
        // and its length wanders along the coast, so the island ends in headlands and coves and never in a ruler-straight wall.
        const ex = pos[i * 3], ez = pos[i * 3 + 2]
        const coast = worldFbm(ex * 0.011 + 40, ez * 0.011 - 13, 9), fine = worldFbm(ex * 0.045 - 7, ez * 0.045 + 21, 5)
        const above = Math.max(0, ey - WATER_Y)
        // the coast aims for a rough circle around the square, so the sides bulge out and the corners stay close: an island, not a box
        const along = e.dx !== 0 && e.dz !== 0 ? HALF : Math.abs(e.dx !== 0 ? ez : ex)
        const round = Math.sqrt(Math.max(0, (HALF * 1.42) ** 2 - along * along)) - HALF
        const length = Math.max(10 + above * 1.4, round * (0.45 + 1.25 * coast)) + fine * 14
        const f = RUN[r], reach = f * length + (f > 1 ? (f - 1) * 40 : 0)
        const px = ex + e.dx * reach, pz = ez + e.dz * reach
        // down the slope on an easy curve, with humps and ledges that fade out at both ends so the seams stay closed
        const g = Math.min(1, f), ease = g * g * (3 - 2 * g)
        const lump = ((worldFbm(px * 0.06, pz * 0.06, 31) - 0.5) * 3 + Math.max(0, worldFbm(px * 0.018, pz * 0.018, 77) - 0.42) * 26) * Math.sin(Math.PI * g) + Math.min(spur, length * 0.19) * sstep(0, 0.24, g) * sstep(0.85, 0.24, g)
        const y = r === 0 ? ey : f <= 1 ? ey + (WATER_Y - 0.2 - ey) * ease + lump : WATER_Y - 0.2 + SEA[r]
        sPos[j * 3] = px; sPos[j * 3 + 1] = y; sPos[j * 3 + 2] = pz
        const under = Math.min(1, Math.max(0, (WATER_Y + 0.4 - y) / 2.5))
        if (r === 0) {
          sWA.set(wA.subarray(i * 4, i * 4 + 4), j * 4)
          sWB.set(wB.subarray(i * 2, i * 2 + 2), j * 2)
          sCol.set(col.subarray(i * 3, i * 3 + 3), j * 3)
        } else {
          // rock where the hillside is steep, grass on the gentler upper part, sand along the water
          const b = j - 1, local = Math.abs(sPos[b * 3 + 1] - y) / Math.max(1, Math.hypot(sPos[b * 3] - px, sPos[b * 3 + 2] - pz))
          const steep = Math.max(above / Math.max(8, length), local * 0.85)
          const sand = sstep(WATER_Y + 3.2, WATER_Y + 0.8, y + (fine - 0.5) * 2)
          const rock = sstep(0.42, 0.7, steep + (fine - 0.5) * 0.25) * (1 - sand)
          const grass = (1 - sand) * (1 - rock)
          const white = frost * 0.75 * grass * sstep(0.44, 0.66, coast * 0.5 + fine * 0.3 + (y - WATER_Y - 3) / 70)
          sWA.set([grass - white, rock, 0, sand], j * 4)
          sWB.set([white, 0], j * 2)
          const tone = 0.86 + coast * 0.3
          sCol.set([tone * (1 - under * 0.55), tone * (1 - under * 0.38), tone * 0.96 * (1 - under * 0.3)], j * 3)
        }
      }
    }
    for (const a of ['position', 'color', 'wA', 'wB']) sGeo.attributes[a].needsUpdate = true
    sGeo.computeVertexNormals()

    groundField.clearMargin()
    const point = (j: number): FieldPoint => ({ x: sPos[j * 3], y: sPos[j * 3 + 1], z: sPos[j * 3 + 2], grass: sWA[j * 4] })
    for (let i = 0; i < sIndex.length; i += 3) groundField.triangle(point(sIndex[i]), point(sIndex[i + 1]), point(sIndex[i + 2]))
  }

  const all = () => {
    shown.set(t.h)
    scorch.fill(0)
    paint(0, 0, n - 1, n - 1)
  }
  all()

  const shorePoints = () => {
    const out: { x: number; y: number; z: number }[] = []
    for (let k = 0; k < E; k++) for (let r = 1; r < R; r++) {
      const j = (k * R + r) * 3
      if (RUN[r] <= 1 && sPos[j + 1] > WATER_Y - 0.6) out.push({ x: sPos[j], y: sPos[j + 1], z: sPos[j + 2] })
    }
    return out
  }
  groundField.shore = shorePoints
  groundField.singe = cells => {
    let x0 = n, z0 = n, x1 = -1, z1 = -1
    for (const c of cells) {
      const x = c % n, z = (c - x) / n
      if (scorch[c] >= 0.42) continue
      scorch[c] = 0.42
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z)
    }
    if (x1 >= 0) paint(x0, z0, x1, z1, false)
  }

  const group = new THREE.Group()
  group.add(mesh, shore)
  return {
    group,
    sync: p => {
      const x0 = p ? Math.max(0, p.x0 - 3) : 0, z0 = p ? Math.max(0, p.z0 - 3) : 0
      const x1 = p ? Math.min(n - 1, p.x0 + p.w + 2) : n - 1, z1 = p ? Math.min(n - 1, p.z0 + p.d + 2) : n - 1
      wear(x0, z0, x1, z1)
      paint(x0, z0, x1, z1)
    },
    rebuild: (next, cold = 0) => { t = next; frost = cold; all() },
    shore: shorePoints,
  }
}
