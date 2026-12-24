import * as THREE from 'three'
import { worldFbm, worldNoise } from '../textures'

interface Rise { angle: number; away: number; size: number; tall: number; seed: number; stack?: boolean }
/** where the far land stands; all of it is beyond the reach of the camera */
const RISES: Rise[] = [
  { angle: 0.55, away: 1050, size: 250, tall: 150, seed: 11 },
  { angle: 0.98, away: 1500, size: 330, tall: 120, seed: 37 },
  { angle: 2.75, away: 880, size: 260, tall: 85, seed: 23 },
  { angle: 4.35, away: 1250, size: 460, tall: 190, seed: 59 },
  { angle: 5.45, away: 940, size: 140, tall: 60, seed: 71 },
  { angle: 1.75, away: 545, size: 40, tall: 74, seed: 5, stack: true },
  { angle: 1.86, away: 580, size: 17, tall: 46, seed: 8, stack: true },
  { angle: 3.6, away: 560, size: 30, tall: 60, seed: 13, stack: true },
  { angle: 5.0, away: 550, size: 34, tall: 82, seed: 17, stack: true },
]

export interface FarLand {
  mesh: THREE.Mesh
  /** paints the land for a new sun: worked out once here, so it costs nothing to draw */
  light(dir: THREE.Vector3, sun: THREE.Color, sky: THREE.Color): void
}

/** Islands and sea stacks out on the horizon, one mesh for all of them. Nothing in the rules knows they exist. */
export function createFarLand(seaY: number, low: boolean): FarLand {
  const around = low ? 40 : 72, rings = low ? 14 : 30
  const pos: number[] = [], col: number[] = [], index: number[] = []
  const grass = new THREE.Color(0x4f6237), rock = new THREE.Color(0x6d665c), pale = new THREE.Color(0xa79f8e), snow = new THREE.Color(0xe8eef6), c = new THREE.Color()
  for (const r of RISES) {
    const cx = Math.cos(r.angle) * r.away, cz = Math.sin(r.angle) * r.away, first = pos.length / 3
    const heightAt = (x: number, z: number, f: number) => {
      if (r.stack) {
        // a column with a broken top and ledges down its side, standing on a low skirt
        const side = Math.atan2(z, x), cut = worldFbm(Math.cos(side) * 2.2 + r.seed, Math.sin(side) * 2.2, r.seed) - 0.5, crumb = worldNoise(x * 0.45, z * 0.45, r.seed + 1) - 0.5
        const at = f + cut * 0.75 + crumb * 0.12
        const crown = 1 - THREE.MathUtils.smoothstep(at, 0.3, 0.4), shoulder = 1 - THREE.MathUtils.smoothstep(at, 0.46, 0.6), foot = 1 - THREE.MathUtils.smoothstep(at, 0.66, 0.92)
        return r.tall * (crown * 0.5 + shoulder * 0.3 + foot * 0.12) * (0.75 + 0.5 * worldFbm(x * 0.11, z * 0.11, r.seed)) + (1 - f) * 5 - 4
      }
      const ridge = 1 - Math.abs(worldFbm(x * 0.0085, z * 0.0085, r.seed) * 2 - 1)
      const fine = 1 - Math.abs(worldFbm(x * 0.03, z * 0.03, r.seed + 3) * 2 - 1)
      const coast = 1 - THREE.MathUtils.smoothstep(f + (worldFbm(x * 0.012, z * 0.012, r.seed + 9) - 0.5) * 0.7, 0.15, 0.95)
      return r.tall * coast * (0.25 + 0.95 * ridge * ridge) * (0.72 + 0.34 * fine) - 5
    }
    for (let k = 0; k <= rings; k++) for (let a = 0; a < around; a++) {
      const f = k / rings, t = (a / around) * Math.PI * 2
      const x = Math.cos(t) * f * r.size, z = Math.sin(t) * f * r.size, y = heightAt(x, z, f), e = r.size / rings
      pos.push(cx + x, seaY + y, cz + z)
      const steep = Math.hypot(heightAt(x + e, z, Math.hypot(x + e, z) / r.size) - y, heightAt(x, z + e, Math.hypot(x, z + e) / r.size) - y) / e
      const n = worldFbm(x * 0.05, z * 0.05, r.seed + 5)
      c.copy(grass).lerp(rock, THREE.MathUtils.smoothstep(steep + n * 0.4, 0.55, 1.0))
      if (r.stack) c.lerp(pale, 0.35 * n)
      c.lerp(pale, 1 - THREE.MathUtils.smoothstep(y, 0.5, 5))
      c.lerp(snow, THREE.MathUtils.smoothstep(y + n * 40, 135, 160))
      c.multiplyScalar(0.75 + 0.5 * n)
      col.push(c.r, c.g, c.b)
    }
    for (let k = 0; k < rings; k++) for (let a = 0; a < around; a++) {
      const p = first + k * around + a, q = first + k * around + (a + 1) % around
      index.push(p, q, p + around, q, q + around, p + around)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const shown = new THREE.Float32BufferAttribute(col.slice(), 3)
  geo.setAttribute('color', shown)
  geo.setIndex(index)
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }))
  mesh.frustumCulled = false
  return {
    mesh,
    light: (dir, sun, sky) => {
      const n = geo.attributes.normal
      for (let i = 0; i < n.count; i++) {
        const lit = Math.max(0, n.getX(i) * dir.x + n.getY(i) * dir.y + n.getZ(i) * dir.z), open = 0.6 + 0.4 * n.getY(i)
        shown.setXYZ(i, col[i * 3] * (sun.r * lit + sky.r * open), col[i * 3 + 1] * (sun.g * lit + sky.g * open), col[i * 3 + 2] * (sun.b * lit + sky.b * open))
      }
      shown.needsUpdate = true
    },
  }
}
