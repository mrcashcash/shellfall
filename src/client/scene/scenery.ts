import * as THREE from 'three'
import { HALF } from '../../shared/constants'
import { cellOf } from '../../shared/sim'
import { heightAt, normalAt, type Patch } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'
import { broadleafGeometry, bushGeometry, deadTreeGeometry, foliageMaterials, pineGeometry } from './foliage'
import { createGrass, DETAIL_LAYER, type Presser } from './grass'
import { groundField } from './ground/field'
import { choosePlant, KINDS, shedders, type Kind } from './ground/plant'
import { flowerGeometry, reedGeometry, sprigMaterial } from './ground/plants'
import { boulderGeometry, outcropGeometry, screeGeometry } from './ground/stones'
import { surfaceUniforms, stoneMaterial } from './ground/surfaces'
import { WATER_Y } from './stage'
import { hash2, worldFbm } from './textures'

export interface Scenery {
  /** Grow forests and scatter stones and small plants over a new piece of ground. */
  populate(t: Terrain, shore?: { x: number; y: number; z: number }[]): void
  /** Clear a circle, e.g. where a tank starts. */
  clearAround(x: number, z: number, r: number): void
  /** The ground changed here: trees whose footing moved are destroyed, rocks settle. */
  onPatch(p: Patch, t: Terrain, splinter: (x: number, y: number, z: number, leafy: boolean) => void): void
  /** Moves the wind through everything that grows. `wind` is the match's wind; grass is drawn around the camera and parts around `pressers`. */
  update(time: number, wind: { x: number; z: number }, camera: THREE.Camera, pressers: Iterable<Presser>, see?: { x: number; y: number; z: number } | null): void
  /** A blast went off here: the crowns of the trees near enough to be shaken by it. */
  shed(x: number, z: number, r: number): { x: number; y: number; z: number }[]
  /** Fire has reached these cells: trees standing in them char. Returns where the newly lit ones are. */
  burn(cells: number[], t: Terrain): { x: number; y: number; z: number }[]
}

/** How many of each kind the map holds, on the normal setting and on phones. */
const CAP: Record<Kind, [number, number]> = {
  pine: [620, 260], broadleaf: [380, 140], dead: [150, 50], boulder: [300, 110], outcrop: [260, 90], scree: [420, 90], bush: [520, 120], flower: [900, 0], reed: [420, 0],
}
const TREES = new Set<Kind>(['pine', 'broadleaf', 'dead'])
const STONES = new Set<Kind>(['boulder', 'outcrop', 'scree'])
/** too small to be worth a shadow or a reflection */
const SMALL = new Set<Kind>(['scree', 'flower', 'reed'])
const PETALS = [0xe9e4d2, 0xd9b13a, 0x8d6fc0, 0xc2503f, 0xdfe3ee]

interface Item { kind: Kind; slot: number; x: number; y: number; z: number; s: number; rot: number; alive: boolean; burnt?: boolean }

/** Everything that stands on the ground. Purely visual: it gives the land scale and something to blow up. */
export function createScenery(scene: THREE.Scene, low: boolean): Scenery {
  const foliage = foliageMaterials(), stoneMat = stoneMaterial(), sprigs = sprigMaterial(foliage.sway)
  surfaceUniforms()
  const shape: Record<Kind, () => THREE.BufferGeometry> = {
    pine: () => pineGeometry(low), broadleaf: () => broadleafGeometry(low), dead: () => deadTreeGeometry(low), bush: () => bushGeometry(low),
    boulder: () => boulderGeometry(low), outcrop: () => outcropGeometry(low), scree: () => screeGeometry(low), flower: flowerGeometry, reed: reedGeometry,
  }
  const cap = (k: Kind) => CAP[k][low ? 1 : 0]
  const meshes = {} as Record<Kind, THREE.InstancedMesh>
  for (const kind of KINDS) {
    const leafy = TREES.has(kind) || kind === 'bush'
    const m = new THREE.InstancedMesh(shape[kind](), leafy ? foliage.mat : STONES.has(kind) ? stoneMat : sprigs, Math.max(1, cap(kind)))
    if (leafy) m.customDepthMaterial = foliage.depth
    m.castShadow = !SMALL.has(kind)
    m.receiveShadow = true
    m.frustumCulled = false
    if (SMALL.has(kind) || kind === 'bush') m.layers.set(DETAIL_LAYER) // not drawn again in the sea's mirror
    m.count = 0
    scene.add(m)
    meshes[kind] = m
  }
  const grass = low ? null : createGrass(scene)
  let items: Item[] = []
  const used = {} as Record<Kind, number>

  // what a blast leaves of a tree: a splintered, blackened stump
  const STUMPS = low ? 150 : 400
  const stumpGeo = new THREE.CylinderGeometry(0.16, 0.34, 1.5, 7, 2).translate(0, 0.75, 0)
  { const sp = stumpGeo.attributes.position; for (let i = 0; i < sp.count; i++) if (sp.getY(i) > 1.4) sp.setY(i, 1.05 + hash2(i, 3, 5) * 0.75) ; stumpGeo.computeVertexNormals() }
  const stumps = new THREE.InstancedMesh(stumpGeo, new THREE.MeshStandardMaterial({ color: 0x17120e, roughness: 0.95 }), STUMPS)
  stumps.castShadow = true
  stumps.frustumCulled = false
  stumps.count = 0
  scene.add(stumps)
  let stumpNext = 0
  const dummy = new THREE.Object3D(), color = new THREE.Color(), up = new THREE.Vector3(), tilt = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0)
  const stump = (x: number, y: number, z: number, s: number, rot: number) => {
    dummy.position.set(x, y - 0.2, z)
    dummy.rotation.set((hash2(stumpNext, 1, 9) - 0.5) * 0.3, rot, (hash2(stumpNext, 2, 9) - 0.5) * 0.3)
    dummy.scale.set(s, s * (0.7 + hash2(stumpNext, 4, 9) * 0.7), s)
    dummy.updateMatrix()
    stumps.setMatrixAt(stumpNext % STUMPS, dummy.matrix)
    stumpNext++
    stumps.count = Math.min(STUMPS, stumpNext)
    stumps.instanceMatrix.needsUpdate = true
  }

  /** Level or leaning ground under a spot, land beyond the square included. */
  const slopeAt = (x: number, z: number) => up.set(groundField.height(x - 2, z) - groundField.height(x + 2, z), 4, groundField.height(x, z - 2) - groundField.height(x, z + 2)).normalize()

  const place = (it: Item) => {
    const m = meshes[it.kind], f = (n: number) => (it.rot * n) % 1 // no two alike: each has its own height, girth and lean
    if (!it.alive) dummy.scale.setScalar(0)
    else if (STONES.has(it.kind)) {
      slopeAt(it.x, it.z)
      // stones lie into the slope and sit half in the ground, deeper the steeper it is
      const sink = it.kind === 'scree' ? 0.03 : (it.kind === 'outcrop' ? 0.42 : 0.3) + (1 - up.y) * 0.5
      dummy.position.set(it.x, it.y, it.z).addScaledVector(up, -sink * it.s)
      dummy.quaternion.setFromAxisAngle(Y, it.rot).premultiply(tilt.setFromUnitVectors(Y, up.lerp(Y, it.kind === 'outcrop' ? 0.45 : 0.1).normalize()))
      dummy.scale.set(it.s, it.s * (0.8 + f(3.1) * 0.45), it.s * (0.8 + f(7.7) * 0.4))
    } else {
      const lean = it.kind === 'dead' ? 0.34 : TREES.has(it.kind) ? 0.17 : 0.1
      dummy.position.set(it.x, it.y - (TREES.has(it.kind) ? 0.15 : 0.06), it.z)
      dummy.rotation.set((f(5.3) - 0.5) * lean, it.rot, (f(8.9) - 0.5) * lean)
      const girth = it.s * (0.84 + f(7.7) * 0.36)
      dummy.scale.set(girth, it.s * (0.8 + f(3.1) * 0.5), girth)
    }
    dummy.updateMatrix()
    m.setMatrixAt(it.slot, dummy.matrix)
    m.instanceMatrix.needsUpdate = true
  }
  const paint = (it: Item, r: number) => {
    const m = meshes[it.kind], shade = 0.75 + r * 0.5, warm = (it.rot * 11.3) % 1
    if (it.burnt) color.setRGB(0.05, 0.043, 0.037)
    else if (it.kind === 'flower') color.set(PETALS[Math.floor(worldFbm(it.x * 0.035, it.z * 0.035, 71) * 2.2 * PETALS.length) % PETALS.length]).multiplyScalar(0.8 + r * 0.25)
    else if (STONES.has(it.kind) || it.kind === 'dead' || it.kind === 'reed') color.setScalar(0.8 + r * 0.35)
    else { const l = 0.95 + shade * 0.4; color.setRGB(l * (0.88 + warm * 0.38), l * (0.94 + warm * 0.06), l * 0.84) }
    m.setColorAt(it.slot, color)
    m.instanceColor!.needsUpdate = true
  }
  const add = (kind: Kind, x: number, y: number, z: number, s: number, rot: number, r: number, burnt = false): boolean => {
    if (used[kind] >= cap(kind)) return false
    const it: Item = { kind, slot: used[kind]++, x, y, z, s, rot, alive: true, burnt }
    items.push(it)
    place(it)
    paint(it, r)
    meshes[kind].count = used[kind]
    return true
  }
  const sizeOf = (kind: Kind, r: number, band: number): number => {
    switch (kind) {
      case 'boulder': return 0.55 + r * r * (2.1 + band * 1.2)
      case 'outcrop': return 1.5 + band * 1.3 + r * r * (2.4 + band * 3.2)
      case 'scree': return 0.8 + r * 0.8
      case 'pine': return 0.75 + r * 0.9
      case 'broadleaf': return 0.72 + r * 0.72
      case 'dead': return 0.7 + r * 0.7
      case 'bush': return 0.75 + r * r * 1.5
      case 'flower': return 0.65 + r * 0.45
      default: return 0.8 + r * 0.55
    }
  }

  const seeAt = new THREE.Vector3()
  let seenAt = 0
  return {
    update(time, wind, camera, pressers, see = null) {
      // the trees part in front of `see`, the player's own tank
      const dt = Math.min(0.1, Math.max(0, time - seenAt))
      seenAt = time
      foliage.see(see ? seeAt.set(see.x, see.y + 1.4, see.z).project(camera) : null, (camera as THREE.PerspectiveCamera).aspect || 1, dt)
      foliage.tick(time, 0.25 + Math.min(1, Math.hypot(wind.x, wind.z) / 8) * 1.1)
      grass?.update(time, wind, camera, pressers)
    },
    shed: (x, z, r) => shedders(items, x, z, r, low ? 4 : 10).map(it => ({ x: it.x, y: it.y + 6.5 * it.s, z: it.z })),
    burn(cells, t) {
      const hot = new Set(cells), lit: { x: number; y: number; z: number }[] = []
      groundField.singe(cells)
      for (const it of [...items]) {
        if (!it.alive || STONES.has(it.kind) || it.burnt || Math.abs(it.x) > HALF || Math.abs(it.z) > HALF || !hot.has(cellOf(t, it.x, it.z))) continue
        const tree = TREES.has(it.kind)
        // a tree that burns loses its needles and leaves, and a black skeleton is what stands there after
        if (tree && it.kind !== 'dead' && add('dead', it.x, it.y, it.z, it.s * 1.1, it.rot, 0.5, true)) { it.alive = false; place(it) }
        else if (it.kind === 'flower' || it.kind === 'reed') { it.alive = false; place(it); continue }
        else { it.burnt = true; paint(it, 0.5) }
        if (tree) lit.push({ x: it.x, y: it.y + 3.5 * it.s, z: it.z })
      }
      return lit
    },
    populate(t, shore = groundField.shore()) {
      items = []
      stumpNext = 0
      stumps.count = 0
      for (const k of KINDS) { used[k] = 0; meshes[k].count = 0 }
      const seed = Math.round(t.h[1234] * 1000 + t.h[7777] * 77)
      const consider = (k: number, x: number, z: number, y: number, ny: number, band: number, salt: number) => {
        const forest = worldFbm(x * 0.028 + 9, z * 0.028 - 4, seed), meadow = worldFbm(x * 0.034 - 17, z * 0.034 + 6, seed + 5)
        const kind = choosePlant({ y, up: ny, forest, meadow, roll: hash2(k, 3, seed + salt), band })
        if (!kind || (kind === 'flower' && groundField.grass(x, z) < 0.55)) return // flowers keep to the turf
        const r = hash2(k, 4, seed + salt)
        add(kind, x, y, z, sizeOf(kind, r, band), hash2(k, 5, seed + salt) * Math.PI * 2, hash2(k, 6, seed + salt))
        // loose stone gathers below whatever it broke from
        if (kind === 'outcrop' && !low) for (let j = 0; j < 2; j++) {
          slopeAt(x, z)
          const run = 2.5 + hash2(k, 20 + j, seed) * 4, sx = x + up.x * run * 1.6 + (hash2(k, 22 + j, seed) - 0.5) * 3, sz = z + up.z * run * 1.6 + (hash2(k, 24 + j, seed) - 0.5) * 3
          const sy = groundField.height(sx, sz)
          if (sy > WATER_Y + 0.3) add('scree', sx, sy, sz, 0.9 + hash2(k, 26 + j, seed) * 0.8, hash2(k, 28 + j, seed) * 6, 0.5)
        }
      }
      // The rim first: the hills break off there on a square outline, and rocks, bushes and trees across it are what hides that.
      const RIM = low ? 500 : 1700
      for (let k = 0; k < RIM; k++) {
        const along = (hash2(k, 31, seed) - 0.5) * 2 * (HALF - 3), depth = HALF * (0.76 + hash2(k, 32, seed) * 0.225), side = k % 4
        const x = side === 0 ? along : side === 1 ? along : side === 2 ? depth : -depth, z = side === 0 ? depth : side === 1 ? -depth : along
        consider(k, x, z, heightAt(t, x, z), normalAt(t, x, z).y, 1, 900)
      }
      // then the land beyond the square, which nothing in play can reach
      shore.forEach((p, k) => {
        if (hash2(k, 11, 3) > 0.42) return
        const x = p.x + (hash2(k, 14, 3) - 0.5) * 6, z = p.z + (hash2(k, 15, 3) - 0.5) * 6
        if (Math.abs(x) < HALF && Math.abs(z) < HALF) return
        consider(k, x, z, groundField.height(x, z), slopeAt(x, z).y, 0, 700)
      })
      for (let k = 0; k < 9000; k++) {
        const x = (hash2(k, 1, seed) - 0.5) * (HALF * 2 - 8), z = (hash2(k, 2, seed) - 0.5) * (HALF * 2 - 8)
        consider(k, x, z, heightAt(t, x, z), normalAt(t, x, z).y, 0, 0)
      }
    },
    clearAround(x, z, r) {
      for (const it of items) {
        if (!it.alive || Math.hypot(it.x - x, it.z - z) > r + (STONES.has(it.kind) ? it.s : 0)) continue
        // flowers may stay by a tank; anything it would stand inside of may not
        if (SMALL.has(it.kind) && Math.hypot(it.x - x, it.z - z) > Math.min(r, 4)) { if (r < 100) continue }
        it.alive = false
        place(it)
      }
    },
    onPatch(p, t, splinter) {
      const x0 = -HALF + (p.x0 - 1) * t.cell, x1 = -HALF + (p.x0 + p.w) * t.cell
      const z0 = -HALF + (p.z0 - 1) * t.cell, z1 = -HALF + (p.z0 + p.d) * t.cell
      for (const it of items) {
        if (!it.alive || it.x < x0 || it.x > x1 || it.z < z0 || it.z > z1) continue
        const y = heightAt(t, it.x, it.z)
        if (Math.abs(y - it.y) < 0.35) continue
        if (it.kind === 'boulder' || it.kind === 'outcrop') {
          // big stones ride the ground down (or get buried) rather than vanish
          it.y = y
          place(it)
        } else {
          it.alive = false
          place(it)
          if (!TREES.has(it.kind)) continue
          splinter(it.x, it.y + 2.5 * it.s, it.z, it.kind !== 'dead')
          // if the ground under it is still there, the stump is too
          if (y > it.y - 3 && y > WATER_Y) stump(it.x, y, it.z, it.s, it.rot)
        }
      }
    },
  }
}
