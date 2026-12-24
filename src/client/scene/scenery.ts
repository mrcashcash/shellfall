import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HALF } from '../../shared/constants'
import { cellOf } from '../../shared/sim'
import { heightAt, normalAt, type Patch } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'
import { WATER_Y } from './stage'
import { broadleafGeometry, foliageMaterials, pineGeometry } from './foliage'
import { hash2, worldFbm } from './textures'

export interface Scenery {
  /** Grow forests and scatter boulders for a new piece of ground. */
  populate(t: Terrain, shore?: { x: number; y: number; z: number }[]): void
  /** Clear a circle, e.g. where a tank starts. */
  clearAround(x: number, z: number, r: number): void
  /** The ground changed here: trees whose footing moved are destroyed, rocks settle. */
  onPatch(p: Patch, t: Terrain, splinter: (x: number, y: number, z: number, leafy: boolean) => void): void
  /** Moves the wind through the trees. `wind` is 0 (still) to 1 (gale). */
  update(time: number, wind: number): void
  /** Fire has reached these cells: trees standing in them char. Returns where the newly lit ones are. */
  burn(cells: number[], t: Terrain): { x: number; y: number; z: number }[]
}

function tint(geo: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => [number, number, number]): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo
  const p = g.attributes.position, c = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) c.set(fn(p.getX(i), p.getY(i), p.getZ(i)), i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  g.deleteAttribute('uv')
  return g
}

/** Pushes vertices around by a position-keyed amount so shapes look grown rather than turned on a lathe. */
function roughen(geo: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const k = (v: number) => (hash2(Math.round(x * 31 + v), Math.round(y * 37 + z * 41), seed) - 0.5) * 2 * amount
    p.setXYZ(i, x + k(1), y + k(2) * 0.6, z + k(3))
  }
  geo.computeVertexNormals()
  return geo
}

/** Splits every triangle in four, keeping the shape. */
function subdivide(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const src = geo.index ? geo.toNonIndexed() : geo, p = src.attributes.position, out: number[] = []
  const v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i)
  for (let i = 0; i < p.count; i += 3) {
    const a = v(i), b = v(i + 1), c = v(i + 2)
    const ab = a.clone().lerp(b, 0.5), bc = b.clone().lerp(c, 0.5), ca = c.clone().lerp(a, 0.5)
    for (const q of [a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca]) out.push(q.x, q.y, q.z)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  return g
}

/** Colours a stone and gives it texture coordinates wrapped round its sides. */
function shade(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => [number, number, number]): THREE.BufferGeometry {
  const p = g.attributes.position, c = new Float32Array(p.count * 3), uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    c.set(fn(x, y, z), i * 3)
    uv.set([Math.atan2(z, x) * 0.32, y * 0.55 + Math.hypot(x, z) * 0.25], i * 2)
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

function boulder(): THREE.BufferGeometry {
  // big lumps first, then small chips, so the stone has a shape and a surface
  const g = roughen(roughen(new THREE.IcosahedronGeometry(1, 1), 0.22, 77), 0.0, 1)
  const fine = roughen(subdivide(g), 0.07, 78)
  fine.scale(1.25, 0.8, 1)
  fine.computeVertexNormals()
  return shade(fine, (_x, y) => { const l = 0.6 + (y + 0.8) * 0.3; return [l, l * 0.97, l * 0.93] })
}

interface Item { kind: 0 | 1 | 2; slot: number; x: number; y: number; z: number; s: number; rot: number; alive: boolean; burnt?: boolean }

/** Forests and boulders. Purely visual: they give the land scale and something to blow up. */
export function createScenery(scene: THREE.Scene, low: boolean): Scenery {
  const CAP = low ? [260, 140, 120] : [650, 380, 320]
  const foliage = foliageMaterials()
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, color: 0x6a6660 })
  // the same stone as the cliffs, once it has arrived
  new THREE.TextureLoader().load('/textures/rock.jpg', tex => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.colorSpace = THREE.SRGBColorSpace
    rockMat.map = tex
    rockMat.color.setRGB(2.5, 2.4, 2.3) // the picture is dark stone; lift it to match the cliffs
    rockMat.needsUpdate = true
  }, undefined, () => {})
  const meshes = [pineGeometry(low), broadleafGeometry(low), boulder()].map((geo, k) => {
    const m = new THREE.InstancedMesh(geo, k === 2 ? rockMat : foliage.mat, CAP[k])
    if (k < 2) m.customDepthMaterial = foliage.depth
    m.castShadow = true
    m.receiveShadow = true
    m.frustumCulled = false
    m.count = 0
    scene.add(m)
    return m
  })
  let items: Item[] = []
  // the land beyond the playable square has its own trees and rocks: nothing reaches them, so they are only ever placed
  const OUTER = low ? [70, 50, 60] : [220, 160, 160]
  const outer = meshes.map((m, k) => {
    const o = new THREE.InstancedMesh(m.geometry, m.material, OUTER[k])
    if (k < 2) o.customDepthMaterial = foliage.depth
    o.castShadow = !low
    o.receiveShadow = true
    o.frustumCulled = false
    o.count = 0
    scene.add(o)
    return o
  })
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
  const dummy = new THREE.Object3D(), color = new THREE.Color()

  const place = (it: Item, t: Terrain | null) => {
    dummy.position.set(it.x, it.y - (it.kind === 2 ? it.s * 0.25 : 0.15), it.z)
    dummy.rotation.set(0, it.rot, 0)
    if (it.kind === 2 && t) {
      const nrm = normalAt(t, it.x, it.z)
      dummy.rotation.set(nrm.z * 0.9, it.rot, -nrm.x * 0.9)
    }
    // no two trees quite alike: each has its own height, girth and lean
    const f = (n: number) => (it.rot * n) % 1
    if (it.kind !== 2) dummy.rotation.set((f(5.3) - 0.5) * 0.14, it.rot, (f(8.9) - 0.5) * 0.14)
    const girth = it.s * (0.88 + f(7.7) * 0.3)
    dummy.scale.set(it.alive ? girth : 0, it.alive ? it.s * (0.85 + f(3.1) * 0.4) : 0, it.alive ? girth : 0)
    if (it.kind === 2) dummy.scale.set(it.alive ? it.s : 0, it.alive ? it.s * (0.7 + (it.rot % 1) * 0.5) : 0, it.alive ? it.s * (0.8 + (it.rot % 0.7)) : 0)
    dummy.updateMatrix()
    meshes[it.kind].setMatrixAt(it.slot, dummy.matrix)
    meshes[it.kind].instanceMatrix.needsUpdate = true
  }

  return {
    update(time, wind) { foliage.tick(time, 0.25 + wind * 1.1) },
    burn(cells, t) {
      const hot = new Set(cells), lit: { x: number; y: number; z: number }[] = []
      for (const it of items) {
        if (!it.alive || it.kind === 2 || it.burnt || !hot.has(cellOf(t, it.x, it.z))) continue
        it.burnt = true
        meshes[it.kind].setColorAt(it.slot, color.setRGB(0.1, 0.085, 0.07))
        meshes[it.kind].instanceColor!.needsUpdate = true
        lit.push({ x: it.x, y: it.y + 3.5 * it.s, z: it.z })
      }
      return lit
    },
    populate(t, shore = []) {
      const put = [0, 0, 0]
      shore.forEach((p, k) => {
        const roll = hash2(k, 11, 3), grove = worldFbm(p.x * 0.02 + 5, p.z * 0.02 - 8, 23)
        const kind = roll < 0.07 ? 2 : grove > 0.52 && roll < 0.07 + (grove - 0.52) * 1.6 && p.y > WATER_Y + 2 ? (p.y > WATER_Y + 7 ? 0 : 1) : -1
        if (kind < 0 || put[kind] >= OUTER[kind]) return
        const r = hash2(k, 12, 3), s = kind === 2 ? 0.6 + r * r * 2.8 : 0.8 + r * 0.8, rot = hash2(k, 13, 3) * Math.PI * 2
        dummy.position.set(p.x + (hash2(k, 14, 3) - 0.5) * 3, p.y - (kind === 2 ? s * 0.3 : 0.3), p.z + (hash2(k, 15, 3) - 0.5) * 3)
        dummy.rotation.set(0, rot, 0)
        dummy.scale.set(s, s * (0.8 + r * 0.5), s)
        dummy.updateMatrix()
        outer[kind].setMatrixAt(put[kind], dummy.matrix)
        const shade = 0.75 + hash2(k, 16, 3) * 0.5
        outer[kind].setColorAt(put[kind]++, kind === 2 ? color.setScalar(shade) : color.setRGB((0.95 + shade * 0.45) * (0.85 + r * 0.4), 0.95 + shade * 0.45, (0.95 + shade * 0.45) * 0.85))
      })
      outer.forEach((o, k) => { o.count = put[k]; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true })
      items = []
      stumpNext = 0
      stumps.count = 0
      const used = [0, 0, 0]
      const seed = Math.round(t.h[1234] * 1000 + t.h[7777] * 77)
      for (let k = 0; k < 9000; k++) {
        const x = (hash2(k, 1, seed) - 0.5) * (HALF * 2 - 8), z = (hash2(k, 2, seed) - 0.5) * (HALF * 2 - 8)
        const y = heightAt(t, x, z), nrm = normalAt(t, x, z), roll = hash2(k, 3, seed)
        const forest = worldFbm(x * 0.028 + 9, z * 0.028 - 4, seed)
        let pick = -1
        if (roll < 0.14 && y > WATER_Y + 0.3) pick = 2
        else if (nrm.y > 0.9 && y > WATER_Y + 3.5 && y < 44 && forest > 0.56) pick = y > 20 + (roll - 0.5) * 14 ? 0 : 1
        if (pick < 0 || used[pick] >= CAP[pick]) continue
        const kind = pick as 0 | 1 | 2
        const r = hash2(k, 4, seed)
        const s = kind === 2 ? 0.5 + r * r * 2.4 : kind === 0 ? 0.85 + r * 0.75 : 0.8 + r * 0.6
        const it: Item = { kind, slot: used[kind]++, x, y, z, s, rot: hash2(k, 5, seed) * Math.PI * 2, alive: true }
        items.push(it)
        place(it, t)
        const shade = 0.75 + hash2(k, 6, seed) * 0.5
        meshes[kind].setColorAt(it.slot, kind === 2 ? color.setScalar(shade) : color.setRGB((0.95 + shade * 0.45) * (0.85 + r * 0.4), 0.95 + shade * 0.45, (0.95 + shade * 0.45) * 0.85))
      }
      meshes.forEach((m, k) => {
        m.count = used[k]
        m.instanceMatrix.needsUpdate = true
        if (m.instanceColor) m.instanceColor.needsUpdate = true
      })
    },
    clearAround(x, z, r) {
      for (const it of items) {
        if (!it.alive || Math.hypot(it.x - x, it.z - z) > r + (it.kind === 2 ? it.s : 0)) continue
        it.alive = false
        place(it, null)
      }
    },
    onPatch(p, t, splinter) {
      const x0 = -HALF + (p.x0 - 1) * t.cell, x1 = -HALF + (p.x0 + p.w) * t.cell
      const z0 = -HALF + (p.z0 - 1) * t.cell, z1 = -HALF + (p.z0 + p.d) * t.cell
      for (const it of items) {
        if (!it.alive || it.x < x0 || it.x > x1 || it.z < z0 || it.z > z1) continue
        const y = heightAt(t, it.x, it.z)
        if (Math.abs(y - it.y) < 0.35) continue
        if (it.kind === 2) {
          // boulders ride the ground down (or get buried) rather than vanish
          it.y = y
          place(it, t)
        } else {
          it.alive = false
          place(it, null)
          splinter(it.x, it.y + 2.5 * it.s, it.z, true)
          // if the ground under it is still there, the stump is too
          if (y > it.y - 3 && y > WATER_Y) stump(it.x, y, it.z, it.s, it.rot)
        }
      }
    },
  }
}
