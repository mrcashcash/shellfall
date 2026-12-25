import { DEBRIS_SETTLE, debrisFate } from './show/beat'
import * as THREE from 'three'
import { HALF } from '../../shared/constants'
import type { ShellKind, Terrain, Vec3 } from '../../shared/types'
import { buildDebris, glowTexture, SHELL_COLOR } from './models'
import { blastWith, rnd, soil, type BlastKit } from './effects/blast'
import { Clods, Embers } from './effects/grit'
import { Marks } from './effects/marks'
import { air, Puffs } from './effects/puffs'
import { WATER_Y, type Stage } from './stage'

interface Glow { sprite: THREE.Sprite; age: number; span: number; r: number; soft: boolean }
interface Beam { mesh: THREE.Mesh; age: number }
interface Chunk { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; age: number; smoke: number }
interface Floater { sprite: THREE.Sprite; age: number; x: number; z: number }
interface Bubble { sprite: THREE.Sprite; anchor: THREE.Object3D; age: number }
const BUBBLE_SECS = 3
interface Vent { x: number; z: number; r: number; left: number; total: number; dark: number; next: number }
interface Fire { x: number; y: number; z: number; from: number }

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
  /** a breath of engine exhaust; `hard` when the engine is working */
  exhaust(x: number, y: number, z: number, hard: boolean): void
  /** leaves shaken out of a tree's crown, to drift down on the wind */
  leaves(x: number, y: number, z: number): void
  /** one wisp from something still burning: call it now and then */
  smoulder(x: number, y: number, z: number, flame: boolean): void
  /** floating text such as damage numbers */
  number(pos: Vec3, text: string, color: string): void
  /** a speech bubble that rides above `anchor` (a tank) for about three seconds; a new one replaces the old */
  bubble(anchor: THREE.Object3D, text: string): void
  setFires(cells: number[][], t: Terrain | null): void
  setWind(w: Vec3): void
  /** a push of air from a point: smoke and dust within `r` of it are blown outward and thin away. Pictures only */
  gust(pos: Vec3, r: number): void
  shakeFrom(pos: Vec3, r: number, camera: THREE.Camera): number
  update(dt: number): void
  clear(): void
}

const col = new THREE.Color()
const WHITE = new THREE.Color(1, 1, 1)

let starTex: THREE.Texture | null = null
/** A hot point with a few uneven rays: the first instant of a blast. */
function starTexture(): THREE.Texture {
  if (starTex) return starTex
  const size = 256, c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')!, m = size / 2
  g.globalCompositeOperation = 'lighter'
  g.translate(m, m)
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + Math.sin(i * 7.3) * 0.14, len = m * (0.42 + 0.55 * Math.abs(Math.sin(i * 12.9 + 1.7))), w = 0.028 + 0.035 * Math.abs(Math.sin(i * 4.1))
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, len)
    grad.addColorStop(0, 'rgba(255,255,255,.75)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(Math.cos(a - w) * len, Math.sin(a - w) * len)
    g.lineTo(Math.cos(a + w) * len, Math.sin(a + w) * len)
    g.fill()
  }
  const core = g.createRadialGradient(0, 0, 0, 0, 0, m * 0.5)
  core.addColorStop(0, 'rgba(255,255,255,1)')
  core.addColorStop(0.45, 'rgba(255,255,255,.85)')
  core.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = core
  g.fillRect(-m, -m, size, size)
  starTex = new THREE.CanvasTexture(c)
  return starTex
}

export function createEffects(stage: Stage, ground: (x: number, z: number) => number): Effects {
  const scene = stage.scene, low = stage.low
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  // the sea can rise late in a round; its mesh is the one truth about where it stands
  let water: THREE.Object3D | null = null
  const sea = () => {
    water ??= scene.children.find(o => ((o as THREE.Mesh).geometry as THREE.PlaneGeometry | undefined)?.parameters?.width === 8000) ?? null
    return water ? water.position.y : WATER_Y
  }
  const sun = () => scene.children.find(o => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight | undefined

  const puffs = new Puffs(low ? 420 : 1000, ground), embers = new Embers(low ? 260 : 800, (x, z) => Math.max(ground(x, z), sea()))
  const clods = new Clods(low ? 90 : 260, ground, (p, age) => {
    if (Math.random() < 0.55) puffs.add({ x: p.x, y: p.y, z: p.z, vy: 0.6, s0: 0.35, s1: rnd(0.8, 1.5), life: rnd(0.8, 1.7), heat: 1.05 - age * 0.5, cool: 0.3, soot: 0.85, c: col.setScalar(rnd(0.06, 0.14)), op: 0.75, grav: -0.5 })
  })
  const marks = new Marks(ground, low)
  scene.add(marks.group, clods.mesh, puffs.mesh, embers.mesh)
  const glows: Glow[] = [], beams: Beam[] = [], chunks: Chunk[] = [], floaters: Floater[] = [], vents: Vent[] = []
  let later: { at: number; fn: () => void }[] = []
  // lights are kept in the scene at zero strength so adding a blast never recompiles shaders
  const lights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa060, 0, 200, 1.6); scene.add(l); return { l, flash: 0, fire: 0, linger: 1 } })
  let nextLight = 0, clock = 0
  let fires: Fire[] = []
  const known = new Map<number, number>()
  let wind: Vec3 = { x: 0, y: 0, z: 0 }
  let lastBlast = { x: 0, z: 0, at: -10 }
  const trail = { a: new THREE.Vector3(), b: new THREE.Vector3(), at: -10 }
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0)
  const bubbles: Bubble[] = []
  function dropBubble(i: number): void {
    const s = bubbles[i].sprite
    scene.remove(s); s.material.map?.dispose(); s.material.dispose()
    bubbles.splice(i, 1)
  }

  function flash(p: Vec3, r: number, color: number, span: number): void {
    const add = (map: THREE.Texture, gain: number, size: number, life: number, soft: boolean) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: new THREE.Color(color).multiplyScalar(gain), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: soft, transparent: true, fog: false, rotation: Math.random() * 6.28 }))
      sprite.position.set(p.x, p.y + r * 0.12, p.z)
      sprite.renderOrder = 7
      scene.add(sprite)
      glows.push({ sprite, age: 0, span: life, r: size, soft })
    }
    add(starTexture(), 5, r * 2.1, span, false)
    add(glowTexture(), 0.55, r * 3, span * 2.6, true)
  }
  function light(p: Vec3, r: number, color: number, power: number, linger: number): void {
    const s = lights[nextLight++ % lights.length]
    s.l.color.set(color)
    s.l.position.set(p.x, p.y + r * 0.7 + 2.5, p.z)
    s.flash = 190 * r * power
    s.fire = 62 * r * power
    s.linger = linger
    s.l.intensity = s.flash + s.fire
    s.l.distance = r * 9 + 45
  }
  const kit: BlastKit = {
    puffs, embers, clods, marks, ground, sea, low, flash, light,
    veil: k => { if (!still.matches) stage.flash(k) },
    beam(p, dir, length, width, color) {
      const c = new THREE.Color(color).lerp(WHITE, 0.55)
      const mesh = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: c.multiplyScalar(6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      mesh.position.set(p.x, p.y, p.z)
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dir.x, dir.y, dir.z).normalize())
      mesh.scale.set(width, length, width)
      mesh.userData.w = width
      mesh.renderOrder = 7
      scene.add(mesh)
      beams.push({ mesh, age: 0 })
    },
    heading(p) {
      if (clock - trail.at > 0.4 || trail.b.distanceTo(p as THREE.Vector3) > 14) return null
      const d = trail.b.clone().sub(trail.a)
      return d.lengthSq() > 1e-4 ? d.normalize() : null
    },
    after(seconds, fn) { later.push({ at: clock + seconds, fn }) },
    column(p, r, seconds, dark) { vents.push({ x: p.x, z: p.z, r, left: seconds, total: seconds, dark, next: 0.25 }) },
  }

  const fx: Effects = {
    blast(pos, r, kind) {
      blastWith(kit, pos, r, kind)
      if (!still.matches) stage.shock(pos, r)
      lastBlast = { x: pos.x, z: pos.z, at: clock }
    },
    exhaust(x, y, z, hard) {
      if (low && Math.random() < 0.5) return
      puffs.add({ x, y, z, vx: rnd(-0.4, 0.4), vy: rnd(0.8, hard ? 2.6 : 1.5), vz: rnd(-0.4, 0.4), s0: 0.2, s1: rnd(0.8, hard ? 1.9 : 1.2), life: rnd(0.9, hard ? 2.2 : 1.5), c: col.setScalar(hard ? rnd(0.1, 0.2) : rnd(0.28, 0.4)), op: hard ? 0.34 : 0.16, grav: -0.3, drag: 1.1, rise: 0.2 })
    },
    smoulder(x, y, z, flame) {
      puffs.add({ x, y, z, vx: rnd(-0.3, 0.3), vy: rnd(1.6, 3), vz: rnd(-0.3, 0.3), s0: 0.35, s1: rnd(1.2, 2.1), life: rnd(2, 3.8), c: col.setScalar(rnd(0.05, 0.13)), op: 0.6, grav: -0.35, drag: 0.6, rise: 0.3 })
      if (flame) puffs.add({ x: x + rnd(-0.4, 0.4), y: y - 0.2, z: z + rnd(-0.4, 0.4), vy: rnd(2, 4), s0: 0.7, s1: 0.45, life: rnd(0.5, 0.85), heat: 1.05, cool: 1.1, soot: 0, grav: -1, stretch: 0.22 })
    },
    pop(pos, color) {
      const tint = new THREE.Color(color).lerp(WHITE, 0.15)
      flash(pos, 3.4, color, 0.12)
      for (let i = 0; i < (low ? 5 : 10); i++) {
        const a = Math.random() * 6.283, e = rnd(-0.6, 1), s = rnd(4, 11)
        puffs.add({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * s, vy: e * s, vz: Math.sin(a) * s, s0: 0.5, s1: rnd(1.2, 2.2), life: rnd(0.7, 1.5), heat: 1.1, cool: rnd(0.25, 0.45), soot: 0.7, c: col.setScalar(rnd(0.4, 0.6)), tint, op: 0.7, drag: 2.6 })
      }
      for (let i = 0; i < (low ? 12 : 30); i++) {
        const a = Math.random() * 6.283, s = rnd(6, 20)
        embers.add(pos.x, pos.y, pos.z, Math.cos(a) * s, rnd(-6, 16), Math.sin(a) * s, rnd(0.08, 0.15), rnd(0.4, 1.2), tint)
      }
    },
    spark(pos, color) {
      // where the shell is heading, for blasts that care
      if (trail.b.distanceToSquared(pos) > 0.01) { if (trail.b.distanceTo(pos) < 14) trail.a.copy(trail.b); else trail.a.copy(pos); trail.b.copy(pos) }
      trail.at = clock
      col.set(color)
      embers.add(pos.x + rnd(-0.12, 0.12), pos.y + rnd(-0.12, 0.12), pos.z + rnd(-0.12, 0.12), rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(0.22, 0.36), rnd(0.2, 0.45), col, 0.95, 3, 1)
      if (Math.random() < 0.55) puffs.add({ x: pos.x, y: pos.y, z: pos.z, vx: rnd(-0.4, 0.4), vy: rnd(-0.1, 0.6), vz: rnd(-0.4, 0.4), s0: 0.28, s1: rnd(0.9, 1.6), life: rnd(1.3, 2.4), c: col.setScalar(rnd(0.5, 0.7)), op: 0.4, grav: -0.15, drag: 0.8, rise: 0.12 })
    },
    muzzle(pos, dir) {
      flash(pos, 3, 0xffd9a0, 0.09)
      light(pos, 3.2, 0xffb060, 1, 0.2)
      const n = low ? 0.5 : 1
      for (let i = 0; i < 12 * n; i++) {
        const s = rnd(6, 46)
        puffs.add({ x: pos.x, y: pos.y, z: pos.z, vx: dir.x * s + rnd(-3, 3), vy: dir.y * s + rnd(-3, 3), vz: dir.z * s + rnd(-3, 3), s0: 0.4, s1: rnd(0.9, 1.7), life: rnd(0.22, 0.5), heat: 1.25, cool: rnd(0.2, 0.42), soot: 0.3, drag: 6, stretch: 0.03 })
      }
      for (let i = 0; i < 12 * n; i++) {
        const s = rnd(3, 19)
        puffs.add({ x: pos.x + dir.x, y: pos.y + dir.y, z: pos.z + dir.z, vx: dir.x * s + rnd(-2.5, 2.5), vy: dir.y * s + rnd(-1, 2.5), vz: dir.z * s + rnd(-2.5, 2.5), s0: 0.5, s1: rnd(1.7, 3), life: rnd(1.1, 2.4), heat: 0.55, cool: 0.25, c: col.setScalar(rnd(0.35, 0.55)), op: 0.62, grav: -0.5, drag: 2.2 })
      }
      for (let i = 0; i < 16 * n; i++) { const s = rnd(14, 40); embers.add(pos.x, pos.y, pos.z, dir.x * s + rnd(-6, 6), dir.y * s + rnd(-6, 6), dir.z * s + rnd(-6, 6), rnd(0.06, 0.11), rnd(0.2, 0.6), WHITE) }
      // the blast kicks dust off the ground under the barrel
      const gy = ground(pos.x, pos.z)
      if (gy > sea()) for (let i = 0; i < 12 * n; i++) {
        const a = Math.random() * Math.PI * 2, s = rnd(4, 12)
        puffs.add({ x: pos.x - dir.x * 2 + Math.cos(a) * 1.5, y: gy + 0.3, z: pos.z - dir.z * 2 + Math.sin(a) * 1.5, vx: Math.cos(a) * s, vy: rnd(0.4, 1.8), vz: Math.sin(a) * s, s0: 0.6, s1: rnd(1.7, 2.8), life: rnd(0.9, 2), c: soil(gy, col).lerp(WHITE, 0.25), op: 0.4, drag: 2.4 })
      }
    },
    debris(pos, color) {
      for (const mesh of buildDebris(color)) {
        mesh.position.set(pos.x + rnd(-1.5, 1.5), pos.y + 1.5, pos.z + rnd(-1.5, 1.5))
        scene.add(mesh)
        chunks.push({ mesh, vel: new THREE.Vector3(rnd(-16, 16), rnd(14, 36), rnd(-16, 16)), spin: new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)), age: 0, smoke: rnd(1, 2.6) })
      }
      vents.push({ x: pos.x, z: pos.z, r: 7, left: 9, total: 9, dark: 0.05, next: 0.2 })
    },
    splinter(x, y, z) {
      for (let i = 0; i < (low ? 6 : 12); i++) {
        if (i % 3) col.setRGB(0.06, 0.13, 0.04).multiplyScalar(rnd(0.7, 1.3))
        else col.setRGB(0.16, 0.1, 0.05)
        puffs.add({ x: x + rnd(-1, 1), y: y + rnd(-2, 2), z: z + rnd(-1, 1), vx: rnd(-9, 9), vy: rnd(4, 16), vz: rnd(-9, 9), s0: 0.3, s1: rnd(0.4, 0.9), life: rnd(0.8, 1.7), c: col, op: 0.95, grav: 22, drag: 0.6, stretch: 0.04, rag: 1.5 })
      }
    },
    leaves(x, y, z) {
      for (let i = 0; i < (low ? 4 : 9); i++) {
        col.setRGB(0.07, 0.14, 0.04).multiplyScalar(rnd(0.7, 1.4))
        puffs.add({ x: x + rnd(-1.6, 1.6), y: y + rnd(-2.5, 1), z: z + rnd(-1.6, 1.6), vx: rnd(-2.5, 2.5), vy: rnd(-0.5, 2.5), vz: rnd(-2.5, 2.5), s0: 0.16, s1: rnd(0.16, 0.26), life: rnd(1.8, 3.6), c: col, op: 0.95, grav: 3.2, drag: 1.6, stretch: 0.02, rag: 1.5 })
      }
    },
    number(pos, text, color) {
      const font = "700 44px 'Big Shoulders Stencil', 'Big Shoulders Stencil Display', Impact, sans-serif"
      const c = document.createElement('canvas')
      const g = c.getContext('2d')!
      g.font = font
      // wide enough for the words: a damage number fits 192, "Direct hit +$150" does not
      const w = Math.max(192, Math.ceil(g.measureText(text).width) + 24)
      c.width = w; c.height = 64
      g.font = font
      g.textAlign = 'center'
      g.lineWidth = 6
      g.strokeStyle = 'rgba(12,10,30,.9)'
      g.strokeText(text, w / 2, 46)
      g.fillStyle = color
      g.fillText(text, w / 2, 46)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }))
      sprite.scale.set(0.15 * w / 192, 0.05, 1)
      sprite.position.set(pos.x, pos.y + 8, pos.z)
      // drawn above the name tag that sits at the same height, and above any number that rose from the same tank a moment ago
      const under = floaters.filter(f => f.age < 0.5 && Math.abs(f.x - pos.x) < 4 && Math.abs(f.z - pos.z) < 4).length
      sprite.center.set(0.5, -0.7 - under * 1.05)
      sprite.renderOrder = 11
      scene.add(sprite)
      floaters.push({ sprite, age: 0, x: pos.x, z: pos.z })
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
      if (!t) { known.clear(); marks.fires([]); return }
      const now = new Set<number>(), fresh = clock - lastBlast.at < 0.6
      for (const list of cells) for (const c of list) {
        if (now.has(c)) continue
        now.add(c)
        const gx = c % t.n, x = -HALF + gx * t.cell, z = -HALF + ((c - gx) / t.n) * t.cell
        // new fire crawls out from where the shell burst; fire that was already there simply burns
        if (!known.has(c)) known.set(c, fresh ? clock + Math.hypot(x - lastBlast.x, z - lastBlast.z) / 17 : -9)
        fires.push({ x, y: t.h[c], z, from: known.get(c)! })
      }
      for (const c of [...known.keys()]) if (!now.has(c)) known.delete(c)
      marks.fires(fires)
    },
    setWind(w) { wind = w; puffs.wind.x = w.x * 1.6; puffs.wind.z = w.z * 1.6; embers.wind.x = w.x * 1.2; embers.wind.z = w.z * 1.2 },
    gust(pos, r) { puffs.gust(pos.x, pos.z, r, r * 0.9) },
    shakeFrom(pos, r, camera) {
      if (still.matches) return 0
      const d = camera.position.distanceTo(new THREE.Vector3(pos.x, pos.y, pos.z))
      return Math.min(2.5, (r * 9) / Math.max(20, d))
    },
    update(dt) {
      clock += dt
      air.time.value = clock
      const star = sun(), fog = scene.fog as THREE.FogExp2
      if (star) {
        air.sunDir.value.copy(star.position).normalize()
        air.sunCol.value.copy(star.color).multiplyScalar(star.intensity * 0.36)
      }
      air.fogCol.value.copy(fog.color)
      {
        // shade is lit by the whole sky, which is less coloured than the haze at its foot
        const f = fog.color, grey = f.r * 0.3 + f.g * 0.55 + f.b * 0.15
        air.skyCol.value.setRGB(f.r + (grey * 0.96 - f.r) * 0.7, f.g + (grey - f.g) * 0.7, f.b + (grey * 1.1 - f.b) * 0.7).multiplyScalar(1.15)
      }
      air.fogDen.value = fog.density
      if (later.length) {
        const due = later.filter(l => l.at <= clock)
        if (due.length) { later = later.filter(l => l.at > clock); for (const l of due) l.fn() }
      }
      for (const s of lights) {
        s.flash *= Math.exp(-dt * 13)
        s.fire *= Math.exp(-dt * 2.6 / Math.max(0.2, s.linger))
        s.l.intensity = s.flash + s.fire * (0.85 + 0.15 * Math.sin(clock * 37 + s.l.id))
        if (s.l.intensity < 1) s.l.intensity = 0
      }
      for (let i = glows.length - 1; i >= 0; i--) {
        const f = glows[i]
        f.age += dt
        const k = f.age / f.span
        if (k >= 1) { scene.remove(f.sprite); f.sprite.material.dispose(); glows.splice(i, 1); continue }
        f.sprite.scale.setScalar(f.r * (f.soft ? 0.7 + k * 0.5 : 0.75 + k * 0.45))
        f.sprite.material.opacity = f.soft ? (1 - k) ** 2 : 1 - k * k
      }
      for (let i = beams.length - 1; i >= 0; i--) {
        const f = beams[i], k = (f.age += dt) / 0.34, m = f.mesh.material as THREE.MeshBasicMaterial
        if (k >= 1) { scene.remove(f.mesh); m.dispose(); beams.splice(i, 1); continue }
        f.mesh.scale.x = f.mesh.scale.z = (f.mesh.userData.w as number) * (1 - k) ** 1.5
        m.opacity = 1 - k
      }
      for (let i = vents.length - 1; i >= 0; i--) {
        // the crater goes on smoking: a column that climbs, leans with the wind and thins out
        const v = vents[i]
        v.left -= dt
        if (v.left <= 0) { vents.splice(i, 1); continue }
        const k = v.left / v.total, y = ground(v.x, v.z)
        if (y < sea()) { vents.splice(i, 1); continue }
        v.next -= dt
        if (v.next <= 0) {
          v.next = rnd(0.1, 0.17) / (0.45 + k * 0.55) * (low ? 1.8 : 1)
          const w = v.r * 0.16
          puffs.add({ x: v.x + rnd(-w, w), y: y + v.r * 0.08, z: v.z + rnd(-w, w), vx: rnd(-0.5, 0.5), vy: (4.5 + v.r * 0.35) * rnd(0.8, 1.2), vz: rnd(-0.5, 0.5), s0: v.r * 0.12, s1: v.r * rnd(0.36, 0.56), life: rnd(3.6, 5.6), heat: 0.75 * k, cool: 0.8, c: col.setScalar(v.dark * rnd(0.7, 1.5)), op: 0.35 + 0.5 * k, grav: -0.15, drag: 0.32, rise: 0.25 })
          if (k > 0.4) for (let j = 0; j < 2; j++) { const u = v.r * 0.34, x = v.x + rnd(-u, u), z = v.z + rnd(-u, u); puffs.add({ x, y: ground(x, z), z, vy: rnd(1.6, 3.8), s0: v.r * rnd(0.05, 0.1), s1: v.r * 0.05, life: rnd(0.4, 0.9), heat: 1, cool: 1.1, soot: 0, grav: -1.5, stretch: 0.24, rise: 0.12, rag: 1.15 }) }
        }
      }
      for (let i = chunks.length - 1; i >= 0; i--) {
        const c = chunks[i]
        // a piece that has come to rest lies there until the round is cleared, unless too many newer ones lie about
        if (c.age > DEBRIS_SETTLE) {
          const fate = debrisFate({ age: c.age, underwater: c.mesh.position.y < WATER_Y, order: chunks.length - 1 - i, low })
          if (fate === 'go') { scene.remove(c.mesh); c.mesh.geometry.dispose(); chunks.splice(i, 1) }
          continue
        }
        c.age += dt
        c.vel.y -= 30 * dt
        c.mesh.position.addScaledVector(c.vel, dt)
        c.mesh.rotation.x += c.spin.x * dt; c.mesh.rotation.y += c.spin.y * dt; c.mesh.rotation.z += c.spin.z * dt
        const p = c.mesh.position
        if (c.age < c.smoke && Math.random() < dt * 30) puffs.add({ x: p.x, y: p.y, z: p.z, vy: 0.8, s0: 0.45, s1: rnd(1.1, 1.9), life: rnd(1, 2), heat: 1.1, cool: 0.35, c: col.setScalar(rnd(0.05, 0.1)), op: 0.8, grav: -0.3 })
        const floor = Math.max(ground(p.x, p.z), WATER_Y - 1.5) + 0.2
        if (p.y < floor) {
          p.y = floor
          c.vel.set(c.vel.x * 0.4, -c.vel.y * 0.3, c.vel.z * 0.4)
          c.spin.multiplyScalar(0.5)
        }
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
        const want = Math.min(low ? 45 : 130, fires.length * 3.2) * dt, count = Math.floor(want) + (Math.random() < want % 1 ? 1 : 0)
        for (let i = 0; i < count; i++) {
          const f = fires[(Math.random() * fires.length) | 0], x = f.x + rnd(-1.1, 1.1), z = f.z + rnd(-1.1, 1.1)
          if (f.from > clock) continue
          puffs.add({ x, y: f.y + 0.25, z, vx: rnd(-0.3, 0.3), vy: rnd(2.6, 5.4), vz: rnd(-0.3, 0.3), s0: rnd(0.8, 1.35), s1: rnd(0.5, 0.9), life: rnd(0.5, 1), heat: rnd(0.92, 1.12), cool: 1.3, soot: 0, grav: -2.5, drag: 0.9, stretch: 0.2, rise: 0.12, rag: 1.15 })
          if (i % 4 === 0) puffs.add({ x, y: f.y + 2.4, z, vx: 0, vy: rnd(3, 5), vz: 0, s0: 0.7, s1: rnd(2, 3.6), life: rnd(2.4, 4), heat: 0.35, cool: 0.4, c: col.setScalar(rnd(0.04, 0.09)), op: 0.5, grav: -0.3, drag: 0.5, rise: 0.4 })
          if (Math.random() < 0.25) embers.add(x, f.y + 1, z, rnd(-1, 1), rnd(4, 9), rnd(-1, 1), rnd(0.05, 0.09), rnd(0.8, 2), WHITE, 0.85, 1, 0.8)
        }
        // an idle light does duty as the fire's
        const s = lights[nextLight % lights.length]
        if (s.fire < 60) {
          let x = 0, y = 0, z = 0, n = 0
          for (const f of fires) if (f.from <= clock) { x += f.x; y += f.y; z += f.z; n++ }
          if (n) {
            s.l.color.set(0xff8a3a)
            s.l.position.set(x / n, y / n + 5, z / n)
            s.l.distance = 60
            s.fire = Math.min(260, 60 + n * 6)
          }
        }
      }
      const force = Math.hypot(wind.x, wind.z)
      if (force > 0.3 && Math.random() < dt * force * 3) {
        // dust carried on the wind, so its direction can be read from the land itself
        const x = rnd(-HALF, HALF), z = rnd(-HALF, HALF)
        if (ground(x, z) > sea()) puffs.add({ x, y: ground(x, z) + rnd(1, 9), z, vx: wind.x * 5, vy: 0.3, vz: wind.z * 5, s0: 0.8, s1: rnd(2.5, 4.5), life: rnd(2.5, 4.5), c: col.setRGB(0.6, 0.54, 0.45), op: 0.12, drag: 0.3, rise: 0.8 })
      }
      puffs.update(dt, stage.camera)
      embers.update(dt)
      clods.update(dt)
      marks.update(dt)
    },
    clear() {
      for (const c of chunks) { scene.remove(c.mesh); c.mesh.geometry.dispose() }
      chunks.length = 0
      while (bubbles.length) dropBubble(0)
      vents.length = 0
      fires = []
      known.clear()
      later = []
      for (const b of beams.splice(0)) { scene.remove(b.mesh); (b.mesh.material as THREE.Material).dispose() }
      for (const s of lights) s.flash = s.fire = s.l.intensity = 0
      puffs.reset()
      embers.reset()
      clods.reset()
      marks.clear()
    },
  }
  return fx
}

export { SHELL_COLOR }
