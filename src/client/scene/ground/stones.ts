import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { hash2, worldFbm } from '../textures'

interface Cut { faces: number; detail: number; seed: number; size: [number, number, number]; /** height of each bed, for layered rock; 0 for none */ beds?: number }

/**
 * A stone made the way stones are: a ball with flats broken off it, then worn round at the corners.
 * Normals are smooth, so the light rolls over the flats instead of flashing on triangles.
 */
function stone({ faces, detail, seed, size, beds = 0 }: Cut): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, detail)
  ball.deleteAttribute('uv')
  ball.deleteAttribute('normal')
  const g = mergeVertices(ball, 1e-4)
  const flats = Array.from({ length: faces }, (_, i) => {
    const y = 1 - ((i + 0.5) / faces) * 2, a = i * 2.399963 + hash2(i, 1, seed) * 1.4, r = Math.sqrt(1 - y * y)
    return { n: new THREE.Vector3(Math.cos(a) * r, y + (hash2(i, 2, seed) - 0.5) * 0.5, Math.sin(a) * r).normalize(), d: 0.68 + hash2(i, 3, seed) * 0.3 }
  })
  const p = g.attributes.position, v = new THREE.Vector3(), shade = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    let near = 1.08
    for (const f of flats) { const c = v.dot(f.n); if (c > 0.12) near = Math.min(near, f.d / c) }
    const k = seed * 3.7, bump = worldFbm(v.x * 2.4 + k, v.y * 2.4 + v.z * 1.9, seed) - 0.5, chip = worldFbm(v.x * 6 - k, v.z * 6 + v.y * 5, seed + 7) - 0.5
    v.multiplyScalar(near * (1 + bump * 0.2 + chip * 0.07))
    v.set(v.x * size[0], v.y * size[1], v.z * size[2])
    if (beds) {
      // hard beds jut out, soft ones are eaten back
      const b = v.y / beds, layer = Math.floor(b), f = b - layer
      const out = 1 + (hash2(layer, 5, seed) - 0.5) * 0.34 - Math.pow(Math.abs(f - 0.5) * 2, 6) * 0.1
      v.x *= out; v.z *= out
    }
    p.setXYZ(i, v.x, v.y, v.z)
    // the foot of a stone is in its own shade
    shade.fill(0.5 + 0.55 * Math.min(1, Math.max(0, (v.y / size[1] + 0.45) / 0.8)), i * 3, i * 3 + 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3))
  g.computeVertexNormals()
  return g
}

export const boulderGeometry = (low: boolean) => stone({ faces: 13, detail: low ? 2 : 4, seed: 4, size: [1.25, 0.86, 1.05] })
/** A shelf of layered rock breaking out of a slope. */
export const outcropGeometry = (low: boolean) => stone({ faces: 11, detail: low ? 3 : 6, seed: 9, size: [1.5, 1.15, 1.05], beds: 0.42 })
/** A handful of loose stones, drawn as one. */
export function screeGeometry(low: boolean): THREE.BufferGeometry {
  const n = low ? 4 : 8
  return mergeGeometries(Array.from({ length: n }, (_, i) => {
    const a = i * 2.4, r = 0.35 + Math.sqrt(i / n) * 1.9, s = 0.16 + hash2(i, 8, 3) ** 2 * 0.42
    return stone({ faces: 6, detail: 2, seed: 20 + (i % 4), size: [s * 1.3, s * 0.62, s] }).rotateY(i * 1.7).translate(Math.cos(a) * r, s * 0.15, Math.sin(a) * r)
  }))
}
