import * as THREE from 'three'
import { HALF } from '../../shared/constants'
import type { ShellKind, Terrain, Vec3 } from '../../shared/types'
import { buildDebris, glowTexture, SHELL_COLOR } from './models'
import { WATER_Y, type Stage } from './stage'
import { puffTexture } from './textures'

const vertex = /* glsl */ `
  attribute vec4 misc; attribute vec3 tint;
  uniform float scale;
  varying float vAlpha; varying vec3 vTint; varying float vRot; varying float vLife;
  void main() {
    vAlpha = misc.y; vTint = tint; vRot = misc.z; vLife = misc.w;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = min(1024.0, misc.x * scale / max(1.0, -mv.z));
    gl_Position = projectionMatrix * mv;
  }`
const fragment = /* glsl */ `
  uniform sampler2D map; uniform float fire; uniform vec3 sunTint; uniform vec3 shadeTint;
  varying float vAlpha; varying vec3 vTint; varying float vRot; varying float vLife;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    vec4 t = texture2D(map, vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5);
    float a = t.a * vAlpha;
    if (a < 0.004) discard;
    if (fire > 0.5) {
      // white-hot core cooling through yellow and orange to a dull red
      vec3 ramp = mix(vec3(0.35, 0.03, 0.0), vec3(1.0, 0.3, 0.04), smoothstep(0.0, 0.45, vLife));
      ramp = mix(ramp, vec3(1.6, 1.0, 0.45), smoothstep(0.5, 1.0, vLife));
      gl_FragColor = vec4(ramp * vTint * t.rgb * a * 1.15, a);
    } else {
      // lit from above by the sun, shaded underneath, so smoke reads as a volume
      float lit = clamp(0.5 - p.y * 1.3 + (t.r - 0.8) * 1.2, 0.0, 1.0);
      gl_FragColor = vec4(vTint * mix(shadeTint, sunTint, lit), a);
    }
  }`

/** A fixed pool of textured billboards; old particles are overwritten when it is full. */
class Particles {
  points: THREE.Points
  mat: THREE.ShaderMaterial
  private pos: Float32Array; private tint: Float32Array; private misc: Float32Array
  private vel: Float32Array; private life: Float32Array; private span: Float32Array
  private s0: Float32Array; private s1: Float32Array; private grav: Float32Array; private peak: Float32Array; private spin: Float32Array; private drag: Float32Array
  private next = 0
  wind = { x: 0, z: 0 }

  constructor(private max: number, fire: boolean) {
    const f = (n: number) => new Float32Array(max * n)
    this.pos = f(3); this.tint = f(3); this.vel = f(3); this.misc = f(4)
    this.life = f(1); this.span = f(1); this.s0 = f(1); this.s1 = f(1); this.grav = f(1); this.peak = f(1); this.spin = f(1); this.drag = f(1)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3))
    g.setAttribute('misc', new THREE.BufferAttribute(this.misc, 4))
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      uniforms: { map: { value: puffTexture() }, scale: { value: 800 }, fire: { value: fire ? 1 : 0 }, sunTint: { value: new THREE.Color(1.25, 1.02, 0.8) }, shadeTint: { value: new THREE.Color(0.34, 0.36, 0.46) } },
      blending: fire ? THREE.CustomBlending : THREE.NormalBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    })
    this.points = new THREE.Points(g, this.mat)
    this.points.frustumCulled = false
    this.points.renderOrder = fire ? 5 : 4
  }

  /** size grows from s0 to s1 over the particle's life; `air` is how strongly it slows and follows the wind */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, s0: number, s1: number, life: number, grav: number, opacity = 1, air = 1.4): void {
    const i = this.next
    this.next = (i + 1) % this.max
    this.pos.set([x, y, z], i * 3)
    this.vel.set([vx, vy, vz], i * 3)
    this.tint.set([c.r, c.g, c.b], i * 3)
    this.s0[i] = s0; this.s1[i] = s1; this.life[i] = life; this.span[i] = life; this.grav[i] = grav; this.peak[i] = opacity; this.drag[i] = air
    this.spin[i] = (Math.random() - 0.5) * 1.6
    this.misc.set([s0, 0, Math.random() * 6.283, 1], i * 4)
  }

  update(dt: number): void {
    const { pos, vel, misc, life, span } = this
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue
      life[i] -= dt
      const m = i * 4
      if (life[i] <= 0) { misc[m] = 0; misc[m + 1] = 0; continue }
      const j = i * 3, air = this.drag[i], d = Math.exp(-dt * air), follow = (1 - d) * Math.min(1, air)
      vel[j] = vel[j] * d + this.wind.x * follow
      vel[j + 2] = vel[j + 2] * d + this.wind.z * follow
      vel[j + 1] = vel[j + 1] * d - this.grav[i] * dt
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt
      const k = life[i] / span[i], age = 1 - k
      misc[m] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - (1 - age) * (1 - age))
      misc[m + 1] = Math.min(1, age * 12, k * 2.2) * this.peak[i]
      misc[m + 2] += this.spin[i] * dt
      misc[m + 3] = k
    }
    const a = this.points.geometry.attributes
    a.position.needsUpdate = a.tint.needsUpdate = a.misc.needsUpdate = true
  }

  reset(): void { this.life.fill(0); this.misc.fill(0) }
}

interface Ring { mesh: THREE.Mesh; age: number; span: number; r: number }
interface Glow { sprite: THREE.Sprite; age: number; span: number; r: number }
interface Chunk { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; age: number; smoke: number }
interface Floater { sprite: THREE.Sprite; age: number }
interface Bubble { sprite: THREE.Sprite; anchor: THREE.Object3D; age: number }
const BUBBLE_SECS = 3
interface Vent { x: number; y: number; z: number; r: number; left: number; total: number }

export interface Effects {
  blast(pos: Vec3, r: number, kind: ShellKind): void
  /** a puff with no damage, e.g. a shell splitting in the air */
  pop(pos: Vec3, color: number): void
  /** called every frame for a shell in flight: its exhaust */
  spark(pos: THREE.Vector3, color: number): void
  muzzle(pos: Vec3, dir: Vec3): void
  debris(pos: Vec3, color: number): void
  /** a tree coming apart */
  splinter(x: number, y: number, z: number): void
  /** one wisp from something still burning: call it now and then */
  smoulder(x: number, y: number, z: number, flame: boolean): void
  /** floating text such as damage numbers */
  number(pos: Vec3, text: string, color: string): void
  /** a speech bubble that rides above `anchor` (a tank) for about three seconds; a new one replaces the old */
  bubble(anchor: THREE.Object3D, text: string): void
  setFires(cells: number[][], t: Terrain | null): void
  setWind(w: Vec3): void
  shakeFrom(pos: Vec3, r: number, camera: THREE.Camera): number
  update(dt: number): void
  clear(): void
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const col = new THREE.Color()
const WHITE = new THREE.Color(1, 1, 1)

export function createEffects(stage: Stage, ground: (x: number, z: number) => number): Effects {
  const scene = stage.scene
  const fire = new Particles(stage.low ? 1800 : 4500, true), smoke = new Particles(stage.low ? 1400 : 3500, false)
  scene.add(smoke.points, fire.points)
  const rings: Ring[] = [], glows: Glow[] = [], chunks: Chunk[] = [], floaters: Floater[] = [], vents: Vent[] = []
  // lights are kept in the scene at zero strength so adding a blast never recompiles shaders
  const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa060, 0, 200, 1.6); scene.add(l); return l })
  let nextLight = 0
  const ringGeo = new THREE.RingGeometry(0.7, 1, 64).rotateX(-Math.PI / 2)
  let fires: Vec3[] = []
  let wind: Vec3 = { x: 0, y: 0, z: 0 }
  const size = new THREE.Vector2()
  const bubbles: Bubble[] = []
  function dropBubble(i: number): void {
    const s = bubbles[i].sprite
    scene.remove(s); s.material.map?.dispose(); s.material.dispose()
    bubbles.splice(i, 1)
  }

  const TINT: Partial<Record<ShellKind, number>> = { quake: 0xb890ff, lance: 0x8ff5e6, sunfall: 0xfff4d8, skipper: 0xa8ffd9, roller: 0xbfe0ff, airburst: 0xe2c6ff }

  function fireball(p: Vec3, r: number, tint: THREE.Color, scale = 1): void {
    const n = Math.min(stage.low ? 60 : 150, Math.round(14 + r * 7 * scale))
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = Math.random(), d = Math.random() * r * 0.45
      const sp = rnd(0.3, 1) * r * 1.5
      fire.spawn(p.x + Math.cos(a) * d, p.y + up * r * 0.3, p.z + Math.sin(a) * d, Math.cos(a) * sp * (1 - up * 0.6), up * sp * 0.9 + r * 0.25, Math.sin(a) * sp * (1 - up * 0.6),
        tint, r * rnd(0.25, 0.5), r * rnd(0.7, 1.25), rnd(0.35, 0.9) + r * 0.012, -r * 0.35, rnd(0.55, 0.95), 2.6)
    }
  }
  function smokeCloud(p: Vec3, r: number, shade: number, n: number, rise = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * r * 0.6
      col.setScalar(shade * rnd(0.7, 1.15))
      smoke.spawn(p.x + Math.cos(a) * d, p.y + rnd(0.2, r * 0.4), p.z + Math.sin(a) * d, Math.cos(a) * rnd(0.5, r * 0.5), rnd(1.5, 4 + r * 0.35) * rise, Math.sin(a) * rnd(0.5, r * 0.5),
        col, r * rnd(0.3, 0.55), r * rnd(1.0, 1.9), rnd(2.2, 4.8), -0.6, rnd(0.45, 0.8), 0.9)
    }
  }
  function sparks(p: Vec3, r: number, tint: THREE.Color, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = rnd(0.2, 1), sp = rnd(0.5, 1) * (10 + r * 2.4)
      fire.spawn(p.x, p.y + 0.5, p.z, Math.cos(a) * sp * (1 - up * 0.5), up * sp, Math.sin(a) * sp * (1 - up * 0.5), tint, rnd(0.25, 0.6), 0.1, rnd(0.6, 1.8), 26, 1, 0.5)
    }
  }
  function dirt(p: Vec3, r: number, n: number, wet: boolean): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = rnd(0.45, 1), sp = rnd(0.4, 1) * (8 + r * 1.7)
      if (wet) col.setRGB(0.82, 0.9, 0.95).multiplyScalar(rnd(0.8, 1.1))
      else col.setRGB(0.3, 0.22, 0.14).multiplyScalar(rnd(0.6, 1.2))
      smoke.spawn(p.x + Math.cos(a) * r * 0.2, p.y + 0.3, p.z + Math.sin(a) * r * 0.2, Math.cos(a) * sp * (1 - up * 0.7), up * sp * (wet ? 1.5 : 1.1), Math.sin(a) * sp * (1 - up * 0.7),
        col, rnd(0.5, 1.3), rnd(1.5, 3.5) + r * 0.08, rnd(0.9, 2.0), 24, wet ? 0.75 : 0.95, 0.45)
    }
  }
  function ring(p: Vec3, r: number, color: number, span: number, opacity: number): void {
    const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }))
    mesh.position.set(p.x, p.y + 0.5, p.z)
    mesh.userData.peak = opacity
    scene.add(mesh)
    rings.push({ mesh, age: 0, span, r })
  }
  function glow(p: Vec3, r: number, color: number, span: number): void {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }))
    sprite.position.set(p.x, p.y + r * 0.2, p.z)
    scene.add(sprite)
    glows.push({ sprite, age: 0, span, r })
  }
  function light(p: Vec3, r: number, color: number): void {
    const l = lights[nextLight++ % lights.length]
    l.color.set(color)
    l.position.set(p.x, p.y + r * 0.6 + 2, p.z)
    l.intensity = 420 * r
    l.distance = r * 12 + 40
  }

  const fx: Effects = {
    blast(pos, r, kind) {
      const wet = pos.y < WATER_Y + 0.6 && ground(pos.x, pos.z) < WATER_Y + 0.4
      const tintHex = TINT[kind] ?? 0xffffff
      if (kind === 'mud') {
        dirt(pos, r, Math.round(40 + r * 5), false)
        smokeCloud(pos, r * 0.7, 0.42, 10, 0.4)
        ring(pos, r * 1.2, 0x6a5238, 0.5, 0.35)
        return
      }
      col.set(tintHex)
      const tint = col.clone()
      const big = kind === 'sunfall' || r >= 22
      glow(pos, r * (big ? 6 : 3.2), kind === 'sunfall' ? 0xfff0c8 : tintHex === 0xffffff ? 0xffb060 : tintHex, big ? 0.9 : 0.35)
      light(pos, r, tintHex === 0xffffff ? 0xffa050 : tintHex)
      if (wet) {
        dirt(pos, r, Math.round(60 + r * 6), true)
        smokeCloud(pos, r * 0.8, 1.5, 14, 0.5)
        ring({ x: pos.x, y: WATER_Y - 0.3, z: pos.z }, r * 2.4, 0xcfe8f0, 1.3, 0.5)
        fireball(pos, r * 0.6, tint, 0.4)
      } else {
        fireball(pos, r, tint)
        sparks(pos, r, tint.clone().lerp(WHITE, 0.3), Math.min(stage.low ? 50 : 140, Math.round(r * 7)))
        dirt(pos, r, Math.min(110, Math.round(20 + r * 5)), false)
        smokeCloud(pos, r, kind === 'ember' ? 0.16 : 0.3, Math.min(stage.low ? 16 : 40, Math.round(8 + r * 1.6)))
        ring(pos, r * 2.2, 0xffe2b0, 0.5 + r * 0.01, 0.55)
        if (r >= 7) vents.push({ x: pos.x, y: ground(pos.x, pos.z), z: pos.z, r, left: 3 + r * 0.22, total: 3 + r * 0.22 })
      }
      if (kind === 'quake') {
        for (let i = 1; i <= 3; i++) ring({ x: pos.x, y: pos.y + i * 0.2, z: pos.z }, r * (1.5 + i * 0.9), 0xb890ff, 0.6 + i * 0.3, 0.5)
        dirt(pos, r * 1.4, 90, false)
      }
      if (kind === 'sunfall') {
        // a rising column and cap
        for (let i = 0; i < 6; i++) fireball({ x: pos.x, y: pos.y + i * r * 0.28, z: pos.z }, r * (0.5 + (i === 5 ? 0.5 : 0)), tint, 0.35)
        smokeCloud({ x: pos.x, y: pos.y + r, z: pos.z }, r * 1.3, 0.38, 30, 2)
        ring(pos, r * 4, 0xfff0c8, 1.4, 0.7)
      }
      if (big) stage.flash(kind === 'sunfall' ? 0.85 : 0.35)
    },
    smoulder(x, y, z, flame) {
      smokeCloud({ x, y, z }, 0.9, 0.35, 1, 0.2)
      if (flame) { col.setRGB(1, 0.55, 0.18); fire.spawn(x + rnd(-0.5, 0.5), y, z + rnd(-0.5, 0.5), rnd(-0.4, 0.4), rnd(1.5, 3.5), rnd(-0.4, 0.4), col, rnd(0.6, 1.2), 0.5, rnd(0.4, 0.8), 0, 0.9, 1) }
    },
    pop(pos, color) {
      col.set(color).lerp(WHITE, 0.4)
      const tint = col.clone()
      glow(pos, 14, color, 0.25)
      fireball(pos, 2.4, tint, 0.8)
      sparks(pos, 3, tint, 30)
      smokeCloud(pos, 2.5, 0.75, 6, 0.3)
    },
    spark(pos, color) {
      col.set(color).lerp(WHITE, 0.35)
      fire.spawn(pos.x + rnd(-0.15, 0.15), pos.y + rnd(-0.15, 0.15), pos.z + rnd(-0.15, 0.15), rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), col, rnd(0.7, 1.1), 0.2, rnd(0.18, 0.42), 0, 0.9, 1)
      if (Math.random() < 0.55) {
        col.setScalar(rnd(0.75, 1.0))
        smoke.spawn(pos.x, pos.y, pos.z, rnd(-0.5, 0.5), rnd(-0.2, 0.8), rnd(-0.5, 0.5), col, 0.6, rnd(2.2, 3.6), rnd(1.4, 2.6), -0.2, 0.3, 0.8)
      }
    },
    muzzle(pos, dir) {
      col.setRGB(1, 0.9, 0.75)
      const tint = col.clone()
      glow(pos, 16, 0xffc070, 0.14)
      light(pos, 3, 0xffb060)
      for (let i = 0; i < 26; i++) {
        const s = rnd(8, 44)
        fire.spawn(pos.x, pos.y, pos.z, dir.x * s + rnd(-5, 5), dir.y * s + rnd(-5, 5), dir.z * s + rnd(-5, 5), tint, rnd(0.8, 1.6), rnd(2, 4.2), rnd(0.1, 0.3), 0, 0.9, 6)
      }
      for (let i = 0; i < 16; i++) {
        col.setScalar(rnd(0.6, 0.95))
        const s = rnd(3, 16)
        smoke.spawn(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z, dir.x * s + rnd(-3, 3), dir.y * s + rnd(-1, 3), dir.z * s + rnd(-3, 3), col, 1.2, rnd(4, 7.5), rnd(1.2, 2.6), -0.5, 0.42, 2.2)
      }
      // the blast kicks dust off the ground under the barrel
      const gy = ground(pos.x, pos.z)
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2
        col.setRGB(0.55, 0.47, 0.36).multiplyScalar(rnd(0.8, 1.15))
        smoke.spawn(pos.x - dir.x * 2 + Math.cos(a) * 2, gy + 0.4, pos.z - dir.z * 2 + Math.sin(a) * 2, Math.cos(a) * rnd(4, 11), rnd(0.5, 2), Math.sin(a) * rnd(4, 11), col, 1.2, rnd(4, 6.5), rnd(1, 2), 0, 0.3, 2.4)
      }
    },
    debris(pos, color) {
      for (const mesh of buildDebris(color)) {
        mesh.position.set(pos.x + rnd(-1.5, 1.5), pos.y + 1.5, pos.z + rnd(-1.5, 1.5))
        scene.add(mesh)
        chunks.push({ mesh, vel: new THREE.Vector3(rnd(-16, 16), rnd(14, 36), rnd(-16, 16)), spin: new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)), age: 0, smoke: rnd(1, 2.6) })
      }
      vents.push({ x: pos.x, y: pos.y, z: pos.z, r: 9, left: 9, total: 9 })
    },
    splinter(x, y, z) {
      for (let i = 0; i < 12; i++) {
        if (i % 3) col.setRGB(0.1, 0.24, 0.08).multiplyScalar(rnd(0.7, 1.3))
        else col.setRGB(0.26, 0.17, 0.09)
        smoke.spawn(x + rnd(-1, 1), y + rnd(-2, 2), z + rnd(-1, 1), rnd(-9, 9), rnd(4, 16), rnd(-9, 9), col, rnd(0.5, 1.1), rnd(0.8, 1.8), rnd(0.8, 1.7), 22, 0.95, 0.6)
      }
    },
    number(pos, text, color) {
      const c = document.createElement('canvas')
      c.width = 192; c.height = 64
      const g = c.getContext('2d')!
      g.font = "700 44px 'Big Shoulders Stencil', 'Big Shoulders Stencil Display', Impact, sans-serif"
      g.textAlign = 'center'
      g.lineWidth = 6
      g.strokeStyle = 'rgba(12,10,30,.9)'
      g.strokeText(text, 96, 46)
      g.fillStyle = color
      g.fillText(text, 96, 46)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }))
      sprite.scale.set(0.15, 0.05, 1)
      sprite.position.set(pos.x, pos.y + 8, pos.z)
      sprite.renderOrder = 11
      scene.add(sprite)
      floaters.push({ sprite, age: 0 })
    },
    bubble(anchor, text) {
      const old = bubbles.findIndex(b => b.anchor === anchor)
      if (old >= 0) dropBubble(old)
      const c = document.createElement('canvas')
      c.width = 128; c.height = 128
      const g = c.getContext('2d')!
      // a round speech bubble with a small tail, then the emoji in the middle of it
      g.fillStyle = 'rgba(250,248,255,.95)'
      g.strokeStyle = 'rgba(12,10,30,.9)'
      g.lineWidth = 5
      g.beginPath()
      g.arc(64, 54, 46, Math.PI * 0.62, Math.PI * 2.38)
      g.lineTo(64, 122)
      g.closePath()
      g.fill()
      g.stroke()
      g.font = "58px 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif"
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = '#1a1630'
      g.fillText(text, 64, 58)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }))
      sprite.center.set(0.5, 0)
      sprite.scale.set(0.075, 0.075, 1)
      sprite.renderOrder = 12
      scene.add(sprite)
      bubbles.push({ sprite, anchor, age: 0 })
    },
    setFires(cells, t) {
      fires = []
      if (!t) return
      for (const list of cells) for (const c of list) {
        const x = c % t.n, z = (c - x) / t.n
        fires.push({ x: -HALF + x * t.cell, y: t.h[c], z: -HALF + z * t.cell })
      }
    },
    setWind(w) { wind = w; smoke.wind.x = w.x * 1.6; smoke.wind.z = w.z * 1.6; fire.wind.x = w.x * 0.6; fire.wind.z = w.z * 0.6 },
    shakeFrom(pos, r, camera) {
      const d = camera.position.distanceTo(new THREE.Vector3(pos.x, pos.y, pos.z))
      return Math.min(2.5, (r * 9) / Math.max(20, d))
    },
    update(dt) {
      stage.renderer.getDrawingBufferSize(size)
      const scale = size.y / (2 * Math.tan((stage.camera.fov * Math.PI) / 360))
      fire.mat.uniforms.scale.value = smoke.mat.uniforms.scale.value = scale
      fire.update(dt)
      smoke.update(dt)
      for (const l of lights) l.intensity *= Math.exp(-dt * 7)
      for (let i = rings.length - 1; i >= 0; i--) {
        const f = rings[i]
        f.age += dt
        const k = f.age / f.span, m = f.mesh.material as THREE.MeshBasicMaterial
        if (k >= 1) { scene.remove(f.mesh); m.dispose(); rings.splice(i, 1); continue }
        f.mesh.scale.setScalar(Math.max(0.01, f.r * (1 - (1 - k) ** 3)))
        m.opacity = (1 - k) ** 2 * (f.mesh.userData.peak as number)
      }
      for (let i = glows.length - 1; i >= 0; i--) {
        const f = glows[i]
        f.age += dt
        const k = f.age / f.span
        if (k >= 1) { scene.remove(f.sprite); f.sprite.material.dispose(); glows.splice(i, 1); continue }
        f.sprite.scale.setScalar(f.r * (0.5 + k * 0.6))
        f.sprite.material.opacity = (1 - k) ** 2
      }
      for (let i = vents.length - 1; i >= 0; i--) {
        // a crater keeps smoking for a few seconds after the blast
        const v = vents[i]
        v.left -= dt
        if (v.left <= 0) { vents.splice(i, 1); continue }
        const k = v.left / v.total
        if (Math.random() < dt * (4 + v.r * 0.5) * k) {
          col.setScalar(rnd(0.16, 0.4))
          smoke.spawn(v.x + rnd(-1, 1) * v.r * 0.3, v.y + 0.5, v.z + rnd(-1, 1) * v.r * 0.3, rnd(-0.6, 0.6), rnd(2.5, 5.5), rnd(-0.6, 0.6), col, v.r * 0.22, v.r * rnd(0.7, 1.2), rnd(3, 5.5), -0.5, 0.5 * k + 0.15, 0.6)
        }
        if (k > 0.5 && Math.random() < dt * 10) {
          fire.spawn(v.x + rnd(-1, 1) * v.r * 0.25, v.y + 0.3, v.z + rnd(-1, 1) * v.r * 0.25, 0, rnd(2, 5), 0, WHITE, v.r * 0.12, v.r * 0.3, rnd(0.3, 0.7), -2, 0.6)
        }
      }
      for (let i = chunks.length - 1; i >= 0; i--) {
        const c = chunks[i]
        c.age += dt
        c.vel.y -= 30 * dt
        c.mesh.position.addScaledVector(c.vel, dt)
        c.mesh.rotation.x += c.spin.x * dt; c.mesh.rotation.y += c.spin.y * dt; c.mesh.rotation.z += c.spin.z * dt
        const p = c.mesh.position
        if (c.age < c.smoke && Math.random() < dt * 30) {
          col.setScalar(rnd(0.12, 0.3))
          smoke.spawn(p.x, p.y, p.z, 0, 1, 0, col, 0.7, rnd(2, 3.5), rnd(1, 2), -0.3, 0.5, 1)
          if (Math.random() < 0.5) fire.spawn(p.x, p.y, p.z, 0, 0.5, 0, WHITE, 0.6, 1.2, 0.25, 0, 0.7)
        }
        const floor = Math.max(ground(p.x, p.z), WATER_Y - 1.5) + 0.2
        if (p.y < floor) {
          p.y = floor
          c.vel.set(c.vel.x * 0.4, -c.vel.y * 0.3, c.vel.z * 0.4)
          c.spin.multiplyScalar(0.5)
        }
        if (c.age > 7) c.mesh.scale.multiplyScalar(Math.exp(-dt * 3))
        if (c.age > 9) { scene.remove(c.mesh); c.mesh.geometry.dispose(); chunks.splice(i, 1) }
      }
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i]
        f.age += dt
        f.sprite.position.y += dt * 4
        f.sprite.material.opacity = Math.min(1, (1.6 - f.age) * 2)
        if (f.age > 1.6) { scene.remove(f.sprite); f.sprite.material.map?.dispose(); f.sprite.material.dispose(); floaters.splice(i, 1) }
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]
        b.age += dt
        // the tank it belongs to has been taken out of the scene
        if (b.age > BUBBLE_SECS || !b.anchor.parent) { dropBubble(i); continue }
        b.anchor.getWorldPosition(b.sprite.position)
        b.sprite.position.y += 7 + Math.min(1, b.age * 4) * 1.5
        b.sprite.material.opacity = Math.min(1, b.age * 6, (BUBBLE_SECS - b.age) * 2.5)
      }
      if (fires.length) {
        const count = Math.min(30, Math.ceil(fires.length * dt * 7))
        for (let i = 0; i < count; i++) {
          const f = fires[(Math.random() * fires.length) | 0]
          fire.spawn(f.x + rnd(-1, 1), f.y + 0.4, f.z + rnd(-1, 1), rnd(-0.5, 0.5), rnd(2.5, 6.5), rnd(-0.5, 0.5), WHITE, rnd(1.4, 2.2), rnd(0.5, 1.2), rnd(0.45, 1.0), -2.5, 0.75)
          if (Math.random() < 0.12) {
            col.setScalar(rnd(0.1, 0.24))
            smoke.spawn(f.x, f.y + 2.5, f.z, rnd(-0.4, 0.4), rnd(3, 5), rnd(-0.4, 0.4), col, 1.5, rnd(5, 8), rnd(3, 5), -0.4, 0.4, 0.6)
          }
        }
      }
      const force = Math.hypot(wind.x, wind.z)
      if (force > 0.3 && Math.random() < dt * force * 4) {
        // dust carried on the wind, so its direction can be read from the land itself
        col.setRGB(0.85, 0.78, 0.66)
        const x = rnd(-HALF, HALF), z = rnd(-HALF, HALF)
        smoke.spawn(x, ground(x, z) + rnd(1, 9), z, wind.x * 5, 0.3, wind.z * 5, col, 1.5, rnd(5, 9), rnd(2.5, 4.5), 0, 0.16, 0.3)
      }
    },
    clear() {
      for (const c of chunks) { scene.remove(c.mesh); c.mesh.geometry.dispose() }
      chunks.length = 0
      while (bubbles.length) dropBubble(0)
      vents.length = 0
      fires = []
      fire.reset()
      smoke.reset()
    },
  }
  return fx
}

export { SHELL_COLOR }
