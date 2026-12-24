import * as THREE from 'three'
import { HALF } from '../../shared/constants'
import type { Patch } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'
import { WATER_Y } from './stage'
import { surfaceTexture, worldFbm } from './textures'

export interface TerrainMesh {
  group: THREE.Group
  /** Call after the terrain's heights changed; with a patch only that area is refreshed. */
  sync(p?: Patch): void
  /** Swap in a whole new terrain (a new round). */
  rebuild(t: Terrain): void
  /** Dry points on the land beyond the playable square, for scenery to stand on. */
  shore(): { x: number; y: number; z: number }[]
}

const SURFACES = ['grass', 'rock', 'dirt', 'sand', 'snow', 'char'] as const
const sstep = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

let shared: { mat: THREE.MeshStandardMaterial } | null = null

/**
 * One material for all ground: six photographed surfaces blended per vertex, rock projected from
 * three sides so cliffs do not smear, a second large-scale sample to hide tiling, and relief
 * derived from the blended brightness so the surface catches the low sun.
 */
function groundMaterial(): THREE.MeshStandardMaterial {
  if (shared) return shared.mat
  const uniforms: Record<string, { value: THREE.Texture }> = {}
  const loader = new THREE.TextureLoader()
  for (const name of SURFACES) {
    uniforms[name] = { value: surfaceTexture(name) }
    // a photographed surface replaces the generated one when the project ships it
    loader.load(`/textures/${name}.jpg`, tex => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      uniforms[name].value = tex
    }, undefined, () => {})
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 })
  mat.onBeforeCompile = shader => {
    for (const name of SURFACES) shader.uniforms['t_' + name] = uniforms[name]
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 wA; attribute vec2 wB;
        varying vec4 vWA; varying vec2 vWB; varying vec3 vWorldP; varying vec3 vWorldN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWA = wA; vWB = wB;
        vWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWorldN = normalize(mat3(modelMatrix) * objectNormal);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D t_grass; uniform sampler2D t_rock; uniform sampler2D t_dirt; uniform sampler2D t_sand; uniform sampler2D t_snow; uniform sampler2D t_char;
        varying vec4 vWA; varying vec2 vWB; varying vec3 vWorldP; varying vec3 vWorldN;
        float terrainRelief = 0.5;
        vec3 twoScale(sampler2D t, vec2 uv) {
          vec3 near = texture2D(t, uv).rgb;
          vec3 far = texture2D(t, uv * 0.137 + 0.31).rgb;
          return near * (0.55 + 0.9 * dot(far, vec3(0.333)) / max(0.08, dot(near + far, vec3(0.1667))));
        }
        vec3 perturbByHeight(vec3 pos, vec3 n, vec2 dH) {
          vec3 sx = dFdx(pos), sy = dFdy(pos);
          vec3 r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          return normalize(abs(det) * n - sign(det) * (dH.x * r1 + dH.y * r2));
        }`)
      .replace('#include <map_fragment>', `
        vec2 uv = vWorldP.xz * 0.085;
        vec3 an = abs(normalize(vWorldN));
        an = pow(an, vec3(4.0)); an /= (an.x + an.y + an.z);
        vec3 rock = twoScale(t_rock, vWorldP.zy * 0.07) * an.x + twoScale(t_rock, uv * 0.82) * an.y + twoScale(t_rock, vWorldP.xy * 0.07) * an.z;
        vec3 ground = twoScale(t_grass, uv * 2.3) * vWA.x + rock * vWA.y + twoScale(t_dirt, uv * 1.1) * vWA.z
          + twoScale(t_sand, uv * 0.9) * vWA.w + twoScale(t_snow, uv * 0.7) * vWB.x + texture2D(t_char, uv * 1.2).rgb * vWB.y;
        terrainRelief = dot(ground, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb *= ground;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = perturbByHeight(-vViewPosition, normal, vec2(dFdx(terrainRelief), dFdy(terrainRelief)) * (0.5 + 0.5 * vWA.y));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(0.95 - 0.32 * vWB.x - 0.12 * vWA.y, 0.3, 1.0);`)
  }
  shared = { mat }
  return mat
}

/** The ground: smooth-shaded, textured by height and slope, scorched where dug, with a shore that runs out under the sea. */
export function createTerrainMesh(initial: Terrain): TerrainMesh {
  let t = initial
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
  const mesh = new THREE.Mesh(geo, groundMaterial())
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
  const shore = new THREE.Mesh(sGeo, groundMaterial())
  shore.receiveShadow = true

  const H = (x: number, z: number) => t.h[Math.min(n - 1, Math.max(0, z)) * n + Math.min(n - 1, Math.max(0, x))]

  const paint = (x0: number, z0: number, x1: number, z1: number) => {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const i = z * n + x, y = t.h[i]
        if (y < shown[i] - 0.05) scorch[i] = Math.min(1, scorch[i] + 0.4 + (shown[i] - y) * 0.09)
        else if (y > shown[i] + 0.05) scorch[i] = Math.min(scorch[i], 0.35) + 0.3
        shown[i] = y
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
        rock = sstep(0.1, 0.24, slope + (n2 - 0.5) * 0.07)
        snow = sstep(50, 60, y + (n1 - 0.5) * 16) * sstep(0.42, 0.2, slope)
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
      }
    }
    for (const a of ['position', 'normal', 'color', 'wA', 'wB']) geo.attributes[a].needsUpdate = true

    for (let k = 0; k < E; k++) {
      const e = edge[k], i = e.i, ey = pos[i * 3 + 1]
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
        const lump = ((worldFbm(px * 0.06, pz * 0.06, 31) - 0.5) * 3 + Math.max(0, worldFbm(px * 0.018, pz * 0.018, 77) - 0.42) * 26) * Math.sin(Math.PI * g)
        const y = r === 0 ? ey : f <= 1 ? ey + (WATER_Y - 0.2 - ey) * ease + lump : WATER_Y - 0.2 + SEA[r]
        sPos[j * 3] = px; sPos[j * 3 + 1] = y; sPos[j * 3 + 2] = pz
        const under = Math.min(1, Math.max(0, (WATER_Y + 0.4 - y) / 2.5))
        if (r === 0) {
          sWA.set(wA.subarray(i * 4, i * 4 + 4), j * 4)
          sWB.set(wB.subarray(i * 2, i * 2 + 2), j * 2)
          sCol.set(col.subarray(i * 3, i * 3 + 3), j * 3)
        } else {
          // rock where the hillside is steep, grass on the gentler upper part, sand along the water
          const steep = above / Math.max(8, length)
          const sand = sstep(WATER_Y + 3.2, WATER_Y + 0.8, y + (fine - 0.5) * 2)
          const rock = sstep(0.42, 0.7, steep + (fine - 0.5) * 0.25) * (1 - sand)
          const grass = (1 - sand) * (1 - rock)
          sWA.set([grass, rock, 0, sand], j * 4)
          sWB.set([0, 0], j * 2)
          const tone = 0.86 + coast * 0.3
          sCol.set([tone * (1 - under * 0.55), tone * (1 - under * 0.38), tone * 0.96 * (1 - under * 0.3)], j * 3)
        }
      }
    }
    for (const a of ['position', 'color', 'wA', 'wB']) sGeo.attributes[a].needsUpdate = true
    sGeo.computeVertexNormals()
  }

  const all = () => {
    shown.set(t.h)
    scorch.fill(0)
    paint(0, 0, n - 1, n - 1)
  }
  all()

  const group = new THREE.Group()
  group.add(mesh, shore)
  return {
    group,
    sync: p => {
      if (!p) return paint(0, 0, n - 1, n - 1)
      paint(Math.max(0, p.x0 - 2), Math.max(0, p.z0 - 2), Math.min(n - 1, p.x0 + p.w + 1), Math.min(n - 1, p.z0 + p.d + 1))
    },
    rebuild: next => { t = next; all() },
    shore: () => {
      const out: { x: number; y: number; z: number }[] = []
      for (let k = 0; k < E; k++) for (let r = 2; r < R; r++) {
        const j = (k * R + r) * 3
        if (RUN[r] < 0.95 && sPos[j + 1] > WATER_Y + 1.1) out.push({ x: sPos[j], y: sPos[j + 1], z: sPos[j + 2] })
      }
      return out
    },
  }
}
