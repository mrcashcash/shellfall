import * as THREE from 'three'
import type { ShellKind, Vec3 } from '../../../shared/types'
import { WATER_Y } from '../stage'
import { Clods, Embers } from './grit'
import { Marks } from './marks'
import { Puffs } from './puffs'
import { recipeFor, type Recipe } from './recipe'

export const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const TAU = Math.PI * 2
const WHITE = new THREE.Color(1, 1, 1), SEA = new THREE.Color(0.86, 0.93, 0.97), CHAR = new THREE.Color(0.06, 0.055, 0.05)

export interface BlastKit {
  puffs: Puffs; embers: Embers; clods: Clods; marks: Marks
  ground(x: number, z: number): number
  /** where the sea stands now */
  sea(): number
  low: boolean
  flash(p: Vec3, r: number, color: number, span: number): void
  light(p: Vec3, r: number, color: number, power: number, linger: number): void
  veil(strength: number): void
  beam(p: Vec3, dir: Vec3, length: number, width: number, color: number): void
  /** the way the last shell was flying, if one just was */
  heading(p: Vec3): Vec3 | null
  after(seconds: number, fn: () => void): void
  /** the crater goes on smoking: seconds, blast radius */
  column(p: Vec3, r: number, seconds: number, dark: number): void
}

/** What the ground here is made of: sand by the water, snow on the tops, brown earth in between. */
export function soil(y: number, out: THREE.Color): THREE.Color {
  if (y < WATER_Y + 3) out.setRGB(0.46, 0.38, 0.25)
  else if (y > 54) out.setRGB(0.72, 0.76, 0.82)
  else out.setRGB(0.21, 0.155, 0.108)
  return out.multiplyScalar(rnd(0.75, 1.2))
}

/** Puts one blast together from its recipe. Every layer has its own moment: flash, fire, ring, earth, embers, then smoke. */
export function blastWith(kit: BlastKit, pos: Vec3, r: number, kind: ShellKind): void {
  const { puffs, embers, clods, marks, ground, low, after } = kit
  const gy = ground(pos.x, pos.z), sea = kit.sea()
  const wet = pos.y < sea + 0.6 && gy < sea + 0.4
  const c: Recipe = recipeFor(kind, r, wet, low)
  const tint = new THREE.Color(c.tint), tmp = new THREE.Color()
  const p: Vec3 = { x: pos.x, y: wet ? sea : Math.max(pos.y, gy), z: pos.z }
  const onGround = p.y - gy < r * 0.6
  // how fast something must leave to climb this many blast radii
  const climb = (k: number, g: number) => Math.sqrt(2 * g * r * k)
  const hue = c.tint === 0xffffff ? 0xffa252 : c.tint

  if (c.flash) kit.flash(p, r * c.flash, c.tint === 0xffffff ? 0xffe2b8 : c.tint, 0.13 + r * 0.003)
  if (c.light) kit.light(p, r, hue, c.light, c.fire > 12 ? 1 : 0.4)

  const fireball = (at: Vec3, n: number, k: number, up = c.fireUp, heat = 1.25) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, e = Math.random() ** 0.8, flat = Math.sqrt(1 - e * e * 0.8), sp = r * k * rnd(1.1, 2.9)
      const late = i / n
      puffs.add({
        x: at.x + Math.cos(a) * r * 0.12, y: at.y + r * 0.12, z: at.z + Math.sin(a) * r * 0.12,
        vx: Math.cos(a) * flat * sp * c.fireOut, vy: (e * 0.95 + 0.12) * sp * up, vz: Math.sin(a) * flat * sp * c.fireOut,
        s0: r * k * 0.14 * c.fireSize, s1: r * k * rnd(0.34, 0.6) * c.fireSize,
        life: (rnd(1.6, 3.4) + r * 0.09) * (c.soot > 0.5 ? 1 : 0.5), heat: heat * rnd(0.82, 1.08), cool: rnd(0.4, 0.85) + r * 0.04,
        soot: c.soot, c: tmp.setScalar(rnd(0.1, 0.22)), tint, op: 0.95, grav: -r * 0.75, drag: 3.1, wait: late * 0.05, rag: 1,
      })
    }
  }
  if (c.fire) fireball(p, c.fire, 1)

  for (let i = 0; i < c.embers; i++) {
    const a = Math.random() * TAU, up = Math.random() ** 0.7, sp = rnd(0.35, 1) * (13 + r * 2.1) * c.emberSpeed
    embers.add(p.x, p.y + 0.4, p.z, Math.cos(a) * sp * (1.05 - up * 0.75), up * sp, Math.sin(a) * sp * (1.05 - up * 0.75), rnd(0.07, 0.17) + r * 0.004, rnd(0.6, 2.3), tint, rnd(0.8, 1.15))
  }

  // the crown: jets of earth, each a finger of clumps that leave together at different speeds, and fall back
  const jets = (n: number, k: number, out: number, spread = 1) => {
    const start = Math.random() * TAU
    for (let i = 0; i < n; i++) {
      const a = start + (i / n) * TAU + rnd(-0.16, 0.16), v = climb(k * rnd(0.7, 1.45), 26), lean = out * rnd(0.55, 1.05) * spread
      soil(gy, tmp)
      for (let j = 0; j < c.crownLinks; j++) {
        const f = 0.3 + 0.7 * ((j + rnd(0.5, 1.5)) / c.crownLinks), tip = j / c.crownLinks, side = r * 0.16
        puffs.add({
          x: p.x + Math.cos(a) * r * 0.22 * spread, y: p.y - r * 0.05, z: p.z + Math.sin(a) * r * 0.22 * spread,
          vx: Math.cos(a) * v * lean * f * 0.62 + rnd(-side, side), vy: v * f, vz: Math.sin(a) * v * lean * f * 0.62 + rnd(-side, side),
          s0: r * 0.08, s1: r * (0.27 - tip * 0.13) * rnd(0.75, 1.2) * (k > 1.4 ? 1.7 : 1), life: rnd(1, 1.35) * (0.9 + v / 34), c: tmp, op: 1, grav: 26, drag: 0.35, stretch: 0.085, rag: 1.35,
        })
      }
    }
  }
  if (c.crown && onGround) jets(c.crown, c.crownUp * 0.95, c.crownOut)

  if (onGround) for (let i = 0; i < c.clods; i++) {
    const a = Math.random() * TAU, v = climb(rnd(0.25, 1.5) * c.crownUp, 30), out = rnd(0.15, 0.7) * c.crownOut * v
    clods.add(p.x + Math.cos(a) * r * 0.2, p.y + 0.3, p.z + Math.sin(a) * r * 0.2, Math.cos(a) * out, v, Math.sin(a) * out,
      rnd(0.12, 0.32) + (Math.random() < 0.18 ? r * 0.035 : 0), soil(gy, tmp), i < c.trails ? rnd(0.7, 1.5) : 0)
  }

  if (onGround) for (let i = 0; i < c.skirt; i++) {
    const a = (i / c.skirt) * TAU + rnd(-0.2, 0.2), sp = r * rnd(1.8, 3)
    soil(gy, tmp).lerp(WHITE, 0.22)
    puffs.add({
      x: p.x + Math.cos(a) * r * 0.3, y: p.y + r * 0.05, z: p.z + Math.sin(a) * r * 0.3, vx: Math.cos(a) * sp, vy: rnd(0.3, 1.6), vz: Math.sin(a) * sp,
      s0: r * 0.12, s1: r * rnd(0.3, 0.46), life: rnd(1.4, 2.8), c: tmp, op: 0.5, grav: -0.3, drag: 2.3, rag: 1.1, wait: 0.03,
    })
  }

  if (onGround) {
    for (const g of c.rings) {
      const dust = soil(gy, new THREE.Color()).lerp(WHITE, g.lift > 0.9 ? 0.06 : 0.25)
      marks.wave({ x: p.x, z: p.z, sun: puffs.sunlit(p.x, p.y + 2, p.z), reach: r * g.reach, span: g.span * (0.8 + r * 0.02), delay: g.delay, lift: g.lift, dust: g.dust, glow: g.glow, color: dust, tint: new THREE.Color(hue) })
    }
    if (c.scorch) marks.scorch(p.x, p.z, r * c.scorch, c.rim, tint)
    if (kind === 'mud') marks.bury(p.x, p.z, r)
  }
  if (c.column && onGround) kit.column(p, r, c.column + r * 0.12, kind === 'ember' || kind === 'napalm' ? 0.07 : 0.17)

  if (wet) splash(kit, p, r, c)

  switch (c.special) {
    case 'line': {
      // back up the way it came; a bolt from the sky has no path, so it stands straight up
      const back = kit.heading(p)
      kit.beam(p, back ? { x: -back.x, y: -back.y, z: -back.z } : { x: 0, y: 1, z: 0 }, back ? r * 7 : 160, 0.14 + r * 0.035, c.tint)
      break
    }
    case 'crackle':
      // a string of small snaps close behind the first
      for (let i = 0; i < (low ? 2 : 4); i++) after(0.07 + i * rnd(0.05, 0.09), () => {
        const a = Math.random() * TAU, d = r * rnd(0.35, 0.95), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, at = { x, y: Math.max(p.y, ground(x, z)) + rnd(0.3, r * 0.4), z }
        kit.flash(at, r * 0.6, c.tint, 0.08)
        fireball(at, 3, 0.4)
        for (let k = 0; k < (low ? 5 : 12); k++) { const b = Math.random() * TAU, s = rnd(6, 22); embers.add(at.x, at.y, at.z, Math.cos(b) * s, rnd(2, 18), Math.sin(b) * s, rnd(0.07, 0.13), rnd(0.3, 0.9), tint) }
      })
      break
    case 'skim': {
      const h = kit.heading(p), a0 = h ? Math.atan2(h.z, h.x) : 0
      for (let i = 0; i < (low ? 20 : 46); i++) {
        const a = a0 + rnd(-0.55, 0.55) + (h ? 0 : rnd(-3, 3)), s = rnd(18, 48)
        embers.add(p.x, p.y + 0.5, p.z, Math.cos(a) * s, rnd(2, 9), Math.sin(a) * s, rnd(0.09, 0.18), rnd(0.6, 1.7), tint)
      }
      break
    }
    case 'blobs':
      // the pot bursts: gobs of burning fuel lobbed all round
      for (let i = 0; i < (low ? 6 : 13); i++) {
        const a = Math.random() * TAU, v = rnd(9, 19), out = rnd(4, 12)
        for (let j = 0; j < 4; j++) puffs.add({
          x: p.x, y: p.y + 0.5, z: p.z, vx: Math.cos(a) * out * (1 - j * 0.07), vy: v * (1 - j * 0.07), vz: Math.sin(a) * out * (1 - j * 0.07),
          s0: 0.75 - j * 0.1, s1: 0.35, life: rnd(1.1, 1.5), heat: 1.05, cool: 1.7, soot: 0, tint, grav: 24, drag: 0.2, stretch: 0.05,
        })
      }
      break
    case 'sheet': {
      // a low sheet of fire thrown forward along the strip that is about to burn
      const h = kit.heading(p), a0 = h ? Math.atan2(h.z, h.x) : 0
      for (let i = 0; i < (low ? 14 : 30); i++) {
        const a = a0 + rnd(-0.28, 0.28), s = rnd(6, 46)
        puffs.add({ x: p.x, y: p.y + 0.6, z: p.z, vx: Math.cos(a) * s, vy: rnd(1, 5), vz: Math.sin(a) * s, s0: 0.8, s1: rnd(1.8, 3.4), life: rnd(0.8, 1.6), heat: 1.15, cool: rnd(0.8, 1.4), soot: 0.35, c: CHAR, tint, grav: 3, drag: 1.7, stretch: 0.03 })
      }
      break
    }
    case 'area': {
      // the whole area jumps: dust shaken loose further and further out as the ground rolls
      const n = low ? 34 : 84
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU, d = r * 1.45 * Math.sqrt(Math.random()), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, y = ground(x, z)
        if (y < sea) continue
        soil(y, tmp).lerp(WHITE, 0.14)
        puffs.add({ x, y, z, vx: Math.cos(a) * 2, vy: rnd(3, 11), vz: Math.sin(a) * 2, s0: 0.9, s1: rnd(3, 6.4), life: rnd(1.8, 4), c: tmp, op: 0.62, grav: 3, drag: 1.5, wait: (d / (r * 1.45)) * 0.75 + rnd(0, 0.25), rise: 0.25, rag: 1.1 })
      }
      break
    }
    case 'geyser':
      // it comes from below, and keeps coming
      for (let i = 1; i <= 3; i++) after(i * 0.11, () => jets(Math.ceil(c.crown * 0.5), c.crownUp * (1.1 - i * 0.2), c.crownOut * 0.6, 0.7))
      break
    case 'cap': cap(kit, p, r, tint, wet); break
  }
  if (r >= 22 && kind !== 'quake') kit.veil(kind === 'sunfall' ? 0.6 : 0.25)
}

/** Sunfall: a stem that climbs, and a cap that rolls outward at the top of it. */
function cap(kit: BlastKit, p: Vec3, r: number, tint: THREE.Color, wet: boolean): void {
  const { puffs, low, after } = kit, top = r * 1.75, grey = new THREE.Color(), steps = low ? 9 : 18
  for (let i = 0; i < steps; i++) after(0.12 + i * 0.055, () => {
    const k = i / steps
    for (let j = 0; j < 2; j++) {
      const a = Math.random() * TAU, w = r * 0.16
      grey.setScalar(rnd(0.1, 0.2)); if (wet) grey.setScalar(rnd(0.6, 0.85))
      puffs.add({ x: p.x + Math.cos(a) * w, y: p.y + top * k * 0.75, z: p.z + Math.sin(a) * w, vx: 0, vy: r * rnd(0.35, 0.6), vz: 0, s0: r * 0.13, s1: r * rnd(0.26, 0.36), life: rnd(4.5, 7), heat: 1.15 - k * 0.2, cool: rnd(1, 1.9), soot: 1, c: grey, tint, op: 0.95, grav: -0.8, drag: 1.1 })
    }
  })
  const n = low ? 20 : 46
  after(0.55, () => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd(-0.1, 0.1), inner = i % 3 === 0, out = r * (inner ? 0.28 : rnd(0.62, 0.98))
      grey.setScalar(rnd(0.13, 0.24)); if (wet) grey.setScalar(rnd(0.65, 0.9))
      puffs.add({
        x: p.x + Math.cos(a) * r * 0.15, y: p.y + top * 0.72, z: p.z + Math.sin(a) * r * 0.15, vx: Math.cos(a) * out, vy: r * (inner ? 1.15 : 0.8), vz: Math.sin(a) * out,
        s0: r * 0.16, s1: r * rnd(0.42, 0.62), life: rnd(5, 8), heat: 1.25, cool: rnd(1.4, 2.6), soot: 1, c: grey, tint, op: 0.95, grav: r * 0.03, drag: 1.25,
      })
    }
  })
}

/** Water hit: a white column with a ring of jets round it, a spreading ring of foam, and mist that drifts off. */
function splash(kit: BlastKit, p: Vec3, r: number, c: Recipe): void {
  const { puffs, marks } = kit, white = new THREE.Color()
  for (let i = 0; i < c.spout; i++) {
    const middle = i < c.spout * 0.4, a = Math.random() * TAU, v = Math.sqrt(2 * 26 * r * (middle ? rnd(1.2, 2.3) : rnd(0.4, 1))), out = middle ? 0.05 : rnd(0.22, 0.42)
    white.copy(SEA).multiplyScalar(rnd(0.85, 1.1))
    for (let j = 0; j < 4; j++) {
      const f = 0.4 + 0.2 * j
      puffs.add({
        x: p.x + Math.cos(a) * r * (middle ? 0.08 : 0.25), y: p.y, z: p.z + Math.sin(a) * r * (middle ? 0.08 : 0.25), vx: Math.cos(a) * v * out * f, vy: v * f, vz: Math.sin(a) * v * out * f,
        s0: r * 0.1, s1: r * (middle ? 0.24 : 0.17), life: rnd(1.1, 1.5) * (0.7 + v / 34), c: white, op: 0.92, grav: 26, drag: 0.25, stretch: 0.06, rag: 1.35,
      })
    }
  }
  for (let i = 0; i < c.mist; i++) {
    const a = Math.random() * TAU, d = r * rnd(0.1, 0.8)
    white.copy(SEA).multiplyScalar(rnd(0.8, 1))
    puffs.add({ x: p.x + Math.cos(a) * d, y: p.y + rnd(0, r * 0.5), z: p.z + Math.sin(a) * d, vx: Math.cos(a) * r * 0.3, vy: rnd(1, 4), vz: Math.sin(a) * r * 0.3, s0: r * 0.2, s1: r * rnd(0.5, 0.85), life: rnd(2.8, 5.5), c: white, op: 0.3, grav: 0.25, drag: 0.8, wait: rnd(0.15, 0.9), rise: 0.5 })
  }
  // spray: droplets are small cold puffs, too many to be anything else
  for (let i = 0; i < (kit.low ? 10 : 26); i++) {
    const a = Math.random() * TAU, v = rnd(10, 20) + r
    puffs.add({ x: p.x, y: p.y + 0.3, z: p.z, vx: Math.cos(a) * v * 0.6, vy: v, vz: Math.sin(a) * v * 0.6, s0: 0.22, s1: 0.4, life: rnd(0.9, 1.6), c: SEA, op: 0.9, grav: 26, drag: 0.2, stretch: 0.05 })
  }
  const tint = new THREE.Color(0.8, 0.95, 1)
  marks.wave({ x: p.x, z: p.z, reach: r * 2.6, span: 2.6, dust: 1, glow: 0, color: SEA, tint, sea: p.y, wide: r * 0.16 })
  marks.wave({ x: p.x, z: p.z, reach: r * 1.7, span: 2.2, delay: 0.35, dust: 0.8, glow: 0, color: SEA, tint, sea: p.y, wide: r * 0.12 })
}
