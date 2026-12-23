import * as THREE from 'three'
import { heightAt, normalAt } from '../../shared/terrain'
import type { Terrain } from '../../shared/types'

export interface Tracks { add(t: Terrain, x: number, z: number, heading: number): void; clear(): void }

/** Tread marks pressed into the ground where tanks have driven. The oldest fade out of the pool first. */
export function createTracks(scene: THREE.Scene): Tracks {
  const CAP = 700
  const geo = new THREE.PlaneGeometry(2.3, 0.75).rotateX(-Math.PI / 2)
  const mat = new THREE.MeshBasicMaterial({ color: 0x1a140e, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const mesh = new THREE.InstancedMesh(geo, mat, CAP)
  mesh.frustumCulled = false
  mesh.count = 0
  mesh.renderOrder = 1
  scene.add(mesh)
  let next = 0
  const d = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), q = new THREE.Quaternion()
  return {
    add(t, x, z, heading) {
      for (const side of [-1.35, 1.35]) {
        const px = x - Math.sin(heading) * side, pz = z + Math.cos(heading) * side
        const nrm = normalAt(t, px, pz)
        d.position.set(px, heightAt(t, px, pz) + 0.07, pz)
        d.quaternion.setFromUnitVectors(up, n.set(nrm.x, nrm.y, nrm.z)).multiply(q.setFromAxisAngle(up, -heading))
        d.updateMatrix()
        mesh.setMatrixAt(next % CAP, d.matrix)
        next++
      }
      mesh.count = Math.min(CAP, next)
      mesh.instanceMatrix.needsUpdate = true
    },
    clear() { next = 0; mesh.count = 0 },
  }
}
