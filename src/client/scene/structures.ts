import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { makeRng } from '../../shared/rng'
import type { Struct } from '../../shared/types'
import { hash2, normalTexture, tileNoise } from './textures'
import { structStage } from './wear'

/** Height of the land under a world position. */
type Ground = (x: number, z: number) => number

export interface Structures {
  /** Builds what is new, drops what is gone and shows how damaged each one is. */
  sync(list: Struct[]): void
  /** `left` is the share of its strength that remains, 0..1 */
  damage(id: number, left: number): void
  /** It falls into rubble that stays; returns where it stood, or null if there is no such building. */
  collapse(id: number): THREE.Vector3 | null
  /** a new battlefield: sweeps up the rubble */
  clear(): void
  update(dt: number, time: number, wind: { x: number; z: number }, night: boolean): void
}

/** one repeat of the block texture covers this many world units, in eight courses */
const TILE = 6, COURSE = TILE / 8

let look: { map: THREE.DataTexture; normal: THREE.DataTexture; rough: THREE.DataTexture; crack: THREE.DataTexture; flag: THREE.CanvasTexture; wood: THREE.MeshStandardMaterial; iron: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; flagMat: THREE.MeshStandardMaterial; rock: THREE.BufferGeometry[] } | null = null

function tex(data: Uint8Array, size: number, color: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 8
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.needsUpdate = true
  return t
}

/** Everything the buildings share, painted once: cut stone in courses, a net of cracks, planks and a flag. */
function shared() {
  if (look) return look
  const S = 512, rows = 8, course = S / rows
  const grain = tileNoise(S, 611, [[32, 1], [64, 0.8], [128, 0.6]]), broad = tileNoise(S, 612, [[4, 1], [8, 0.6], [16, 0.4]])
  const data = new Uint8Array(S * S * 4), rough = new Uint8Array(S * S * 4), relief = new Float32Array(S * S)
  // where the joints fall in each course; every course is cut differently and starts somewhere else
  const joints: number[][] = []
  for (let r = 0; r < rows; r++) {
    const n = 4 + (r % 2), cuts: number[] = []
    for (let i = 0; i < n; i++) cuts.push((((i + (r % 2) * 0.5 + (hash2(i, r, 5) - 0.5) * 0.36) / n) * S + S) % S)
    joints.push(cuts.sort((a, b) => a - b))
  }
  for (let y = 0; y < S; y++) {
    const r = Math.floor(y / course), fy = y - r * course, cuts = joints[r]
    for (let x = 0; x < S; x++) {
      const i = y * S + x, wob = (broad[i] - 0.5) * 7
      let k = cuts.length - 1
      for (let j = 0; j < cuts.length; j++) if (x >= cuts[j]) k = j
      if (x < cuts[0]) k = cuts.length - 1
      let dx = S
      for (const c of cuts) { const d = Math.abs(x - c); dx = Math.min(dx, d, S - d) }
      const edge = Math.min(dx, fy, course - fy) + wob * 0.35
      const face = Math.min(1, Math.max(0, (edge - 2.2) / 5))
      const tone = hash2(k, r, 17), warm = hash2(k, r, 23)
      const stone = 0.3 + tone * 0.17 + (grain[i] - 0.5) * 0.2 + (broad[i] - 0.5) * 0.14
      const mortar = 0.2 + (grain[i] - 0.5) * 0.08
      const v = Math.max(0.03, mortar + (stone - mortar) * face)
      const tint = 0.93 + warm * 0.14
      const byte = (c: number) => Math.round(Math.pow(Math.min(1, Math.max(0, c)), 1 / 2.2) * 255)
      data[i * 4] = byte(v * 1.1 * tint); data[i * 4 + 1] = byte(v * 0.98); data[i * 4 + 2] = byte(v * (0.84 - warm * 0.12)); data[i * 4 + 3] = 255
      const ro = Math.round((0.82 + (1 - face) * 0.16 - tone * 0.1) * 255)
      rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = ro; rough[i * 4 + 3] = 255
      relief[i] = face * (0.8 + tone * 0.5) + grain[i] * 0.4
    }
  }
  // cracks: the borders of a jittered cell pattern, each border with a number that says how early it opens
  const C = 256, cells = 5, warp = tileNoise(C, 77, [[8, 1], [16, 0.6], [32, 0.4]]), crack = new Uint8Array(C * C * 4)
  for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
    const i = y * C + x, px = (x / C) * cells + (warp[i] - 0.5) * 0.9, py = (y / C) * cells + (warp[((y + 91) % C) * C + ((x + 37) % C)] - 0.5) * 0.9
    let a = 9, b = 9, ia = 0, ib = 0
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const cx = Math.floor(px) + ox, cy = Math.floor(py) + oy, wx = (cx + cells) % cells, wy = (cy + cells) % cells
      const d = Math.hypot(cx + hash2(wx, wy, 1) - px, cy + hash2(wx, wy, 2) - py), id = wy * cells + wx
      if (d < a) { b = a; ib = ia; a = d; ia = id } else if (d < b) { b = d; ib = id }
    }
    crack[i * 4] = Math.round(Math.max(0, 1 - (b - a) / 0.11) * 255)
    crack[i * 4 + 1] = Math.round(hash2(Math.min(ia, ib), Math.max(ia, ib), 3) * 255)
    crack[i * 4 + 2] = Math.round(warp[i] * 255)
    crack[i * 4 + 3] = 255
  }

  const plank = document.createElement('canvas')
  plank.width = plank.height = 128
  const g = plank.getContext('2d')!
  for (let i = 0; i < 5; i++) { g.fillStyle = `hsl(28 34% ${15 + ((i * 7) % 5) * 1.6}%)`; g.fillRect(i * 25.6, 0, 24, 128) }
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(10,6,2,${0.1 + (i % 5) * 0.05})`; g.fillRect((i * 41) % 128, (i * 29) % 128, 1, 14 + (i % 20)) }
  const plankTex = new THREE.CanvasTexture(plank)
  plankTex.colorSpace = THREE.SRGBColorSpace

  // the garrison's colours: a burst over a bar, cream on dark red; no player wears these two together
  const cloth = document.createElement('canvas')
  cloth.width = 192; cloth.height = 112
  const f = cloth.getContext('2d')!
  f.fillStyle = '#6d1420'; f.fillRect(0, 0, 192, 112)
  f.fillStyle = '#e4d6b2'; f.fillRect(0, 0, 192, 9); f.fillRect(0, 103, 192, 9)
  f.translate(92, 50)
  f.beginPath()
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 13 : 31; f.lineTo(Math.cos(a) * r, Math.sin(a) * r) }
  f.closePath(); f.fill()
  f.fillStyle = '#6d1420'; f.beginPath(); f.arc(0, 0, 8, 0, 7); f.fill()
  f.fillStyle = '#e4d6b2'; f.fillRect(-38, 37, 76, 7)
  f.setTransform(1, 0, 0, 1, 0, 0)
  const flag = new THREE.CanvasTexture(cloth)
  flag.colorSpace = THREE.SRGBColorSpace
  flag.anisotropy = 4

  const rock = [0, 1, 2].map(k => {
    const b = new THREE.BoxGeometry(1, 0.72, 0.8, 2, 2, 2), p = b.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), key = (n: number) => hash2(Math.round(x * 8) + k * 31, Math.round(y * 8) * 13 + Math.round(z * 8), n) - 0.5
      p.setXYZ(i, x * (1 + key(1) * 0.3), y * (1 + key(2) * 0.3), z * (1 + key(3) * 0.3))
    }
    const flat = b.toNonIndexed()
    flat.computeVertexNormals()
    return project(flat)
  })
  look = {
    map: tex(data, S, true), normal: normalTexture(relief, S, 2.4), rough: tex(rough, S, false), crack: tex(crack, C, false), flag, rock,
    wood: new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.9 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x25272a, roughness: 0.6, metalness: 0.7 }),
    // the dark inside; torches are lit in there after sunset
    dark: new THREE.MeshStandardMaterial({ color: 0x0b0a09, roughness: 1, emissive: 0xff8a34, emissiveIntensity: 0 }),
    flagMat: new THREE.MeshStandardMaterial({ map: flag, roughness: 0.95, side: THREE.DoubleSide }),
  }
  return look
}

/** Texture coordinates from position, so courses line up across every part and round every corner. */
function project(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
    if (ay > ax && ay > az) uv.set([p.getX(i) / TILE, p.getZ(i) / TILE], i * 2)
    else if (ax > az) uv.set([p.getZ(i) / TILE, p.getY(i) / TILE], i * 2)
    else uv.set([p.getX(i) / TILE, p.getY(i) / TILE], i * 2)
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

/** Stone that gathers moss at the foot, stains under the parapet, and cracks and blackens as it is hit. */
function stoneMaterial(height: number, seed: number): THREE.MeshStandardMaterial {
  const s = shared()
  const mat = new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughnessMap: s.rough, roughness: 1, metalness: 0 })
  const own = { uHurt: { value: 0 }, uTall: { value: height }, uSeed: { value: (seed * 0.37) % 1 }, uFoot: { value: 1 }, tCrack: { value: s.crack } }
  mat.userData.own = own
  mat.customProgramCacheKey = () => 'shellfall-stone'
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, own)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStone; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = position; vUp = normal.y;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vStone; varying float vUp;
        uniform float uHurt; uniform float uTall; uniform float uSeed; uniform float uFoot; uniform sampler2D tCrack;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 lichen = texture2D( tCrack, vMapUv * 0.37 + uSeed ).rgb;
        float patchy = lichen.b, fine = texture2D( tCrack, vMapUv * 1.7 - uSeed ).b;
        // no two stretches of wall are the same grey
        diffuseColor.rgb *= 0.72 + patchy * 0.62;
        float foot = uFoot * ( 1.0 - smoothstep( 0.6, 4.4, vStone.y + ( patchy - 0.5 ) * 6.0 ) );
        float moss = clamp( foot * 1.1 + max( vUp, 0.0 ) * ( patchy - 0.35 ) * 1.6, 0.0, 1.0 ) * smoothstep( 0.3, 0.6, fine + foot * 0.25 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.09, 0.14, 0.035 ) * ( 0.6 + fine ), moss * 0.62 );
        diffuseColor.rgb *= mix( 1.0 - 0.34 * uFoot, 1.0, smoothstep( 0.0, 2.6, vStone.y ) );
        // rain has washed soot down from the parapet
        float run = texture2D( tCrack, vec2( vMapUv.x * 2.3 + uSeed, vMapUv.y * 0.16 ) ).b;
        diffuseColor.rgb *= 1.0 - 0.42 * smoothstep( 0.45, 0.7, run ) * smoothstep( uTall * 0.45, uTall, vStone.y ) * ( 1.0 - step( 0.5, abs( vUp ) ) );
        // cracks open one after another; the wall blackens around them
        vec4 net = texture2D( tCrack, vMapUv * 0.8 + uSeed );
        float open = smoothstep( net.g - 0.02, net.g + 0.12, uHurt * 1.1 ) * step( 0.01, uHurt );
        float gash = smoothstep( 0.55 - uHurt * 0.35, 0.9 - uHurt * 0.25, net.r ) * open;
        float soot = smoothstep( 1.05 - uHurt * 0.8, 1.35 - uHurt * 0.8, patchy + 0.25 + 0.25 * vStone.y / uTall ) * uHurt;
        diffuseColor.rgb *= 1.0 - 0.66 * soot;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.012, 0.011, 0.01 ), gash * 0.95 );`)
  }
  return mat
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)

/** A flat piece of wall in x and y, `depth` thick towards +z, with holes in it. */
function panel(outline: [number, number][], holes: [number, number][][], depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape(outline.map(p => new THREE.Vector2(...p)))
  for (const h of holes) s.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(...p))))
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false })
}
/** a cross-shaped arrow slit around (x, y) */
const slit = (x: number, y: number, w: number, h: number, arm: number): [number, number][] => [
  [x - w, y - h], [x + w, y - h], [x + w, y - w], [x + arm, y - w], [x + arm, y + w], [x + w, y + w], [x + w, y + h], [x - w, y + h], [x - w, y + w], [x - arm, y + w], [x - arm, y - w], [x - w, y - w],
]
const rect = (x: number, y: number, w: number, h: number): [number, number][] => [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]]

interface Parts { stone: THREE.BufferGeometry[]; dark: THREE.BufferGeometry[]; wood: THREE.BufferGeometry[]; iron: THREE.BufferGeometry[]; pole: THREE.Vector3 | null }

/**
 * The top edge of a wall from x0 to x1 with a piece bitten out of it, stepping down in whole courses the way
 * blocks fall away. `depth` gives how much is missing at a point.
 */
function brokenTop(x0: number, x1: number, top: number, depth: (x: number) => number): [number, number][] {
  const step = 0.75 * Math.sign(x1 - x0), out: [number, number][] = []
  for (let x = x0; (x1 - x) * step > 1e-6; x += step) {
    const next = Math.abs(x1 - x) < Math.abs(step) ? x1 : x + step, y = top - Math.round(depth((x + next) / 2) / COURSE) * COURSE
    out.push([x, y], [next, y])
  }
  return out
}

function towerParts(b: Struct, stage: number, ground: Ground): Parts {
  const p: Parts = { stone: [], dark: [], wood: [], iron: [], pole: null }
  const rng = makeRng(b.id * 7919 + Math.round(b.x * 13 + b.z * 7) >>> 0), W = b.w / 2, H = b.h
  // one corner takes the damage
  const cx = rng.next() < 0.5 ? -1 : 1, cz = rng.next() < 0.5 ? -1 : 1
  const biteH = [0, 0, 2.6, 6][stage], biteW = [0, 0, 2.6, 4.6][stage]
  const missing = (x: number, z: number) => { const s = Math.abs(cx * W - x) + Math.abs(cz * W - z); return biteW && s < biteW ? biteH * (1 - s / biteW) ** 0.8 : 0 }
  const bottom = -4
  for (let side = 0; side < 4; side++) {
    // each wall is drawn facing +z and turned into place
    const a = (side * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a)
    const world = (x: number, z: number): [number, number] => [x * c + z * s, -x * s + z * c]
    const top = brokenTop(W, -W, H, x => missing(...world(x, W)))
    const holes = [H * 0.36, H * 0.68].filter(y => missing(...world(0, W)) < H - y - 2)
    const outline: [number, number][] = [[-W, bottom], [W, bottom], ...top]
    const outer = panel(outline, holes.map(y => rect(0, y, 0.62, 1.55)), 0.35).translate(0, 0, W - 0.35)
    const inner = panel(outline.map(([x, y]) => [x * 0.93, y]), holes.map(y => slit(0, y, 0.22, 1.25, 0.46)), 0.3).translate(0, 0, W - 0.65)
    p.stone.push(outer.rotateY(a), inner.rotateY(a))
    for (const y of holes) p.stone.push(box(1.7, 0.28, 0.3, 0, y - 1.95, W + 0.05).rotateY(a))
    // corbels carry the overhanging parapet, which is built in short lengths so that some can be missing
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.38, gone = missing(...world(x, W)) > 0.2
      if (gone) continue
      p.stone.push(box(0.5, 0.45, 0.42, x, H - 0.95, W + 0.2).rotateY(a), box(0.5, 0.5, 0.75, x, H - 0.5, W + 0.35).rotateY(a))
      p.stone.push(box(1.44, 1.2, 0.62, x, H, W + 0.32).rotateY(a))
      // teeth on every second length; the chipped ones have lost a few
      if (i % 2 === 0 && !(rng.next() < stage * 0.24)) p.stone.push(box(1.06, 1.15, 0.7, x, H + 1.2, W + 0.32).rotateY(a), box(1.2, 0.2, 0.86, x, H + 2.35, W + 0.32).rotateY(a))
    }
  }
  // corner stones, long and short by turns
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i * COURSE * 2 + 2.4 < H - 1; i++) {
    const y = 2.4 + i * COURSE * 2
    if (missing(sx * W, sz * W) > H - y - COURSE * 2) continue
    const long = i % 2 === 0
    p.stone.push(box(long ? 1.3 : 0.8, COURSE * 1.96, long ? 0.8 : 1.3, sx * (W - (long ? 0.55 : 0.3)), y, sz * (W - (long ? 0.3 : 0.55))))
  }
  // footing with a sloped shoulder
  p.stone.push(box(b.w + 1.1, 1.9 - bottom, b.d + 1.1, 0, bottom, 0))
  p.stone.push(new THREE.CylinderGeometry((b.w + 0.1) * Math.SQRT1_2, (b.w + 1.1) * Math.SQRT1_2, 0.7, 4, 1).rotateY(Math.PI / 4).translate(0, 2.25, 0).toNonIndexed())
  // the roof, short of its broken corner, and the dark inside
  const r = W - 0.1, k = biteW * 1.1
  const roof: [number, number][] = k ? [[-r, -r], [r, -r], [r, r - k], [r - k * 0.4, r - k * 0.7], [r - k, r], [-r, r]] : rect(0, 0, r, r)
  p.stone.push(panel(roof.map(([x, z]): [number, number] => [x * cx, z * cz]), [], 0.4).rotateX(-Math.PI / 2).scale(1, 1, -1).translate(0, H + 0.02, 0))
  flip(p.stone[p.stone.length - 1])
  p.dark.push(box(b.w - 1.3, H - Math.max(0.2, biteH + 0.4), b.d - 1.3, 0, 0, 0))

  // the door looks towards the middle of the map, in a stone arch
  const facing = Math.abs(b.x) > Math.abs(b.z) ? (b.x > 0 ? -Math.PI / 2 : Math.PI / 2) : b.z > 0 ? Math.PI : 0
  const out = W + 0.55, dx = Math.sin(facing) * (out + 0.5), dz = Math.cos(facing) * (out + 0.5)
  const sill = Math.min(3.4, Math.max(-0.2, ground(b.x + dx, b.z + dz) - b.y + 0.1))
  const arch = (w: number, h: number): [number, number][] => { const o: [number, number][] = [[-w, 0], [w, 0]]; for (let i = 0; i <= 8; i++) { const t = (i / 8) * Math.PI; o.push([Math.cos(t) * w, h + Math.sin(t) * w]) } return o }
  const place = (g: THREE.BufferGeometry, z: number) => g.translate(0, sill, z).rotateY(facing)
  const frame: [number, number][] = [[-1.5, -3], [1.5, -3], [1.5, 2.6], [1.0, 3.35], [-1.0, 3.35], [-1.5, 2.6]]
  p.stone.push(place(panel(frame, [arch(0.92, 1.75)], 0.6), out - 0.1))
  p.stone.push(place(box(2.5, 0.3, 0.9, 0, -0.32, 0.4), out + 0.1), place(box(3.1, 2.3, 1.2, 0, -2.6, 0.5), out + 0.2))
  p.wood.push(place(panel(arch(0.94, 1.75), [], 0.1), out + 0.02))
  for (const y of [0.55, 1.65]) p.iron.push(place(box(1.6, 0.13, 0.06, 0, y, 0), out + 0.14))
  p.iron.push(place(new THREE.TorusGeometry(0.13, 0.035, 6, 12).translate(0.5, 1.1, 0), out + 0.17))
  // the flag stands on the corner furthest from the damage
  p.pole = new THREE.Vector3(-cx * (W - 1.1), H + 0.4, -cz * (W - 1.1))
  return p
}

function wallParts(b: Struct, stage: number): Parts {
  const p: Parts = { stone: [], dark: [], wood: [], iron: [], pole: null }
  const rng = makeRng(b.id * 7919 + Math.round(b.x * 13 + b.z * 7) >>> 0)
  const L = Math.max(b.w, b.d) / 2, T = Math.min(b.w, b.d) / 2, H = b.h, bottom = -4
  const at = rng.range(-L * 0.45, L * 0.45), biteH = [0, 0, 2.4, 4.6][stage], biteW = [0, 0, 2.6, 4.4][stage]
  const missing = (x: number) => (biteW && Math.abs(x - at) < biteW ? biteH * (1 - Math.abs(x - at) / biteW) ** 0.7 : 0)
  const top = brokenTop(L, -L, H, missing), outline: [number, number][] = [[-L, bottom], [L, bottom], ...top]
  const slits = [-0.62, 0, 0.62].map(k => k * L).filter(x => missing(x) < 1.6 && missing(x - 0.6) < 1.6 && missing(x + 0.6) < 1.6)
  p.stone.push(panel(outline, [], T * 2 - 1).translate(0, 0, -(T - 0.5)))
  for (const s of [-1, 1]) {
    const skin = panel(outline, slits.map(x => slit(x, H * 0.56, 0.22, 1.15, 0.5)), 0.52)
    p.stone.push(s > 0 ? skin.translate(0, 0, T - 0.52) : skin.rotateY(Math.PI).translate(0, 0, -(T - 0.52)))
    if (s < 0) { /* turned about, so its bite must be mirrored back */ mirrorX(p.stone[p.stone.length - 1]) }
    for (const x of slits) {
      p.dark.push(box(1.3, 2.7, 0.08, x, H * 0.56 - 1.35, s * (T - 0.47)))
      p.stone.push(box(1.5, 0.24, 0.3, x, H * 0.56 - 1.5, s * (T + 0.04)))
    }
    // a parapet with teeth on both sides of the walk
    for (let i = -5; i <= 5; i++) {
      const x = (i * L * 2) / 11
      if (missing(x) > 0.2) continue
      p.stone.push(box((L * 2) / 11 + 0.02, 0.62, 0.62, x, H, s * (T - 0.18)))
      if (i % 2 === 0 && !(rng.next() < stage * 0.22)) p.stone.push(box(1.06, 0.95, 0.66, x, H + 0.62, s * (T - 0.18)), box(1.18, 0.17, 0.8, x, H + 1.57, s * (T - 0.18)))
    }
    // buttresses
    for (const x of [-L + 0.7, -L * 0.31, L * 0.31, L - 0.7]) {
      const h = H * 0.78 - missing(x)
      p.stone.push(box(1.15, h - bottom, 0.5, x, bottom, s * (T + 0.2)))
      p.stone.push(new THREE.BoxGeometry(1.15, 0.75, 0.5).translate(0, 0, 0).rotateX(s * 0.7).translate(x, h - 0.06, s * (T + 0.02)))
    }
    p.stone.push(box(L * 2 + 0.5, 1.6 - bottom, 0.4, 0, bottom, s * (T + 0.16)))
  }
  p.pole = new THREE.Vector3((at > 0 ? -1 : 1) * (L - 0.9), H, 0)
  if (b.w < b.d) {
    for (const list of [p.stone, p.dark]) for (const g of list) g.rotateY(Math.PI / 2)
    p.pole.set(0, H, -p.pole.x)
  }
  return p
}

/** turns every triangle the other way round, for pieces that were mirrored */
function flip(g: THREE.BufferGeometry): void {
  const a = g.attributes.position.array as Float32Array
  for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t }
  g.computeVertexNormals()
}
function mirrorX(g: THREE.BufferGeometry): void { g.scale(-1, 1, 1); flip(g) }

const FLAG = { w: 3.6, h: 2.1, nx: 12, ny: 4 }

/** One building, standing at its place in the world. `left` is how much of its strength remains, 0..1. */
export function buildStruct(b: Struct, ground: Ground, left = 1): THREE.Group {
  const s = shared(), g = new THREE.Group(), stage = structStage(left)
  const mat = stoneMaterial(b.h, b.id * 13 + Math.round(b.x))
  const parts = b.kind === 'tower' ? towerParts(b, stage, ground) : wallParts(b, stage)
  // fallen blocks lie at the foot of a damaged one
  const rng = makeRng(b.id * 31 + 5)
  for (let i = 0; i < stage * 7; i++) {
    const side = rng.next() * Math.PI * 2, reach = Math.min(Math.abs((b.w / 2 + 0.9) / Math.cos(side)), Math.abs((b.d / 2 + 0.9) / Math.sin(side))) + rng.range(0, 1.6)
    const x = Math.cos(side) * reach, z = Math.sin(side) * reach, k = rng.range(0.6, 1.35)
    parts.stone.push(s.rock[i % 3].clone().scale(k, k, k).rotateY(rng.range(0, 6)).rotateX(rng.range(-0.5, 0.5)).translate(x, ground(b.x + x, b.z + z) - b.y + k * 0.18, z))
  }
  const put = (list: THREE.BufferGeometry[], m: THREE.Material) => {
    if (!list.length) return
    const ready = list.map(k => { const q = project(k); for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(n)) q.deleteAttribute(n); return q })
    const merged = mergeGeometries(ready)
    for (const k of ready) k.dispose()
    if (!merged) return
    const mesh = new THREE.Mesh(merged, m)
    mesh.castShadow = m !== s.dark
    mesh.receiveShadow = true
    g.add(mesh)
  }
  put(parts.stone, mat); put(parts.dark, s.dark); put(parts.iron, s.iron)
  for (const d of parts.wood) { const m = new THREE.Mesh(d, s.wood), uv = d.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5 + 0.5, uv.getY(i) * 0.4); m.receiveShadow = true; g.add(m) }
  if (parts.pole) {
    const tall = 5.4, pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, tall, 7).translate(0, tall / 2, 0), s.iron)
    pole.position.copy(parts.pole)
    pole.castShadow = true
    // on a building about to fall the pole hangs over
    if (stage === 3) pole.rotation.set(0.22, 0, 0.3)
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8).translate(0, tall, 0), s.iron)
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(FLAG.w, FLAG.h, FLAG.nx, FLAG.ny).translate(FLAG.w / 2, tall - FLAG.h / 2 - 0.15, 0), s.flagMat)
    cloth.castShadow = true
    cloth.userData.rest = (cloth.geometry.attributes.position.array as Float32Array).slice()
    pole.add(knob, cloth)
    g.add(pole)
    g.userData.cloth = cloth
  }
  g.userData.mat = mat
  g.userData.stage = stage
  ;(mat.userData.own as { uHurt: { value: number } }).uHurt.value = Math.min(1, Math.max(0, 1 - left))
  g.position.set(b.x, b.y, b.z)
  return g
}

function drop(obj: THREE.Object3D): void {
  obj.traverse(o => (o as THREE.Mesh).geometry?.dispose())
  ;(obj.userData.mat as THREE.Material | undefined)?.dispose()
}

interface Fall { mesh: THREE.InstancedMesh; pos: THREE.Vector3[]; vel: THREE.Vector3[]; rot: THREE.Euler[]; spin: THREE.Vector3[]; size: number[]; age: number; still: boolean }

/** Keeps the buildings of a match: their damage, their flags, and what is left when they come down. */
export function createStructures(scene: THREE.Scene, ground: Ground, low: boolean): Structures {
  const standing = new Map<number, { obj: THREE.Group; b: Struct }>()
  let falls: Fall[] = []
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3()
  const rubbleMat = () => { const m = stoneMaterial(15, 3); (m.userData.own as { uFoot: { value: number } }).uFoot.value = 0.12; return m }
  let rubble: THREE.MeshStandardMaterial | null = null

  /** blocks thrown out of a box of the given size, which tumble down and stay where they stop */
  function shed(at: THREE.Vector3, w: number, h: number, d: number, count: number, force: number, big: number): void {
    rubble ??= rubbleMat()
    ;(rubble.userData.own as { uHurt: { value: number } }).uHurt.value = 0.45
    const n = Math.max(3, Math.round(count * (low ? 0.4 : 1))), rock = shared().rock[falls.length % 3]
    const mesh = new THREE.InstancedMesh(rock, rubble, n)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    const f: Fall = { mesh, pos: [], vel: [], rot: [], spin: [], size: [], age: 0, still: false }
    const r = (a: number, b: number) => a + Math.random() * (b - a)
    for (let i = 0; i < n; i++) {
      const x = r(-0.5, 0.5), z = r(-0.5, 0.5)
      f.pos.push(new THREE.Vector3(at.x + x * w, at.y + r(0, 1) * h, at.z + z * d))
      f.vel.push(new THREE.Vector3(x * force * 1.6 + r(-1, 1), r(-0.2, 1) * force * 0.7, z * force * 1.6 + r(-1, 1)))
      f.rot.push(new THREE.Euler(r(0, 6), r(0, 6), r(0, 6)))
      f.spin.push(new THREE.Vector3(r(-5, 5), r(-3, 3), r(-5, 5)))
      f.size.push(r(0.6, 1) * big * (Math.random() < 0.2 ? 1.5 : 1))
    }
    falls.push(f)
    scene.add(mesh)
    move(f, 0)
  }
  function move(f: Fall, dt: number): void {
    f.age += dt
    let busy = false
    for (let i = 0; i < f.pos.length; i++) {
      const p = f.pos[i], u = f.vel[i], s = f.size[i]
      if (u.lengthSq() > 0) {
        busy = true
        u.y -= 26 * dt
        p.addScaledVector(u, dt)
        const e = f.rot[i], w = f.spin[i]
        e.set(e.x + w.x * dt, e.y + w.y * dt, e.z + w.z * dt)
        const floor = ground(p.x, p.z) + s * 0.24
        if (p.y < floor) {
          p.y = floor
          u.set(u.x * 0.5, Math.abs(u.y) * 0.24, u.z * 0.5)
          w.multiplyScalar(0.45)
          if (u.length() < 1.4 || f.age > 6) { u.set(0, 0, 0); e.x = Math.round(e.x / Math.PI) * Math.PI + (i % 5 - 2) * 0.13; e.z = (i % 7 - 3) * 0.12 }
        }
      }
      f.mesh.setMatrixAt(i, m.compose(p, q.setFromEuler(f.rot[i]), v.set(s, s, s)))
    }
    f.mesh.instanceMatrix.needsUpdate = true
    f.still = !busy
  }
  const remove = (id: number) => { const k = standing.get(id); if (k) { scene.remove(k.obj); drop(k.obj); standing.delete(id) } }

  const api: Structures = {
    sync(list) {
      const keep = new Set(list.map(b => b.id))
      for (const id of [...standing.keys()]) if (!keep.has(id)) remove(id)
      for (const b of list) {
        const have = standing.get(b.id)
        // a new round reuses the numbers for buildings somewhere else
        if (have && (have.b.x !== b.x || have.b.z !== b.z || have.b.kind !== b.kind)) remove(b.id)
        if (!standing.has(b.id)) {
          const obj = buildStruct(b, ground, b.hp / b.max)
          standing.set(b.id, { obj, b: { ...b } })
          scene.add(obj)
        } else api.damage(b.id, b.hp / b.max)
      }
    },
    damage(id, left) {
      const k = standing.get(id)
      if (!k) return
      const stage = structStage(left)
      if (stage !== k.obj.userData.stage) {
        const worse = stage > k.obj.userData.stage, b = k.b
        scene.remove(k.obj); drop(k.obj)
        k.obj = buildStruct(b, ground, left)
        scene.add(k.obj)
        if (worse) shed(v.set(b.x, b.y + b.h * 0.7, b.z).clone(), b.w + 1, b.h * 0.3, b.d + 1, 6 + stage * 4, 5, 0.8)
      }
      ;((k.obj.userData.mat as THREE.Material).userData.own as { uHurt: { value: number } }).uHurt.value = Math.min(1, Math.max(0, 1 - left))
    },
    collapse(id) {
      const k = standing.get(id)
      if (!k) return null
      const b = k.b, at = new THREE.Vector3(b.x, b.y, b.z)
      remove(id)
      shed(at.clone(), b.w, b.h, b.d, b.kind === 'tower' ? 90 : 70, 5, 1.5)
      return at
    },
    clear() {
      for (const f of falls) { scene.remove(f.mesh); f.mesh.dispose() }
      falls = []
    },
    update(dt, time, wind, night) {
      const s = shared()
      s.dark.emissiveIntensity = night ? 0.9 + Math.sin(time * 9) * 0.07 + Math.sin(time * 23) * 0.05 : 0
      for (const f of falls) if (!f.still) move(f, dt)
      const force = Math.min(1, Math.hypot(wind.x, wind.z) / 9), way = -Math.atan2(wind.z, wind.x)
      for (const { obj, b } of standing.values()) {
        const cloth = obj.userData.cloth as THREE.Mesh | undefined
        if (!cloth) continue
        // the cloth streams away from the wind, hangs lower in a light one, and ripples faster in a strong one
        let turn = way + Math.sin(time * 0.7 + b.id) * 0.14 - cloth.rotation.y
        turn = Math.atan2(Math.sin(turn), Math.cos(turn))
        cloth.rotation.y += turn * (1 - Math.exp(-dt * 2))
        const rest = cloth.userData.rest as Float32Array, a = cloth.geometry.attributes.position, sag = (1 - force) ** 2
        const speed = 3 + force * 7
        for (let i = 0; i < a.count; i++) {
          const x = rest[i * 3], y = rest[i * 3 + 1], u = x / FLAG.w
          const w = Math.sin(u * 7.5 - time * speed + y * 0.6 + b.id) * (0.12 + force * 0.24) * u + Math.sin(u * 13 - time * speed * 1.7) * 0.06 * u
          a.setXYZ(i, x * (1 - sag * 0.62 * u) - Math.abs(w) * 0.2, y - sag * x * 0.62 - u * u * 0.25 + w * 0.12, w)
        }
        a.needsUpdate = true
        cloth.geometry.computeVertexNormals()
      }
    },
  }
  return api
}
