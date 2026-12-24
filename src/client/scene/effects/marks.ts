import * as THREE from 'three'
import { CELL, HALF } from '../../../shared/constants'
import { air, billowTexture, HEAT } from './puffs'

type Height = (x: number, z: number) => number

/** Draped meshes follow the land's own grid and its alternating diagonals, so they lie exactly on it. */
const SPAN = 46
const indexes = new Map<string, THREE.BufferAttribute>()
function gridIndex(w: number, odd: number): THREE.BufferAttribute {
  const key = `${w}/${odd}`
  let a = indexes.get(key)
  if (!a) {
    const out: number[] = [], n = w + 1
    for (let z = 0; z < w; z++) for (let x = 0; x < w; x++) {
      const i = z * n + x, b = i + 1, c = i + n, d = c + 1
      if ((x + z + odd) % 2 === 0) out.push(i, c, b, b, c, d)
      else out.push(i, c, d, i, d, b)
    }
    a = new THREE.BufferAttribute(new Uint16Array(out), 1)
    indexes.set(key, a)
  }
  return a
}

class Drape {
  geo = new THREE.BufferGeometry()
  x = 0; z = 0; r = 0
  private w = 1; private step = CELL; private x0 = 0; private z0 = 0
  private pos = new Float32Array((SPAN + 1) ** 2 * 3)
  constructor() {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
  }
  place(x: number, z: number, r: number, h: Height): void {
    this.x = x; this.z = z; this.r = r
    this.step = CELL * Math.max(1, Math.ceil((2 * r) / CELL / (SPAN - 1)))
    const gx = Math.floor((x - r + HALF) / this.step), gz = Math.floor((z - r + HALF) / this.step)
    this.x0 = gx * this.step - HALF; this.z0 = gz * this.step - HALF
    this.w = Math.min(SPAN, Math.ceil((2 * r) / this.step) + 1)
    this.geo.setIndex(gridIndex(this.w, Math.abs(gx + gz) % 2))
    this.follow(h, true)
  }
  /** lies down on the ground again if it has changed */
  follow(h: Height, all = false): void {
    const { pos, w, step } = this, n = w + 1, up = step > CELL ? 0.35 : 0
    let moved = all
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const i = (z * n + x) * 3, wx = this.x0 + x * step, wz = this.z0 + z * step, y = h(wx, wz) + up
      if (Math.abs(pos[i + 1] - y) > 0.01) moved = true
      pos[i] = wx; pos[i + 1] = y; pos[i + 2] = wz
    }
    if (moved) this.geo.attributes.position.needsUpdate = true
  }
}

const OVER = {
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
} as const

const AIR = /* glsl */ `uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 skyCol; uniform vec3 fogCol; uniform float fogDen; uniform float time; uniform sampler2D map;`
const EDGE = /* glsl */ `if (max(abs(vW.x), abs(vW.z)) > ${HALF.toFixed(1)}) discard;`

const scorchVertex = /* glsl */ `varying vec3 vW; varying float vD; void main() { vW = position; vec4 mv = viewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`
const scorchFragment = /* glsl */ `
  ${AIR} uniform vec3 at; uniform float heat; uniform float fade; uniform vec3 tint; varying vec3 vW; varying float vD;
  ${HEAT}
  void main() {
    ${EDGE}
    vec2 p = (vW.xz - at.xy) / at.z;
    float d = length(p);
    if (d > 1.0) discard;
    vec4 a = texture2D(map, vW.xz * 0.045 + at.xy * 0.13), b = texture2D(map, vW.xz * 0.16);
    // soot thrown outward in streaks
    float ang = atan(p.y, p.x) / 6.28318;
    float ray = texture2D(map, vec2(ang * 3.0 + at.x * 0.07, d * 0.18 + at.y * 0.05)).a;
    float edge = 0.56 + (a.r - 0.5) * 0.36 + (ray - 0.5) * 0.62;
    float mark = 1.0 - smoothstep(edge * 0.55, edge + 0.12, d);
    float alpha = mark * (0.70 + 0.22 * b.r) * fade;
    // coals along the rim, brightest in the cracks, each going out in its own time
    float rim = exp(-pow((d - edge * 0.72) / 0.13, 2.0)) + 0.35 * (1.0 - smoothstep(0.0, edge * 0.7, d));
    vec4 e = texture2D(map, vW.xz * 0.31 + a.gb * 0.2);
    float coal = smoothstep(0.52, 0.92, b.a * 0.45 + e.a * 0.42 + (1.0 - e.r) * 0.28);
    float t = heat * rim * (0.16 + 0.95 * coal) * (0.9 + 0.1 * sin(time * 7.0 + b.a * 30.0 + vW.x));
    vec3 glow = burn(t, tint) * smoothstep(0.05, 0.25, t) * 0.8;
    float f = exp(-fogDen * fogDen * vD * vD);
    vec3 soot = mix(vec3(0.030, 0.026, 0.024), vec3(0.075, 0.062, 0.052), b.r) * (sunCol * max(0.2, sunDir.y) + skyCol);
    gl_FragColor = vec4((mix(fogCol, soot, f) * alpha + glow * f) , alpha);
  }`

const waveVertex = /* glsl */ `
  uniform vec4 wave; uniform vec3 at; varying vec3 vW; varying float vD;
  void main() {
    vec3 p = position;
    float k = (length(p.xz - at.xy) - wave.x) / wave.y;
    p.y += wave.z * exp(-k * k);
    vW = p;
    vec4 mv = viewMatrix * vec4(p, 1.0); vD = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`
const waveFragment = /* glsl */ `
  // wave: front, width, lift, strength left. look: dust, glow, water
  ${AIR} uniform vec4 wave; uniform vec3 at; uniform vec3 look; uniform vec3 color; uniform vec3 tint; varying vec3 vW; varying float vD;
  ${HEAT}
  void main() {
    if (look.z < 0.5) { ${EDGE} }
    vec2 p = vW.xz - at.xy;
    float d = length(p);
    vec2 dir = p / max(d, 0.001);
    vec4 a = texture2D(map, vW.xz * 0.035 - dir * wave.x * 0.012), b = texture2D(map, vW.xz * 0.12);
    float k = (d - wave.x + (a.r - 0.5) * wave.y * 1.1) / wave.y;
    float band = exp(-k * k * (k > 0.0 ? 3.0 : 0.75));
    float grain = smoothstep(0.18, 0.8, a.r * 0.6 + b.r * 0.55);
    float dust = band * grain * look.x;
    // foam left behind the ring breaks into patches
    float lace = look.z * (1.0 - smoothstep(wave.x * 0.6, wave.x, d)) * smoothstep(0.55, 0.8, b.r * 0.6 + a.a * 0.55) * 0.75;
    float alpha = clamp(dust + lace, 0.0, 1.0) * wave.w;
    float lead = exp(-pow((d - wave.x) / (wave.y * 0.22), 2.0));
    // the raised side of a rolling swell catches the light or loses it
    float side = clamp(-k * exp(-k * k) * wave.z * dot(dir, sunDir.xz) * 1.3, -0.55, 0.9);
    // a swell also shades its own hollows
    float dip = 1.0 - clamp(wave.z * 0.16, 0.0, 0.45) * smoothstep(0.35, 1.3, abs(k));
    vec3 lit = color * dip * (0.72 + 0.4 * b.r) * (sunCol * at.z * max(0.25, sunDir.y) * (1.0 + side) + skyCol * 0.95);
    float f = exp(-fogDen * fogDen * vD * vD);
    vec3 glow = mix(vec3(1.0, 0.72, 0.42), tint, 0.6) * lead * look.y * wave.w * wave.w * 1.8;
    gl_FragColor = vec4(mix(fogCol, lit, f) * alpha + glow * f, alpha);
  }`

interface Scorch { mesh: THREE.Mesh; drape: Drape; mat: THREE.ShaderMaterial; age: number; heat: number; on: boolean; gone: boolean }
interface Wave { mesh: THREE.Mesh; drape: Drape; mat: THREE.ShaderMaterial; age: number; span: number; reach: number; lift: number; on: boolean; water: boolean; wide: number }

export interface WaveSpec { x: number; z: number; reach: number; span: number; delay?: number; lift?: number; dust: number; glow: number; color: THREE.Color; tint: THREE.Color; /** height of the sea, if it runs over water */ sea?: number; /** how much sun falls here */ sun?: number; /** width of the band */ wide?: number }

/** Everything that lies on the ground: scorch marks that stay for the round, rings that run outward, and the coals under a fire. */
export class Marks {
  group = new THREE.Group()
  private scorches: Scorch[] = []
  private waves: Wave[] = []
  private turn = 0; private settle = 0; private nextScorch = 0
  private bedGeo = new THREE.BufferGeometry()
  private bed: THREE.Mesh

  constructor(private ground: Height, low: boolean) {
    const map = { value: billowTexture() }
    for (let i = 0; i < (low ? 8 : 24); i++) {
      const drape = new Drape()
      const mat = new THREE.ShaderMaterial({ ...OVER, vertexShader: scorchVertex, fragmentShader: scorchFragment, uniforms: { map, ...air, at: { value: new THREE.Vector3() }, heat: { value: 0 }, fade: { value: 1 }, tint: { value: new THREE.Color() } } })
      this.scorches.push({ drape, mat, mesh: this.put(drape.geo, mat, 1), age: 0, heat: 0, on: false, gone: false })
    }
    for (let i = 0; i < (low ? 4 : 9); i++) {
      const drape = new Drape()
      const mat = new THREE.ShaderMaterial({ ...OVER, side: THREE.DoubleSide, vertexShader: waveVertex, fragmentShader: waveFragment, uniforms: { map, ...air, at: { value: new THREE.Vector3() }, wave: { value: new THREE.Vector4() }, look: { value: new THREE.Vector3() }, color: { value: new THREE.Color() }, tint: { value: new THREE.Color() } } })
      this.waves.push({ drape, mat, mesh: this.put(drape.geo, mat, 2), age: 0, span: 1, reach: 1, lift: 0, on: false, water: false, wide: 1 })
    }
    this.bed = this.put(this.bedGeo, new THREE.ShaderMaterial({
      ...OVER, uniforms: { map, ...air },
      vertexShader: /* glsl */ `attribute vec2 lit; varying vec2 vLit; varying vec3 vW; varying float vD; void main() { vLit = lit; vW = position; vec4 mv = viewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        ${AIR} varying vec2 vLit; varying vec3 vW; varying float vD;
        ${HEAT}
        void main() {
          // a cell catches when the fire has crawled as far as it
          float on = vLit.x * smoothstep(vLit.y, vLit.y + 0.7, time);
          vec4 a = texture2D(map, vW.xz * 0.05 + vec2(0.0, time * 0.02)), b = texture2D(map, vW.xz * 0.17 - vec2(time * 0.03, 0.0));
          float t = on * (0.25 + 0.75 * smoothstep(0.3, 0.9, a.a * 0.5 + b.r * 0.6)) * 0.86;
          float f = exp(-fogDen * fogDen * vD * vD), alpha = smoothstep(0.15, 0.6, on) * 0.85;
          gl_FragColor = vec4(heatColor(t) * smoothstep(0.1, 0.35, t) * f, alpha);
        }`,
    }), 1)
  }

  private put(geo: THREE.BufferGeometry, mat: THREE.Material, order: number): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat)
    m.frustumCulled = false
    m.visible = false
    m.renderOrder = order
    this.group.add(m)
    return m
  }

  scorch(x: number, z: number, r: number, heat: number, tint: THREE.Color): void {
    const s = this.scorches[this.nextScorch++ % this.scorches.length]
    s.on = s.mesh.visible = true
    s.gone = false
    s.age = 0; s.heat = heat
    s.drape.place(x, z, r, this.ground)
    s.mat.uniforms.at.value.set(x, z, r)
    s.mat.uniforms.tint.value.copy(tint)
    s.mat.uniforms.fade.value = 1
    this.settle = 3
  }

  /** fresh earth has covered the marks here */
  bury(x: number, z: number, r: number): void {
    for (const s of this.scorches) if (s.on && Math.hypot(s.drape.x - x, s.drape.z - z) < r * 0.8) s.gone = true
    this.settle = 3
  }

  wave(w: WaveSpec): void {
    const v = this.waves.find(k => !k.on) ?? this.waves.reduce((a, b) => (a.age / a.span > b.age / b.span ? a : b))
    v.on = true
    v.age = -(w.delay ?? 0); v.span = w.span; v.reach = w.reach; v.lift = w.lift ?? 0; v.water = w.sea !== undefined
    v.wide = w.wide ?? Math.max(1.6, w.reach * 0.13)
    const sea = w.sea
    v.drape.place(w.x, w.z, w.reach + v.wide * 2, sea === undefined ? this.ground : () => sea + 0.12)
    const u = v.mat.uniforms
    u.at.value.set(w.x, w.z, w.sun ?? 1)
    u.look.value.set(w.dust, w.glow, v.water ? 1 : 0)
    u.color.value.copy(w.color)
    u.tint.value.copy(w.tint)
    this.settle = 3
  }

  /** `cells`: burning points on the land's grid, each with the time it catches */
  fires(cells: { x: number; y: number; z: number; from: number }[]): void {
    this.bed.visible = cells.length > 0
    if (!cells.length) return
    const key = (x: number, z: number) => Math.round((x + HALF) / CELL) * 1000 + Math.round((z + HALF) / CELL)
    const lit = new Map(cells.map(c => [key(c.x, c.z), c.from]))
    const pos: number[] = [], on: number[] = [], done = new Set<number>()
    const corner = (x: number, z: number) => { const from = lit.get(key(x, z)); pos.push(x, this.ground(x, z), z); on.push(from === undefined ? 0 : 1, from ?? 0) }
    for (const c of cells) for (const [dx, dz] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
      const x = c.x + dx * CELL, z = c.z + dz * CELL, k = key(x, z)
      if (done.has(k) || x < -HALF || z < -HALF || x >= HALF || z >= HALF) continue
      done.add(k)
      const even = (Math.round((x + HALF) / CELL) + Math.round((z + HALF) / CELL)) % 2 === 0
      const A = [x, z], B = [x + CELL, z], C = [x, z + CELL], D = [x + CELL, z + CELL]
      for (const [px, pz] of even ? [A, C, B, B, C, D] : [A, C, D, A, D, B]) corner(px, pz)
    }
    this.bedGeo.dispose()
    this.bedGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    this.bedGeo.setAttribute('lit', new THREE.Float32BufferAttribute(on, 2))
  }

  update(dt: number): void {
    // the ground may move under a mark at any time: look at all of them just after a blast, and at one a frame otherwise
    if (this.settle > 0) {
      this.settle--
      for (const s of this.scorches) if (s.on) s.drape.follow(this.ground)
      for (const w of this.waves) if (w.on && !w.water) w.drape.follow(this.ground)
    } else {
      const s = this.scorches[this.turn++ % this.scorches.length]
      if (s.on) s.drape.follow(this.ground)
    }
    for (const s of this.scorches) {
      if (!s.on) continue
      s.age += dt
      const u = s.mat.uniforms
      u.heat.value = s.heat * (0.75 * Math.exp(-s.age / 1.3) + 0.42 * Math.exp(-s.age / 6))
      if (s.gone) {
        u.fade.value -= dt * 2
        u.heat.value *= u.fade.value
        if (u.fade.value <= 0) s.on = s.mesh.visible = false
      }
    }
    for (const w of this.waves) {
      if (!w.on) continue
      w.age += dt
      const k = w.age / w.span
      if (k >= 1) { w.on = w.mesh.visible = false; continue }
      w.mesh.visible = k > 0
      if (k > 0) w.mat.uniforms.wave.value.set(w.reach * (1 - (1 - k) ** 2.2), w.wide * (0.45 + k * 0.75), w.lift * (1 - k) ** 1.2, Math.min(1, (1 - k) ** 1.4 * 1.15))
    }
  }

  clear(): void {
    for (const s of this.scorches) s.on = s.mesh.visible = false
    for (const w of this.waves) w.on = w.mesh.visible = false
    this.bed.visible = false
  }
}
