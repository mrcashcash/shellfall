import * as THREE from 'three'
import { heightAt, normalAt } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'
import { driveOf } from '../../shared/weapons'
import { groundField } from './ground/field'
import { normalTexture, tileNoise } from './textures'

export interface Tracks {
  /** `body` is which tank body; what it leaves depends on how it gets about: tracks, wheels, a brushed streak under a hover, or feet */
  add(t: Terrain, x: number, z: number, heading: number, body?: number): void
  /** the ground changed shape: marks are laid on it again, and those that were dug away go */
  refit(t: Terrain): void
  clear(): void
}

const S = 128
let made: { map: THREE.DataTexture; normal: THREE.DataTexture }[] | null = null
/**
 * One picture per kind of running gear, as a height below or above the ground: pressed soil is dark, the soil
 * pushed up at the sides is pale and crumbly. `u` runs along the way driven and repeats, `v` runs across.
 */
function prints() {
  if (made) return made
  const crumb = tileNoise(S, 71, [[8, 1], [16, 0.8], [32, 0.7], [64, 0.5]])
  const near = (v: number, at: number, w: number) => Math.max(0, 1 - Math.abs(v - at) / w)
  made = [0, 1, 2, 3].map(kind => {
    const relief = new Float32Array(S * S), data = new Uint8Array(S * S * 4)
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = y * S + x, u = x / S, v = y / S - 0.5 + (crumb[i] - 0.5) * 0.05, n = crumb[i], side = Math.abs(v)
      let deep = 0, bank = 0
      if (kind === 0) {
        // two rows of bars, with the smooth strip of the guide teeth between
        const inside = Math.min(1, Math.max(0, (0.34 - side) * 22)), bar = (u * 8 + (side > 0.05 ? 0 : 0.5)) % 1
        deep = inside * (bar < 0.45 ? 1 : 0.5); bank = near(side, 0.4, 0.09)
      } else if (kind === 1) {
        const inside = Math.min(1, Math.max(0, (0.25 - side) * 24)), bar = (u * 9 + side * 3.2) % 1
        deep = inside * (bar < 0.5 ? 0.95 : 0.45); bank = near(side, 0.31, 0.08)
      } else if (kind === 2) deep = Math.max(0, 0.3 - side) * 0.9 * n
      else {
        const d = Math.hypot((u - 0.5) * 1.05, v * 1.05), a = Math.atan2(v, u - 0.5), r = 0.3 + 0.07 * Math.cos(a * 3)
        deep = Math.min(1, Math.max(0, (r - d) * 16)); bank = near(d, r + 0.06, 0.07)
      }
      relief[i] = 0.5 - deep * 0.42 + bank * (0.25 + n * 0.3) + n * 0.12
      const dark = deep * (0.62 + n * 0.25), pale = bank * (n > 0.42 ? 0.75 : 0.35), a = Math.min(1, dark + pale)
      const k = a > 0 ? pale / (dark + pale) : 0, byte = (c: number) => Math.round(Math.pow(c, 1 / 2.2) * 255)
      data.set([byte(0.028 + k * 0.17), byte(0.02 + k * 0.125), byte(0.013 + k * 0.08), Math.round(a * 235)], i * 4)
    }
    const map = new THREE.DataTexture(data, S, S, THREE.RGBAFormat)
    map.wrapS = THREE.RepeatWrapping
    map.generateMipmaps = true
    map.minFilter = THREE.LinearMipmapLinearFilter
    map.magFilter = THREE.LinearFilter
    map.anisotropy = 8
    map.colorSpace = THREE.SRGBColorSpace
    map.needsUpdate = true
    return { map, normal: normalTexture(relief, S, 5) }
  })
  return made
}

/** how each kind stands on the ground: distance of its marks from the middle, their length and width, and marks fore and aft */
const GAUGE = [{ side: 1.78, len: 2.3, wide: 1.15, fore: [0] }, { side: 1.92, len: 2.3, wide: 1.2, fore: [0] }, { side: 1.2, len: 2.6, wide: 2.4, fore: [0] }, { side: 2.6, len: 1.5, wide: 1.5, fore: [2.4, -2.4] }]

/** Marks pressed into the ground where tanks have driven. They fade slowly as newer ones are made. */
export function createTracks(scene: THREE.Scene): Tracks {
  const CAP = 900
  const d = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), q = new THREE.Quaternion()
  interface Mark { x: number; y: number; z: number; heading: number }
  const layers: ({ mesh: THREE.InstancedMesh; next: number; marks: Mark[]; age: THREE.InstancedBufferAttribute; head: { value: number } } | null)[] = [null, null, null, null]

  function layer(kind: number) {
    const have = layers[kind]
    if (have) return have
    const g = GAUGE[kind], pic = prints()[kind], head = { value: 0 }
    const geo = new THREE.PlaneGeometry(g.len, g.wide).rotateX(-Math.PI / 2), age = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1)
    geo.setAttribute('laid', age)
    const mat = new THREE.MeshStandardMaterial({ map: pic.map, normalMap: pic.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
    mat.onBeforeCompile = s => {
      s.uniforms.uHead = head
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float laid; uniform float uHead; varying float vOld; varying float vEnd;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvOld = ( uHead - laid ) / ${CAP.toFixed(1)}; vEnd = uv.x;`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOld; varying float vEnd;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.a *= ( 1.0 - smoothstep( 0.45, 1.0, vOld ) )${kind === 3 ? '' : ' * smoothstep( 0.0, 0.12, vEnd ) * smoothstep( 1.0, 0.88, vEnd )'};`)
    }
    const mesh = new THREE.InstancedMesh(geo, mat, CAP)
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    mesh.count = 0
    mesh.renderOrder = 1
    scene.add(mesh)
    return (layers[kind] = { mesh, next: 0, marks: [], age, head })
  }
  function lay(t: Terrain, m: Mark, mesh: THREE.InstancedMesh, i: number, shown: boolean): void {
    const nrm = normalAt(t, m.x, m.z)
    d.position.set(m.x, m.y + 0.07, m.z)
    d.quaternion.setFromUnitVectors(up, n.set(nrm.x, nrm.y, nrm.z)).multiply(q.setFromAxisAngle(up, -m.heading))
    d.scale.setScalar(shown ? 1 : 0)
    d.updateMatrix()
    mesh.setMatrixAt(i, d.matrix)
  }
  return {
    add(t, x, z, heading, body = 0) {
      const kind = driveOf(body), g = GAUGE[kind], k = layer(kind)
      for (const side of [-g.side, g.side]) for (const fore of g.fore) {
        const px = x - Math.sin(heading) * side + Math.cos(heading) * fore, pz = z + Math.cos(heading) * side + Math.sin(heading) * fore
        const i = k.next % CAP, mark = { x: px, y: heightAt(t, px, pz), z: pz, heading }
        k.marks[i] = mark
        if (kind !== 2) groundField.tread(px, pz)
        lay(t, mark, k.mesh, i, true)
        k.age.setX(i, k.next)
        k.next++
      }
      k.head.value = k.next
      k.mesh.count = Math.min(CAP, k.next)
      k.mesh.instanceMatrix.needsUpdate = true
      k.age.needsUpdate = true
    },
    refit(t) {
      for (const k of layers) {
        if (!k || !k.mesh.count) continue
        for (let i = 0; i < k.mesh.count; i++) {
          const m = k.marks[i], y = heightAt(t, m.x, m.z)
          if (Math.abs(y - m.y) < 0.01) continue
          // a mark that was dug out or buried is gone for good; a small settling carries it along
          if (Math.abs(y - m.y) > 0.6) m.y = -999; else m.y = y
          lay(t, m, k.mesh, i, m.y > -900)
        }
        k.mesh.instanceMatrix.needsUpdate = true
      }
    },
    clear() { for (const k of layers) if (k) { k.next = 0; k.marks = []; k.mesh.count = 0 } },
  }
}
