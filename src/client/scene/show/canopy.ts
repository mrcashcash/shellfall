import * as THREE from 'three'
import type { Solid } from './takes'

const CELL = 3, HALF = 150, N = (HALF * 2) / CELL
const m = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3()

/**
 * A rough height map of everything that stands on the land, trees and big stones, so that a camera is not put inside a
 * fir or behind one. Read afresh from the scene each time it is asked for, since blasts and fires clear the ground.
 */
export function surveyCanopy(scene: THREE.Scene, ground: Solid): Solid {
  const top = new Float32Array(N * N).fill(-Infinity)
  for (const o of scene.children) {
    const mesh = o as THREE.InstancedMesh
    if (!mesh.isInstancedMesh || !mesh.castShadow || !mesh.visible) continue
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const box = mesh.geometry.boundingBox!, tall = box.max.y, wide = (box.max.x - box.min.x) * 0.36
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m)
      m.decompose(at, turn, size)
      const h = tall * size.y, r = wide * size.x
      if (!(h > 2)) continue
      const y = at.y + h
      for (let gx = Math.floor((at.x - r + HALF) / CELL); gx <= Math.floor((at.x + r + HALF) / CELL); gx++)
        for (let gz = Math.floor((at.z - r + HALF) / CELL); gz <= Math.floor((at.z + r + HALF) / CELL); gz++)
          if (gx >= 0 && gz >= 0 && gx < N && gz < N) top[gz * N + gx] = Math.max(top[gz * N + gx], y)
    }
  }
  return (x, z) => {
    const gx = Math.floor((x + HALF) / CELL), gz = Math.floor((z + HALF) / CELL)
    return Math.max(ground(x, z), gx >= 0 && gz >= 0 && gx < N && gz < N ? top[gz * N + gx] : -Infinity)
  }
}
