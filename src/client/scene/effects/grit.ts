import * as THREE from 'three'
import { air, HEAT } from './puffs'

/** Sparks and embers: bright streaks that arc, bounce off the ground, and cool from white to dull red. */
export class Embers {
  mesh: THREE.Mesh
  wind = { x: 0, z: 0 }
  private geo = new THREE.InstancedBufferGeometry()
  /** x y z vx vy vz age life size heat r g b grav drag */
  private d: Float32Array
  private next = 0
  private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute
  private static readonly W = 15

  constructor(private max: number, private floor: (x: number, z: number) => number) {
    this.d = new Float32Array(max * Embers.W)
    const quad = new THREE.PlaneGeometry(2, 2)
    this.geo.index = quad.index
    this.geo.setAttribute('position', quad.attributes.position)
    const attr = (name: string, n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(name, a); return a }
    this.a = attr('iPos', 4); this.b = attr('iVel', 4); this.c = attr('iCol', 3)
    this.geo.instanceCount = 0
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      uniforms: { fogDen: air.fogDen }, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `
        attribute vec4 iPos; attribute vec4 iVel; attribute vec3 iCol;
        varying vec2 vP; varying vec3 vCol; varying float vHeat; varying float vFade;
        uniform float fogDen;
        void main() {
          vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
          vec3 v = mat3(viewMatrix) * iVel.xyz * 0.032;
          float l = length(v.xy); vec2 ax = l > 0.0001 ? v.xy / l : vec2(1.0, 0.0);
          // never thinner than about a pixel, or far sparks flicker
          float s = max(iPos.w * 0.66, -mv.z * 0.0011);
          mv.xy += ax * position.x * (s + l) + vec2(-ax.y, ax.x) * position.y * s;
          float fade = exp(-fogDen * fogDen * mv.z * mv.z * 0.5) * min(1.0, iPos.w * 0.66 / s + 0.35);
          vP = position.xy; vCol = iCol; vFade = fade; vHeat = iVel.w;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec3 vCol; varying float vHeat; varying float vFade;
        ${HEAT}
        void main() {
          float k = max(0.0, 1.0 - dot(vP, vP));
          gl_FragColor = vec4(burn(vHeat, vCol) * vFade * k * k * 1.5, 1.0);
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, c: THREE.Color, heat = 1.1, grav = 24, drag = 0.5): void {
    this.d.set([x, y, z, vx, vy, vz, 0, life, size, heat, c.r, c.g, c.b, grav, drag], this.next * Embers.W)
    this.next = (this.next + 1) % this.max
  }

  update(dt: number): void {
    const { d } = this, W = Embers.W, A = this.a.array, B = this.b.array, C = this.c.array
    let n = 0
    for (let i = 0; i < this.max; i++) {
      const o = i * W
      if (d[o + 7] <= 0) continue
      d[o + 6] += dt
      if (d[o + 6] >= d[o + 7]) { d[o + 7] = 0; continue }
      const k = Math.exp(-dt * d[o + 14])
      d[o + 3] = d[o + 3] * k + this.wind.x * (1 - k); d[o + 5] = d[o + 5] * k + this.wind.z * (1 - k)
      d[o + 4] = d[o + 4] * k - d[o + 13] * dt
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt
      if (d[o + 4] < 0) {
        const f = this.floor(d[o], d[o + 2])
        if (d[o + 1] < f + 0.1) {
          d[o + 1] = f + 0.1
          d[o + 3] = d[o + 3] * 0.45 + (Math.random() - 0.5) * 2; d[o + 5] = d[o + 5] * 0.45 + (Math.random() - 0.5) * 2
          d[o + 4] = d[o + 4] < -2 ? -d[o + 4] * 0.36 : 0
        }
      }
      const a = d[o + 6] / d[o + 7], q = n * 4
      A[q] = d[o]; A[q + 1] = d[o + 1]; A[q + 2] = d[o + 2]; A[q + 3] = d[o + 8] * (1 - a * 0.5)
      // embers wink as they cool
      B[q] = d[o + 3]; B[q + 1] = d[o + 4]; B[q + 2] = d[o + 5]; B[q + 3] = d[o + 9] * (1 - a * a) * (a > 0.4 ? 0.8 + 0.2 * Math.sin(d[o + 6] * 40 + i) : 1)
      C[n * 3] = d[o + 10]; C[n * 3 + 1] = d[o + 11]; C[n * 3 + 2] = d[o + 12]
      n++
    }
    this.geo.instanceCount = n
    for (const at of [this.a, this.b, this.c]) {
      at.clearUpdateRanges()
      if (n) { at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true }
    }
  }

  reset(): void { this.d.fill(0); this.geo.instanceCount = 0 }
}

interface Clod { on: boolean; age: number; life: number; size: number; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; turn: number; trail: number; rest: boolean }

/** Lumps of earth with weight: they tumble, land, bounce once, lie there a while and sink away. */
export class Clods {
  mesh: THREE.InstancedMesh
  private list: Clod[]
  private next = 0
  private m = new THREE.Matrix4(); private s = new THREE.Vector3(); private t = new THREE.Quaternion()
  private busy = false

  constructor(private max: number, private floor: (x: number, z: number) => number, private onTrail: (p: THREE.Vector3, age: number) => void) {
    const geo = new THREE.IcosahedronGeometry(1, 0)
    const p = geo.attributes.position
    // knock the corners about, the same way for every copy of a corner so the lump stays closed
    for (let i = 0; i < p.count; i++) {
      const h = Math.sin(p.getX(i) * 12.99 + p.getY(i) * 78.23 + p.getZ(i) * 37.72) * 43758.5453, k = 0.68 + (h - Math.floor(h)) * 0.55
      p.setXYZ(i, p.getX(i) * k * 1.15, p.getY(i) * k * 0.85, p.getZ(i) * k)
    }
    geo.computeVertexNormals()
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true }), max)
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1))
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.list = Array.from({ length: max }, () => ({ on: false, age: 0, life: 0, size: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(), turn: 0, trail: 0, rest: false }))
    this.reset()
  }

  /** `trail` is how many seconds it smokes for */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, c: THREE.Color, trail = 0): void {
    const i = this.next, k = this.list[i]
    this.next = (i + 1) % this.max
    k.on = true; k.age = 0; k.life = 4 + Math.random() * 4; k.size = size; k.trail = trail; k.rest = false
    k.p.set(x, y, z); k.v.set(vx, vy, vz)
    k.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()
    k.turn = 4 + Math.random() * 14
    this.mesh.setColorAt(i, c)
    this.mesh.instanceColor!.needsUpdate = true
    this.busy = true
  }

  update(dt: number): void {
    if (!this.busy) return
    this.busy = false
    for (let i = 0; i < this.max; i++) {
      const k = this.list[i]
      if (!k.on) continue
      k.age += dt
      if (k.age > k.life) { k.on = false; this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); this.busy = true; continue }
      this.busy = true
      if (!k.rest) {
        k.v.y -= 30 * dt
        k.p.addScaledVector(k.v, dt)
        k.q.premultiply(this.t.setFromAxisAngle(k.axis, k.turn * dt))
        if (k.age < k.trail) this.onTrail(k.p, k.age)
        const f = this.floor(k.p.x, k.p.z) + k.size * 0.3
        if (k.p.y < f && k.v.y < 0) {
          k.p.y = f
          if (k.v.y > -7) k.rest = true
          k.v.set(k.v.x * 0.4, -k.v.y * 0.28, k.v.z * 0.4)
          k.turn *= 0.5
        }
      } else k.p.y += (this.floor(k.p.x, k.p.z) + k.size * 0.2 - k.p.y) * Math.min(1, dt * 12)
      const left = Math.min(1, (k.life - k.age) / 1.2)
      this.m.compose(k.p, k.q, this.s.setScalar(k.size * left))
      this.mesh.setMatrixAt(i, this.m)
    }
    this.mesh.visible = this.busy
    this.mesh.instanceMatrix.needsUpdate = true
  }

  reset(): void {
    this.m.makeScale(0, 0, 0)
    for (let i = 0; i < this.max; i++) { this.list[i].on = false; this.mesh.setMatrixAt(i, this.m) }
    this.mesh.instanceMatrix.needsUpdate = true
    this.mesh.visible = false
  }
}
