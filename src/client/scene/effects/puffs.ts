import * as THREE from 'three'
import { tileNoise } from '../textures'

let noise: THREE.DataTexture | null = null
/** R: billowy height, G and B: which way that height slopes, A: a second, finer noise. All tileable. */
export function billowTexture(): THREE.DataTexture {
  if (noise) return noise
  const size = 256
  const raw = tileNoise(size, 411, [[5, 1], [10, 0.62], [20, 0.36], [40, 0.2], [80, 0.1]])
  const fine = tileNoise(size, 977, [[12, 1], [24, 0.6], [48, 0.4], [96, 0.2]])
  // folding the noise about its middle turns smooth hills into round heads with sharp creases between, like boiling smoke
  const h = new Float32Array(size * size)
  for (let i = 0; i < h.length; i++) h[i] = Math.min(1, Math.max(0, 1 - Math.abs(raw[i] - 0.5) * 3.4)) * 0.45 + Math.min(1, Math.max(0, (raw[i] - 0.22) * 1.8)) * 0.55
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4
    data[i] = h[y * size + x] * 255
    data[i + 1] = Math.min(255, Math.max(0, 128 + (at(x + 2, y) - at(x - 2, y)) * 420))
    data[i + 2] = Math.min(255, Math.max(0, 128 + (at(x, y + 2) - at(x, y - 2)) * 420))
    data[i + 3] = Math.min(255, Math.max(0, (fine[y * size + x] - 0.2) * 1.67 * 255))
  }
  noise = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping
  noise.magFilter = THREE.LinearFilter
  noise.minFilter = THREE.LinearMipmapLinearFilter
  noise.generateMipmaps = true
  noise.needsUpdate = true
  return noise
}

/** The colour of something this hot (0 cold, 1 white hot), in the scene's own bright range. Shared by every effect. */
export const HEAT = /* glsl */ `
  vec3 heatColor(float t) {
    vec3 c = mix(vec3(0.0), vec3(0.5, 0.05, 0.0), smoothstep(0.0, 0.22, t));
    c = mix(c, vec3(1.7, 0.33, 0.03), smoothstep(0.18, 0.46, t));
    c = mix(c, vec3(2.7, 0.92, 0.13), smoothstep(0.42, 0.74, t));
    return mix(c, vec3(4.2, 2.7, 1.1), smoothstep(0.78, 1.12, t));
  }
  // a shell with a colour of its own burns in that colour; white leaves the fire alone
  vec3 burn(float t, vec3 tint) {
    vec3 c = heatColor(t);
    float hi = max(tint.r, max(tint.g, tint.b)), sat = (hi - min(tint.r, min(tint.g, tint.b))) / max(hi, 0.001);
    return mix(c, mix(tint * tint / max(hi * hi, 0.001), tint, smoothstep(0.35, 1.0, t)) * dot(c, vec3(0.45, 0.45, 0.1)) * 1.25, smoothstep(0.42, 0.68, sat) * 0.72);
  }`

/** Light and air shared by every effect material, so smoke belongs to the same sky as the land. */
export const air = {
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunCol: { value: new THREE.Color(1, 1, 1) },
  skyCol: { value: new THREE.Color(0.4, 0.45, 0.5) },
  fogCol: { value: new THREE.Color(0.7, 0.7, 0.7) },
  fogDen: { value: 0.001 },
  time: { value: 0 },
}

const vertex = /* glsl */ `
  attribute vec4 iPos; attribute vec4 iMisc; attribute vec4 iCol; attribute vec4 iVel; attribute vec2 iKind; attribute vec4 iTint;
  varying vec2 vP; varying vec4 vMisc; varying vec4 vCol; varying float vHeat; varying vec2 vKind; varying vec2 vAxis; varying vec2 vY; varying float vDist; varying vec4 vTint;
  void main() {
    vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
    // fast puffs are drawn out along the way they fly
    vec3 v = mat3(viewMatrix) * iVel.xyz;
    float l = length(v.xy);
    vec2 ax = l > 0.001 ? v.xy / l : vec2(1.0, 0.0);
    float len = 1.0 + min(l, 2.6);
    vec2 q = position.xy;
    vec2 off = (ax * q.x * len + vec2(-ax.y, ax.x) * q.y / sqrt(sqrt(len))) * iPos.w;
    mv.xy += off;
    // nudged toward the camera, so a puff is not sliced by the ground it sits on
    float dist = max(1.0, -mv.z);
    vec4 near = mv; near.xyz *= max(0.2, 1.0 - iPos.w * 0.4 / dist);
    vP = q; vMisc = iMisc; vCol = iCol; vHeat = iVel.w; vKind = iKind; vTint = iTint; vAxis = ax; vDist = dist;
    vec3 up = vec3(viewMatrix[1][0], viewMatrix[1][1], viewMatrix[1][2]);
    vY = vec2(iPos.y + dot(up.xy, off) - iMisc.w, iPos.w);
    gl_Position = projectionMatrix * near;
  }`

const fragment = /* glsl */ `
  uniform sampler2D map; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 skyCol; uniform vec3 fogCol; uniform float fogDen;
  varying vec2 vP; varying vec4 vMisc; varying vec4 vCol; varying float vHeat; varying vec2 vKind; varying vec2 vAxis; varying vec2 vY; varying float vDist; varying vec4 vTint;
  ${HEAT}
  void main() {
    float r2 = dot(vP, vP);
    if (r2 > 1.0) discard;
    // a pure flame is a tongue: broad at the foot, drawn to a ragged point the way it moves
    float flame = 1.0 - step(0.02, vKind.x);
    if (flame > 0.5) {
      float sway = texture2D(map, vec2(vP.x * 0.12 - vMisc.x * 0.7, vMisc.z)).r - 0.5;
      vec2 w = vec2(vP.x, (vP.y + sway * 0.7 * smoothstep(-0.6, 1.0, vP.x)) / mix(0.85, 0.16, smoothstep(-0.5, 1.0, vP.x)));
      r2 = min(1.0, dot(w, w));
    }
    float r = sqrt(r2), z = sqrt(1.0 - r2), age = vMisc.x;
    float c = cos(vMisc.y), s = sin(vMisc.y);
    mat2 R = mat2(c, s, -s, c);
    // the pattern is wrapped round a ball and pushed outward as the puff ages, so the surface boils instead of scaling
    vec2 q = R * vP * (0.30 - 0.10 * z) * (1.0 - 0.25 * age);
    vec2 seed = vec2(vMisc.z, vMisc.z * 1.73);
    vec4 a = texture2D(map, q + seed + vec2(-flame * age * 0.35, age * 0.10));
    vec4 b = texture2D(map, q * 2.7 + seed.yx - vec2(age * 0.16, 0.0) + (a.gb - 0.5) * 0.10);
    float n = a.r * 0.62 + b.r * 0.38;
    vec2 g = ((a.gb - 0.5) * 1.2 + (b.gb - 0.5) * 0.9) * R;
    // the edge is eaten away by the same bumps, further in as it thins out
    float body = 1.0 - r - (1.0 - n) * mix(0.42, 0.95, age) * vKind.y * (1.0 + flame * 0.35);
    float alpha = smoothstep(0.0, mix(mix(0.42, 0.15, min(1.0, vHeat * 1.5)), 0.6, age), body) * vCol.a;
    // earth and spray are not smoke: they come apart into crumbs, more so as they spread
    float loose = smoothstep(1.2, 1.3, vKind.y);
    if (loose > 0.0) {
      float crumb = texture2D(map, vP * vec2(0.42, 0.62) + seed.yx * 1.3).a * 0.6 + texture2D(map, vP * vec2(1.1, 1.5) + seed).a * 0.4;
      alpha *= mix(1.0, smoothstep(0.30 + age * 0.26, 0.52 + age * 0.26, crumb + (1.0 - r) * 0.22), loose);
    }
    alpha *= smoothstep(-0.06, 0.38, vY.x / vY.y + n * 0.12);
    if (alpha < 0.006) discard;

    vec3 N = normalize(vec3(vP - g * mix(1.7, 0.9, age), z * 0.85 + 0.2));
    N.xy = vec2(vAxis.x * N.x - vAxis.y * N.y, vAxis.y * N.x + vAxis.x * N.y);
    vec3 L = mat3(viewMatrix) * sunDir, U = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);
    float lit = max(0.0, (dot(N, L) + 0.45) / 1.45), crease = mix(0.5 + 0.28 * age, 1.08, smoothstep(0.15, 0.75, n));
    vec3 smoke = vCol.rgb * crease * (sunCol * lit * vTint.a + skyCol * (0.62 + 0.38 * dot(N, U)));

    // hottest on the swollen heads, already dark in the creases and round the rim
    // as it cools the fire shrinks back into the brightest folds instead of dimming all over
    float t = vHeat * 1.22 - (1.0 - n) * (0.70 + (1.0 - min(1.0, vHeat)) * 1.15) - r * 0.22;
    float hot = smoothstep(0.17, 0.42, t);
    vec3 glow = burn(t, vTint.rgb);
    // smoke near something burning is lit from inside
    smoke += vCol.rgb * burn(0.42, vTint.rgb) * vHeat * vHeat * (1.0 - hot) * 1.1;
    alpha *= mix(hot, 1.0, vKind.x);
    vec3 col = smoke * (1.0 - hot) + glow;
    float f = 1.0 - exp(-fogDen * fogDen * vDist * vDist);
    col = mix(col, fogCol, f * (1.0 - hot * 0.6));
    gl_FragColor = vec4(col * alpha, alpha);
  }`

export interface Puff {
  x: number; y: number; z: number
  vx?: number; vy?: number; vz?: number
  /** size at birth and at the end */
  s0: number; s1: number
  life: number
  /** how hot it starts, 0 to 1.3, and the seconds it takes to go cold */
  heat?: number; cool?: number
  /** how much of it is left as smoke once cold: 0 a pure flame, 1 thick smoke */
  soot?: number
  /** colour of the smoke */
  c?: THREE.Color
  /** colour of the flame; white is ordinary fire */
  tint?: THREE.Color
  op?: number
  /** downward pull; negative rises */
  grav?: number
  /** how strongly it slows and takes up the wind */
  drag?: number
  /** seconds of its own flight drawn into its length */
  stretch?: number
  /** how ragged the edge is, 1 normal */
  rag?: number
  /** seconds to wait before it shows */
  wait?: number
  /** seconds it takes to fade in */
  rise?: number
}

const GREY = new THREE.Color(0.2, 0.19, 0.18), WHITE = new THREE.Color(1, 1, 1)
const SHADE_STEPS = [5, 11, 19, 30, 45, 66]

/** One pool for fire, smoke, dust and water: every puff is one instanced quad, drawn back to front in a single call. */
export class Puffs {
  mesh: THREE.Mesh
  wind = { x: 0, z: 0 }
  live = 0
  private geo = new THREE.InstancedBufferGeometry()
  /** per puff: x y z vx vy vz s0 s1 age life heat cool soot r g b op grav drag stretch rag rot spin seed ground rise tint(3) sunlit */
  private d: Float32Array
  private free: number[] = []
  private order: Int32Array
  private depth: Float32Array
  private iPos: THREE.InstancedBufferAttribute; private iMisc: THREE.InstancedBufferAttribute; private iCol: THREE.InstancedBufferAttribute
  private iVel: THREE.InstancedBufferAttribute; private iKind: THREE.InstancedBufferAttribute; private iTint: THREE.InstancedBufferAttribute
  private static readonly W = 30

  constructor(private max: number, private ground: (x: number, z: number) => number) {
    this.d = new Float32Array(max * Puffs.W)
    this.order = new Int32Array(max)
    this.depth = new Float32Array(max)
    const quad = new THREE.PlaneGeometry(2, 2)
    this.geo.index = quad.index
    this.geo.setAttribute('position', quad.attributes.position)
    const attr = (name: string, n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute(name, a); return a }
    this.iPos = attr('iPos', 4); this.iMisc = attr('iMisc', 4); this.iCol = attr('iCol', 4); this.iVel = attr('iVel', 4); this.iKind = attr('iKind', 2); this.iTint = attr('iTint', 4)
    this.geo.instanceCount = 0
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      uniforms: { map: { value: billowTexture() }, ...air },
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    })
    this.mesh = new THREE.Mesh(this.geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
    this.reset()
  }

  /** how much sun reaches a point past the hills, 0 to 1 */
  sunlit(x: number, y: number, z: number): number {
    const l = air.sunDir.value
    let open = 1
    for (const s of SHADE_STEPS) open = Math.min(open, (y + 1 + l.y * s - this.ground(x + l.x * s, z + l.z * s)) / (1 + s * 0.09) + 0.5)
    return Math.max(0, open)
  }

  add(p: Puff): void {
    let i = this.free.pop()
    // full: the oldest-looking of a few random ones makes room
    if (i === undefined) {
      let worst = -1
      for (let k = 0; k < 6; k++) {
        const j = (Math.random() * this.max) | 0, w = this.d[j * Puffs.W + 8] / this.d[j * Puffs.W + 9]
        if (w > worst) { worst = w; i = j }
      }
    }
    const c = p.c ?? GREY, f = p.tint ?? WHITE, soot = p.soot ?? 1
    this.d.set([
      p.x, p.y, p.z, p.vx ?? 0, p.vy ?? 0, p.vz ?? 0, p.s0, p.s1, -(p.wait ?? 0), p.life, p.heat ?? 0, p.cool ?? p.life, soot,
      c.r, c.g, c.b, p.op ?? 1, p.grav ?? 0, p.drag ?? 1.2, p.stretch ?? 0, p.rag ?? 1,
      Math.random() * 6.283, (Math.random() - 0.5) * 0.9, Math.random() * 7, this.ground(p.x, p.z), p.rise ?? 0.05, f.r, f.g, f.b, this.sunlit(p.x, p.y, p.z),
    ], i! * Puffs.W)
  }

  update(dt: number, camera: THREE.Camera): void {
    const { d, order, depth } = this, W = Puffs.W, e = camera.matrixWorldInverse.elements
    let n = 0
    for (let i = 0; i < this.max; i++) {
      const o = i * W
      if (d[o + 9] <= 0) continue
      const age = (d[o + 8] += dt)
      if (age >= d[o + 9]) { d[o + 9] = 0; this.free.push(i); continue }
      if (age < 0) continue
      const k = Math.exp(-dt * d[o + 18]), take = (1 - k) * Math.min(1, d[o + 18])
      d[o + 3] = d[o + 3] * k + this.wind.x * take
      d[o + 5] = d[o + 5] * k + this.wind.z * take
      d[o + 4] = d[o + 4] * k - d[o + 17] * dt
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt
      d[o + 21] += d[o + 22] * dt * (1 - age / d[o + 9])
      if (((i + (age * 60 | 0)) & 7) === 0) {
        d[o + 24] = this.ground(d[o], d[o + 2])
        d[o + 29] += (this.sunlit(d[o], d[o + 1], d[o + 2]) - d[o + 29]) * 0.4
      }
      order[n++] = i
      depth[i] = e[2] * d[o] + e[6] * d[o + 1] + e[10] * d[o + 2]
    }
    this.live = n
    const list = order.subarray(0, n)
    list.sort((a, b) => depth[a] - depth[b])
    const P = this.iPos.array, M = this.iMisc.array, C = this.iCol.array, V = this.iVel.array, K = this.iKind.array, T = this.iTint.array
    for (let j = 0; j < n; j++) {
      const o = list[j] * W, age = d[o + 8], a = age / d[o + 9], q = j * 4, st = d[o + 19]
      P[q] = d[o]; P[q + 1] = d[o + 1]; P[q + 2] = d[o + 2]
      // it bursts out quickly and then swells slowly
      P[q + 3] = d[o + 6] + (d[o + 7] - d[o + 6]) * (1 - (1 - a) ** 3)
      M[q] = a; M[q + 1] = d[o + 21]; M[q + 2] = d[o + 23]; M[q + 3] = d[o + 24]
      C[q] = d[o + 13]; C[q + 1] = d[o + 14]; C[q + 2] = d[o + 15]
      C[q + 3] = d[o + 16] * Math.min(1, age / d[o + 25] + 0.15, (1 - a) * 2.2)
      V[q] = d[o + 3] * st; V[q + 1] = d[o + 4] * st; V[q + 2] = d[o + 5] * st
      V[q + 3] = d[o + 10] * Math.max(0, 1 - age / d[o + 11])
      K[j * 2] = d[o + 12]; K[j * 2 + 1] = d[o + 20]
      T[q] = d[o + 26]; T[q + 1] = d[o + 27]; T[q + 2] = d[o + 28]; T[q + 3] = d[o + 29]
    }
    this.geo.instanceCount = n
    for (const at of [this.iPos, this.iMisc, this.iCol, this.iVel, this.iKind, this.iTint]) {
      at.clearUpdateRanges()
      if (n) { at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true }
    }
  }

  /**
   * A push of air from a point: every puff within `r` of it is sent outward along the ground, about `far` from where
   * it was, and thins away in well under a second. Something very large has just come down there.
   */
  gust(x: number, z: number, r: number, far: number): void {
    const d = this.d, W = Puffs.W
    for (let i = 0; i < this.max; i++) {
      const o = i * W
      if (d[o + 9] <= 0 || d[o + 8] < 0) continue
      let dx = d[o] - x, dz = d[o + 2] - z
      const m = Math.hypot(dx, dz)
      if (m > r) continue
      if (m < 0.3) { const a = Math.random() * 6.283; dx = Math.cos(a); dz = Math.sin(a) } else { dx /= m; dz /= m }
      // a puff slows by its own drag, so one that drags more is thrown harder to get as far
      const v = far * (0.7 + Math.random() * 0.6) * Math.max(0.6, d[o + 18])
      d[o + 3] += dx * v; d[o + 5] += dz * v; d[o + 4] = Math.min(d[o + 4], 1)
      d[o + 9] = Math.min(d[o + 9], d[o + 8] + 0.35 + Math.random() * 0.4)
    }
  }

  reset(): void {
    this.d.fill(0)
    this.free = Array.from({ length: this.max }, (_, i) => this.max - 1 - i)
    this.geo.instanceCount = 0
    this.live = 0
  }
}
