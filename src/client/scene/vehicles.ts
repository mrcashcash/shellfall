import * as THREE from 'three'
import { antenna, barrel, boltRow, box, Builder, grille, hatch, headlight, machineGun, plan, rbox, rod, slab, smokeBank, torus, trackSet, wheel } from './build'

export interface Vehicle { hull: Builder; turret: Builder; gun: Builder; fans: { b: Builder; at: [number, number, number] }[]; hover: boolean; /** a walker's legs, each turning about its hip */ legs: { b: Builder; hip: [number, number, number]; foot: [number, number, number] }[]; /** where smoke comes out when the hull is holed, and the usual exhausts */ vents: [number, number, number][] }
const fresh = (): Vehicle => ({ hull: new Builder(), turret: new Builder(), gun: new Builder(), fans: [], hover: false, legs: [], vents: [] })

/** Rows of small armour bricks on a face. */
function bricks(b: Builder, x: number, y: number, z: number, cols: number, rows: number, along: 'x' | 'z', ry = 0): void {
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const o = (c - (cols - 1) / 2) * 0.3
    b.add(rbox(along === 'x' ? 0.27 : 0.08, 0.2, along === 'x' ? 0.08 : 0.27, 0.02), 'paint', x + (along === 'x' ? o : 0), y + r * 0.23, z + (along === 'z' ? o : 0), 0, ry, 0)
  }
}

function jerryCan(b: Builder, x: number, y: number, z: number, ry = 0): void {
  b.add(rbox(0.2, 0.42, 0.32, 0.04), 'green', x, y + 0.21, z, 0, ry, 0)
  b.add(rod(0.035, 0.035, 0.06, 'y', 8), 'steel', x, y + 0.45, z + 0.08)
  b.add(box(0.03, 0.03, 0.2), 'steel', x, y + 0.46, z - 0.03)
}

function crate(b: Builder, x: number, y: number, z: number, w: number, h: number, d: number): void {
  b.add(rbox(w, h, d, 0.02), 'canvas', x, y + h / 2, z)
  b.add(box(w + 0.02, 0.04, 0.05), 'steel', x, y + h / 2, z + d / 2)
  b.add(box(0.05, h + 0.02, d + 0.02), 'steel', x - w * 0.3, y + h / 2, z)
  b.add(box(0.05, h + 0.02, d + 0.02), 'steel', x + w * 0.3, y + h / 2, z)
}

/** A rolled tarp strapped down. */
function bedroll(b: Builder, x: number, y: number, z: number, len: number, axis: 'x' | 'z'): void {
  b.add(rod(0.14, 0.14, len, axis, 10), 'canvas', x, y, z)
  for (const k of [-0.3, 0.3]) b.add(torus(0.145, 0.015, axis), 'rubber', x + (axis === 'x' ? k * len : 0), y, z + (axis === 'z' ? k * len : 0))
}

function shovel(b: Builder, x: number, y: number, z: number): void {
  b.add(rod(0.02, 0.02, 0.9, 'x', 6), 'canvas', x, y, z)
  b.add(rbox(0.26, 0.02, 0.2, 0.01), 'steel', x + 0.55, y, z)
}

// ---------- 1. Wedge: a low tracked battle tank ----------

export function wedge(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  v.vents = [[-1.45, 1.35, 0.52], [-1.6, 1.35, -0.5], [0.4, 2.0, 0.3]]
  for (const s of [-1, 1]) {
    trackSet(h, s * 1.32, s, -2.15, 2.2, 6)
    // fender with front and rear mudguards
    h.add(rbox(4.5, 0.05, 0.72, 0.02), 'paint', 0, 1.0, s * 1.32)
    h.add(rbox(0.5, 0.05, 0.72, 0.02), 'paint', 2.42, 0.9, s * 1.32, 0, 0, -0.5)
    h.add(rbox(0.4, 0.05, 0.72, 0.02), 'paint', -2.4, 0.92, s * 1.32, 0, 0, 0.45)
    h.add(rbox(0.3, 0.3, 0.02, 0.01), 'rubber', -2.6, 0.7, s * 1.32, 0, Math.PI / 2, 0)
    // side skirts, bolted on
    for (let i = 0; i < 5; i++) {
      const x = -1.8 + i * 0.9
      h.add(rbox(0.86, 0.4, 0.05, 0.02), 'paint', x, 0.8, s * 1.7)
      boltRow(h, [x - 0.33, 0.93, s * 1.735], [x + 0.33, 0.93, s * 1.735], 3, 'z')
    }
    headlight(h, 2.28, 1.12, s * 0.82)
    h.add(rod(0.06, 0.06, 0.1, 'x', 8), 'red', -2.34, 1.05, s * 0.85)
    // tow shackles
    h.add(torus(0.09, 0.03, 'z'), 'steel', 2.5, 0.62, s * 0.6)
    h.add(torus(0.09, 0.03, 'z'), 'steel', -2.38, 0.62, s * 0.6)
    // exhaust
    h.add(rod(0.11, 0.11, 0.7, 'x', 12), 'steel', -1.95, 1.12, s * 1.05)
    h.add(rod(0.08, 0.08, 0.02, 'x', 12), 'rubber', -2.31, 1.12, s * 1.05)
    grille(h, -1.45, 1.28, s * 0.52, 1.1, 0.8)
  }
  // hull: tub, sloped glacis, engine deck
  h.add(slab([[-2.3, 0.42], [2.0, 0.42], [2.55, 0.78], [1.15, 1.26], [-2.3, 1.26]], 1.95, 0.04), 'paint')
  h.add(rbox(1.3, 0.04, 1.5, 0.01), 'paint', -0.2, 1.275, 0)
  boltRow(h, [1.2, 1.28, -0.9], [1.2, 1.28, 0.9], 9, 'y')
  boltRow(h, [-2.25, 1.28, -0.9], [-2.25, 1.28, 0.9], 9, 'y')
  // driver's hatch and vision blocks on the glacis
  hatch(h, 1.35, 1.2, 0.3, 0.26)
  for (const z of [0.1, 0.3, 0.5]) h.add(rbox(0.07, 0.07, 0.15, 0.01), 'glass', 1.72, 1.12, z, 0, 0, -0.33)
  // spare track links, tow cable and tools
  for (let i = 0; i < 5; i++) h.add(rbox(0.19, 0.06, 0.5, 0.01), 'steel', 1.75 + i * 0.13, 1.05 - i * 0.047, -0.45, 0, 0, -0.33)
  h.add(torus(0.3, 0.025, 'y'), 'steel', -0.9, 1.31, 0)
  shovel(h, -0.4, 1.06, 1.5)
  crate(h, -1.3, 1.02, -1.38, 0.8, 0.2, 0.4)
  crate(h, 0.4, 1.02, 1.4, 0.6, 0.18, 0.36)
  // rear fuel drums on brackets
  for (const z of [-0.5, 0.5]) {
    h.add(rod(0.25, 0.25, 0.85, 'z', 16), 'paint', -2.58, 1.05, z)
    for (const k of [-0.28, 0, 0.28]) h.add(torus(0.255, 0.014, 'z'), 'steel', -2.58, 1.05, z + k)
    h.add(box(0.3, 0.05, 0.06), 'steel', -2.4, 0.82, z)
  }
  h.add(rbox(0.5, 0.2, 0.3, 0.03), 'steel', -2.42, 0.7, 0)

  // turret: a faceted wedge
  t.add(rod(1.05, 1.05, 0.1, 'y', 28), 'steel', 0, 1.31, 0)
  t.add(plan([[1.55, 0.42], [1.55, -0.42], [0.55, -1.12], [-1.15, -1.02], [-1.65, -0.55], [-1.65, 0.55], [-1.15, 1.02], [0.55, 1.12]], 0.6, 0.06), 'paint', 0, 1.36, 0)
  t.add(plan([[1.0, 0.4], [1.0, -0.4], [0.3, -0.85], [-1.1, -0.8], [-1.4, -0.4], [-1.4, 0.4], [-1.1, 0.8], [0.3, 0.85]], 0.08, 0.03), 'paint', 0, 1.95, 0)
  for (const s of [-1, 1]) {
    bricks(t, 1.08, 1.47, s * 0.8, 3, 2, 'x', s * -0.61)
    smokeBank(t, 0.1, 1.82, s * 1.18, s, 4)
    // stowage rail along the side
    t.limb([-1.0, 1.9, s * 1.08], [0.2, 1.9, s * 1.16], 0.03, 0.03, 'steel', false)
    for (const x of [-1.0, -0.4, 0.2]) t.add(rod(0.015, 0.015, 0.2, 'y', 6), 'steel', x, 1.8, s * (1.1 + (x + 1) * 0.05))
  }
  // commander's cupola with vision blocks, loader's hatch, sight, machine gun
  t.add(rod(0.36, 0.4, 0.2, 'y', 20), 'paint', -0.35, 2.12, -0.4)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    t.add(rbox(0.05, 0.08, 0.16, 0.01), 'glass', -0.35 + Math.cos(a) * 0.39, 2.14, -0.4 + Math.sin(a) * 0.39, 0, -a, 0)
  }
  hatch(t, -0.35, 2.2, -0.4, 0.28)
  hatch(t, -0.3, 2.02, 0.42, 0.26)
  machineGun(t, -0.05, 2.22, -0.4)
  t.add(rbox(0.3, 0.24, 0.26, 0.03), 'paint', 0.55, 2.13, 0.5)
  t.add(rbox(0.02, 0.16, 0.18, 0.005), 'glass', 0.705, 2.14, 0.5)
  t.add(rod(0.09, 0.09, 0.18, 'y', 12), 'steel', 0.45, 2.1, -0.05)
  t.add(new THREE.SphereGeometry(0.085, 12, 8), 'glass', 0.45, 2.21, -0.05)
  antenna(t, -1.35, 1.98, 0.62, 1.9, 0.08)
  antenna(t, -1.3, 1.98, -0.7, 1.3, 0.05)
  // rear stowage basket with kit
  for (const y of [1.45, 1.68, 1.9]) {
    t.limb([-1.7, y, -0.6], [-2.1, y, -0.5], 0.025, 0.025, 'steel', false)
    t.limb([-2.1, y, -0.5], [-2.1, y, 0.5], 0.025, 0.025, 'steel', false)
    t.limb([-2.1, y, 0.5], [-1.7, y, 0.6], 0.025, 0.025, 'steel', false)
  }
  for (const z of [-0.5, -0.17, 0.17, 0.5]) t.add(rod(0.02, 0.02, 0.48, 'y', 6), 'steel', -2.1, 1.67, z)
  t.add(rbox(0.36, 0.05, 1.1, 0.01), 'steel', -1.9, 1.43, 0)
  bedroll(t, -1.9, 1.6, 0.1, 0.8, 'z')
  crate(t, -1.88, 1.74, -0.1, 0.3, 0.14, 0.5)
  jerryCan(t, -1.85, 1.46, -0.42)
  t.add(box(0.04, 0.3, 1.3), 'beacon', -1.66, 1.68, 0)
  // gun
  g.add(rbox(0.75, 0.62, 0.95, 0.1), 'paint', 1.3, 0, 0)
  g.add(rbox(0.3, 0.5, 0.6, 0.12), 'canvas', 1.72, 0, 0)
  g.add(rod(0.045, 0.045, 0.5, 'x', 8), 'steel', 1.9, -0.02, 0.3)
  barrel(g, [[1.6, 2.05, 0.17], [2.05, 2.5, 0.215], [2.5, 3.06, 0.14], [3.06, 3.2, 0.165, 'steel']], 0.1, 3.2)
  for (const x of [2.05, 2.5]) g.add(torus(0.21, 0.02, 'x'), 'steel', x, 0, 0)
  g.add(box(0.06, 0.1, 0.04), 'steel', 3.1, 0.19, 0)
  return v
}

// ---------- 2. Crawler: an eight-wheeled gun carrier ----------

export function crawler(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  const xs = [-1.75, -0.6, 0.65, 1.8]
  v.vents = [[-2.0, 1.9, 0.1], [2.2, 1.85, 0], [-0.3, 2.6, 0.2]]
  for (const s of [-1, 1]) {
    for (const x of xs) {
      wheel(h, x, 0.56, s * 1.42, 0.56, 0.5, true, s)
      // axle, swing arm, spring and damper
      h.add(rod(0.07, 0.07, 0.5, 'z', 8), 'steel', x, 0.56, s * 0.95)
      h.limb([x, 0.56, s * 1.05], [x - 0.35, 0.86, s * 0.95], 0.09, 0.07, 'steel')
      h.add(rod(0.035, 0.035, 0.5, 'y', 8), 'bright', x + 0.1, 0.84, s * 1.02, 0, 0, 0.2)
      for (let i = 0; i < 5; i++) h.add(torus(0.075, 0.016, 'y'), 'steel', x + 0.13 - i * 0.022, 0.68 + i * 0.08, s * 1.02)
      // wheel arch
      h.add(rbox(1.0, 0.05, 0.62, 0.02), 'paint', x, 1.22, s * 1.42)
      h.add(rbox(0.3, 0.05, 0.62, 0.02), 'paint', x + 0.6, 1.12, s * 1.42, 0, 0, -0.75)
      h.add(rbox(0.3, 0.05, 0.62, 0.02), 'paint', x - 0.6, 1.12, s * 1.42, 0, 0, 0.75)
    }
    // armoured side with storage lockers, steps and grab rails
    h.add(rbox(4.6, 0.5, 0.06, 0.02), 'paint', -0.1, 1.5, s * 1.16)
    for (const x of [-1.2, 0.05, 1.25]) {
      h.add(rbox(0.9, 0.34, 0.05, 0.02), 'paint', x, 1.5, s * 1.2)
      h.add(torus(0.05, 0.012, 'z', Math.PI), 'bright', x, 1.48, s * 1.235)
      boltRow(h, [x - 0.38, 1.63, s * 1.225], [x + 0.38, 1.63, s * 1.225], 4, 'z')
    }
    h.limb([-2.0, 1.86, s * 1.1], [1.2, 1.86, s * 1.1], 0.03, 0.03, 'steel', false)
    for (const x of [-2.0, -0.4, 1.2]) h.add(rod(0.02, 0.02, 0.12, 'y', 6), 'steel', x, 1.8, s * 1.1)
    headlight(h, 2.62, 1.18, s * 0.78, 0.15)
    h.add(rbox(0.06, 0.12, 0.2, 0.01), 'lamp', 2.63, 1.42, s * 0.82)
    h.add(rbox(0.05, 0.14, 0.24, 0.01), 'red', -2.48, 1.2, s * 0.86)
    // wing mirrors
    h.limb([2.0, 1.75, s * 1.1], [2.15, 1.9, s * 1.45], 0.025, 0.025, 'steel', false)
    h.add(rbox(0.04, 0.26, 0.16, 0.01), 'glass', 2.15, 1.95, s * 1.47)
    jerryCan(h, -2.2, 1.24, s * 1.36)
  }
  // hull tub and armoured cab
  h.add(slab([[-2.45, 0.72], [-2.25, 0.5], [2.0, 0.5], [2.7, 0.95], [2.7, 1.3], [2.3, 1.75], [-2.45, 1.75]], 2.2, 0.05), 'paint')
  h.add(rbox(1.0, 0.05, 1.9, 0.01), 'paint', -1.7, 1.78, 0)
  // windscreen, in two panes with armoured frames and wipers
  for (const z of [-0.5, 0.5]) {
    h.add(rbox(0.04, 0.34, 0.8, 0.01), 'glass', 2.52, 1.53, z, 0, 0, -0.73)
    h.add(rbox(0.06, 0.04, 0.9, 0.01), 'steel', 2.38, 1.69, z, 0, 0, -0.73)
    h.limb([2.66, 1.38, z - 0.3], [2.5, 1.58, z + 0.1], 0.015, 0.015, 'rubber', false)
  }
  h.add(rbox(0.06, 0.4, 0.07, 0.01), 'steel', 2.52, 1.53, 0, 0, 0, -0.73)
  for (const s of [-1, 1]) h.add(rbox(0.6, 0.26, 0.03, 0.01), 'glass', 2.05, 1.52, s * 1.105)
  // bumper, winch and tow hooks
  h.add(rbox(0.22, 0.26, 2.5, 0.04), 'steel', 2.82, 0.8, 0)
  h.add(rod(0.13, 0.13, 0.6, 'z', 14), 'steel', 2.9, 0.98, 0)
  for (let i = 0; i < 9; i++) h.add(torus(0.135, 0.012, 'z'), 'bright', 2.9, 0.98, -0.24 + i * 0.06)
  for (const z of [-0.36, 0.36]) h.add(rbox(0.22, 0.3, 0.06, 0.01), 'steel', 2.9, 0.98, z)
  for (const z of [-0.9, 0.9]) h.add(torus(0.08, 0.028, 'z'), 'steel', 2.98, 0.72, z)
  grille(h, 2.2, 1.78, 0, 0.5, 1.3)
  // roof: hatches, light bar, snorkel exhaust, rack with kit, spare wheel at the back
  hatch(h, 1.55, 1.8, 0.55, 0.26)
  hatch(h, 1.55, 1.8, -0.55, 0.26, 0.9)
  h.add(rbox(0.1, 0.1, 1.7, 0.02), 'steel', 2.2, 1.92, 0)
  for (const z of [-0.66, -0.22, 0.22, 0.66]) headlight(h, 2.22, 2.02, z, 0.1)
  h.add(rod(0.09, 0.09, 1.2, 'y', 12), 'steel', -2.2, 2.1, 0.92)
  h.add(rod(0.11, 0.11, 0.5, 'y', 12), 'steel', -2.2, 2.25, 0.92)
  h.add(rod(0.1, 0.07, 0.14, 'y', 12), 'rubber', -2.2, 2.72, 0.92, 0, 0, 0.5)
  h.add(rod(0.56, 0.56, 0.4, 'x', 20), 'rubber', -2.68, 1.3, 0)
  h.add(rod(0.3, 0.3, 0.42, 'x', 14), 'steel', -2.68, 1.3, 0)
  for (let i = 0; i < 6; i++) h.add(rod(0.03, 0.03, 0.05, 'x', 6), 'bright', -2.9, 1.3 + Math.sin(i) * 0.2, Math.cos(i) * 0.2)
  crate(h, -1.9, 1.8, -0.5, 0.7, 0.26, 0.6)
  bedroll(h, -1.9, 1.95, 0.4, 0.7, 'x')
  shovel(h, 0.2, 1.64, 1.2)
  // ladder on the back
  for (const z of [-0.75, -0.45]) h.add(rod(0.02, 0.02, 0.9, 'y', 6), 'steel', -2.5, 1.2, z)
  for (let i = 0; i < 4; i++) h.add(rod(0.018, 0.018, 0.3, 'z', 6), 'steel', -2.5, 0.85 + i * 0.22, -0.6)
  h.add(box(0.03, 0.2, 1.6), 'beacon', -2.47, 1.6, 0.1)

  // turret: a tall angular box with a bustle
  t.add(rod(0.95, 0.95, 0.08, 'y', 28), 'steel', 0, 1.82, 0)
  t.add(slab([[-1.5, 1.86], [1.0, 1.86], [1.4, 2.05], [1.4, 2.3], [0.9, 2.52], [-1.5, 2.52]], 1.7, 0.06), 'paint')
  // pivot sits low at 1.8, so the gun cradle drops in front of the turret face
  for (const s of [-1, 1]) {
    t.add(rbox(0.5, 0.75, 0.1, 0.03), 'paint', 1.25, 1.95, s * 0.5)
    bricks(t, 0.1, 2.0, s * 0.9, 4, 2, 'x')
    smokeBank(t, -0.9, 2.5, s * 0.93, s, 3)
    t.add(rod(0.03, 0.03, 0.14, 'z', 8), 'bright', 1.25, 1.8, s * 0.56)
  }
  hatch(t, -0.3, 2.54, -0.35, 0.3)
  machineGun(t, 0.1, 2.56, -0.35)
  t.add(rbox(0.34, 0.3, 0.3, 0.03), 'paint', 0.4, 2.7, 0.45)
  t.add(rbox(0.02, 0.2, 0.22, 0.005), 'glass', 0.575, 2.71, 0.45)
  // radar dish on a mast
  t.add(rod(0.04, 0.05, 0.5, 'y', 8), 'steel', -1.1, 2.8, 0.45)
  t.add(new THREE.SphereGeometry(0.34, 16, 8, 0, Math.PI * 2, 0, 0.9), 'steel', -1.1, 2.82, 0.45, 0, 0, -1.0)
  t.add(rod(0.015, 0.015, 0.3, 'x', 6), 'bright', -0.95, 3.14, 0.45, 0, 0, 0.55)
  antenna(t, -1.4, 2.54, -0.7, 2.1, 0.06)
  t.add(rbox(0.5, 0.5, 1.5, 0.04), 'paint', -1.72, 2.2, 0)
  grille(t, -1.72, 2.46, 0, 0.4, 1.2)
  // gun: a long howitzer with a slotted muzzle brake and recoil cylinders
  g.add(rbox(0.8, 0.5, 0.8, 0.08), 'paint', 1.2, 0, 0)
  g.add(rod(0.3, 0.3, 0.9, 'z', 16), 'steel', 1.25, 0, 0)
  for (const s of [-1, 1]) {
    g.add(rod(0.07, 0.07, 1.0, 'x', 10), 'steel', 1.9, 0.24, s * 0.16)
    g.add(rod(0.04, 0.04, 0.5, 'x', 8), 'bright', 2.5, 0.24, s * 0.16)
    g.add(rbox(0.08, 0.14, 0.1, 0.01), 'steel', 2.72, 0.2, s * 0.16)
  }
  barrel(g, [[1.5, 2.2, 0.2], [2.2, 2.75, 0.17], [2.75, 2.85, 0.19, 'steel']], 0.11, 3.2)
  g.add(rbox(0.35, 0.3, 0.42, 0.03), 'steel', 3.025, 0, 0)
  for (const x of [2.95, 3.1]) for (const s of [-1, 1]) g.add(box(0.07, 0.2, 0.03), 'rubber', x, 0, s * 0.205)
  g.add(rod(0.19, 0.19, 0.03, 'x', 14), 'steel', 3.19, 0, 0)
  return v
}

// ---------- 3. Hover: an armoured hovercraft ----------

export function hover(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  v.hover = true
  v.vents = [[-0.1, 1.35, 1.0], [-0.1, 1.35, -1.0], [-1.0, 1.3, 0]]
  const outline = (rx: number, rz: number, n = 28): [number, number][] => {
    const pts: [number, number][] = []
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
      // a rounded rectangle: blunt at the back, tapered at the bow
      const k = Math.pow(Math.abs(c), 0.55) * Math.sign(c), m = Math.pow(Math.abs(s), 0.55) * Math.sign(s)
      pts.push([k * rx * (c > 0 ? 1.12 : 1), m * rz * (c > 0 ? 1 - c * 0.22 : 1)])
    }
    return pts
  }
  // skirt: a bulging rubber bag made of fingers
  const bag = outline(2.35, 1.75, 40)
  bag.forEach(([x, z], i) => {
    const [nx, nz] = bag[(i + 1) % bag.length]
    const a = Math.atan2(nz - z, nx - x)
    h.add(new THREE.SphereGeometry(0.3, 8, 8).scale(0.75, 1.15, 1), 'rubber', (x + nx) / 2, 0.42, (z + nz) / 2, 0, -a, 0)
  })
  h.add(plan(outline(2.3, 1.7), 0.3, 0.05), 'rubber', 0, 0.45, 0)
  h.add(plan(outline(2.45, 1.85), 0.12, 0.04), 'steel', 0, 0.74, 0)
  h.add(plan(outline(2.3, 1.7), 0.3, 0.08), 'paint', 0, 0.84, 0)
  // rub rail with bolts, deck plating
  bag.forEach(([x, z], i) => { if (i % 2 === 0) h.add(rod(0.028, 0.028, 0.04, 'y', 6), 'bright', x * 1.02, 0.87, z * 1.03) })
  h.add(plan(outline(1.9, 1.35), 0.04, 0.01), 'steel', 0.1, 1.14, 0)
  // cabin at the bow with a wrap-around screen
  h.add(slab([[0.9, 1.14], [2.2, 1.14], [2.05, 1.4], [1.6, 1.68], [0.9, 1.68]], 1.5, 0.06), 'paint')
  h.add(rbox(0.04, 0.3, 1.2, 0.01), 'glass', 1.86, 1.52, 0, 0, 0, -0.55)
  for (const s of [-1, 1]) {
    h.add(rbox(0.5, 0.22, 0.03, 0.01), 'glass', 1.35, 1.5, s * 0.755)
    headlight(h, 2.3, 1.2, s * 0.55, 0.11)
    // railings
    h.limb([-1.9, 1.5, s * 1.5], [0.8, 1.5, s * 1.5], 0.028, 0.028, 'steel', false)
    for (const x of [-1.9, -1.0, -0.1, 0.8]) h.add(rod(0.02, 0.02, 0.36, 'y', 6), 'steel', x, 1.32, s * 1.5)
    // lift-fan intake on the deck
    h.add(rod(0.42, 0.42, 0.12, 'y', 20), 'steel', -0.1, 1.2, s * 1.0)
    grille(h, -0.1, 1.27, s * 1.0, 0.7, 0.7)
    // thrust duct at the stern, on a pylon, with a rudder behind it
    h.add(rbox(0.5, 0.5, 0.12, 0.03), 'paint', -1.75, 1.36, s * 0.85)
    h.add(torus(0.6, 0.07, 'x'), 'paint', -1.8, 2.0, s * 0.85)
    h.add(new THREE.CylinderGeometry(0.63, 0.6, 0.5, 24, 1, true).rotateZ(-Math.PI / 2), 'duct', -1.8, 2.0, s * 0.85)
    h.add(rod(0.12, 0.08, 0.4, 'x', 12), 'steel', -1.75, 2.0, s * 0.85)
    for (let i = 0; i < 3; i++) h.limb([-1.75, 2.0, s * 0.85], [-1.75, 2.0 + Math.cos(i * 2.094) * 0.6, s * 0.85 + Math.sin(i * 2.094) * 0.6], 0.03, 0.05, 'steel')
    h.add(rbox(0.5, 1.1, 0.04, 0.01), 'paint', -2.35, 2.0, s * 0.85)
    h.add(rod(0.03, 0.03, 1.2, 'y', 6), 'steel', -2.12, 2.0, s * 0.85)
    h.add(new THREE.SphereGeometry(0.06, 8, 6), s < 0 ? 'red' : 'green', 1.2, 1.74, s * 0.7)
    const fan = new Builder()
    fan.add(rod(0.1, 0.1, 0.12, 'x', 10), 'steel')
    for (let i = 0; i < 5; i++) fan.add(rbox(0.03, 0.52, 0.16, 0.01), 'steel', 0, Math.cos(i * 1.2566) * 0.3, Math.sin(i * 1.2566) * 0.3, i * 1.2566 + 0.0, 0.45, 0)
    v.fans.push({ b: fan, at: [-1.62, 2.0, s * 0.85] })
  }
  hatch(h, 1.3, 1.7, 0, 0.24)
  antenna(h, 1.0, 1.7, -0.55, 1.6, 0.1)
  crate(h, -1.0, 1.16, 0, 0.6, 0.24, 0.5)
  h.add(torus(0.22, 0.03, 'y'), 'canvas', 0.7, 1.18, 1.05)
  h.add(plan(outline(2.31, 1.71), 0.05, 0.01), 'beacon', 0, 0.96, 0)

  // turret: a low armoured dome
  t.add(rod(0.92, 0.98, 0.14, 'y', 28), 'steel', 0, 1.2, 0)
  t.add(new THREE.SphereGeometry(0.95, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.1, 0.78, 1), 'paint', 0, 1.26, 0)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2
    t.add(rod(0.03, 0.03, 0.04, 'y', 6), 'bright', Math.cos(a) * 0.98, 1.3, Math.sin(a) * 0.92)
  }
  hatch(t, -0.35, 1.92, 0, 0.26)
  t.add(rbox(0.26, 0.2, 0.26, 0.03), 'paint', 0.1, 2.02, 0.5)
  t.add(new THREE.SphereGeometry(0.1, 12, 8), 'glass', 0.22, 2.04, 0.5)
  antenna(t, -0.7, 1.75, -0.5, 1.4, 0.1)
  // gun: a rail cannon — twin rails, coil rings and capacitor blocks
  g.add(rbox(0.7, 0.44, 0.7, 0.08), 'paint', 0.95, 0, 0)
  for (const s of [-1, 1]) {
    g.add(rbox(1.95, 0.1, 0.07, 0.02), 'steel', 2.22, 0, s * 0.13)
    g.add(rbox(0.5, 0.2, 0.14, 0.03), 'paint', 1.5, 0, s * 0.3)
    g.add(rod(0.02, 0.02, 0.9, 'x', 6), 'rubber', 1.8, -0.12, s * 0.22)
  }
  g.add(rod(0.06, 0.06, 2.0, 'x', 10), 'bright', 2.2, 0, 0)
  for (const x of [1.5, 1.9, 2.3, 2.7]) {
    g.add(torus(0.2, 0.035, 'x'), 'steel', x, 0, 0)
    g.add(torus(0.2, 0.018, 'x'), 'beacon', x + 0.07, 0, 0)
  }
  g.add(rbox(0.16, 0.3, 0.36, 0.03), 'steel', 3.12, 0, 0)
  return v
}

// ---------- 4. Walker: a four-legged gun platform ----------

export function walker(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  v.vents = [[-1.45, 2.2, 0.4], [-1.45, 2.2, -0.4], [0.3, 1.8, 0.4]]
  // body: an armoured pod slung between the hips
  h.add(slab([[-1.5, 1.0], [-1.2, 0.8], [1.2, 0.8], [1.75, 1.15], [1.6, 1.45], [1.1, 1.68], [-1.5, 1.68]], 1.7, 0.07), 'paint')
  h.add(rbox(1.9, 0.14, 1.3, 0.04), 'steel', -0.1, 0.76, 0)
  // cockpit glass, sensor cluster and chin gun
  h.add(rbox(0.04, 0.3, 1.1, 0.01), 'glass', 1.42, 1.5, 0, 0, 0, -0.5)
  for (const z of [-0.37, 0, 0.37]) h.add(rbox(0.07, 0.36, 0.04, 0.01), 'steel', 1.42, 1.5, z, 0, 0, -0.5)
  h.add(rbox(0.3, 0.24, 0.5, 0.04), 'steel', 1.72, 1.02, 0)
  h.add(new THREE.SphereGeometry(0.09, 12, 8), 'glass', 1.88, 1.05, -0.12)
  h.add(new THREE.SphereGeometry(0.06, 12, 8), 'lamp', 1.88, 1.05, 0.1)
  h.add(rod(0.03, 0.03, 0.5, 'x', 8), 'steel', 1.9, 0.9, 0.18)
  for (const s of [-1, 1]) {
    headlight(h, 1.72, 1.3, s * 0.62, 0.1)
    // side armour panels, vents and a rocket pod
    h.add(rbox(1.5, 0.5, 0.06, 0.02), 'paint', -0.3, 1.28, s * 0.88)
    boltRow(h, [-0.95, 1.48, s * 0.915], [0.35, 1.48, s * 0.915], 6, 'z')
    for (let i = 0; i < 4; i++) h.add(box(0.5, 0.03, 0.04), 'steel', -0.9, 1.12 + i * 0.07, s * 0.92, 0.4 * s, 0, 0)
    h.add(rbox(0.7, 0.4, 0.34, 0.03), 'paint', -1.0, 1.9, s * 0.68)
    for (let i = 0; i < 6; i++) {
      h.add(rod(0.07, 0.07, 0.04, 'x', 10), 'rubber', -0.645, 1.82 + Math.floor(i / 3) * 0.17, s * 0.68 + ((i % 3) - 1) * 0.1)
      h.add(rod(0.045, 0.045, 0.05, 'x', 8), 'red', -0.64, 1.82 + Math.floor(i / 3) * 0.17, s * 0.68 + ((i % 3) - 1) * 0.1)
    }
    // exhaust stacks
    h.add(rod(0.08, 0.08, 0.6, 'y', 10), 'steel', -1.45, 1.9, s * 0.4)
    h.add(rod(0.1, 0.1, 0.25, 'y', 10), 'steel', -1.45, 2.0, s * 0.4)
    for (const f of [-1, 1]) {
      // one leg: hip housing, thigh, knee, shin with piston, ankle and a three-toed foot
      const hip: [number, number, number] = [f * 1.05, 1.2, s * 0.95]
      const knee: [number, number, number] = [f * 1.75, 1.75, s * 1.6]
      const ankle: [number, number, number] = [f * 2.0, 0.3, s * 1.95]
      h.add(rod(0.3, 0.3, 0.36, 'z', 18), 'steel', hip[0], hip[1], hip[2])
      h.add(rod(0.19, 0.19, 0.42, 'z', 14), 'paint', hip[0], hip[1], hip[2])
      for (let i = 0; i < 6; i++) h.add(rod(0.025, 0.025, 0.04, 'z', 6), 'bright', hip[0] + Math.cos(i) * 0.24, hip[1] + Math.sin(i) * 0.24, hip[2] + s * 0.19)
      const leg = new Builder()
      v.legs.push({ b: leg, hip, foot: ankle })
      leg.limb(hip, knee, 0.3, 0.26, 'paint')
      leg.limb([hip[0], hip[1] + 0.12, hip[2]], [knee[0], knee[1] + 0.12, knee[2]], 0.12, 0.3, 'steel')
      leg.add(new THREE.SphereGeometry(0.24, 14, 10), 'steel', knee[0], knee[1], knee[2])
      leg.add(rbox(0.3, 0.34, 0.3, 0.05), 'paint', knee[0] + f * 0.08, knee[1] + 0.1, knee[2] + s * 0.08)
      leg.limb(knee, ankle, 0.22, 0.2, 'paint')
      // hydraulic ram from thigh to shin
      const a: [number, number, number] = [hip[0] + (knee[0] - hip[0]) * 0.45, hip[1] + (knee[1] - hip[1]) * 0.45 - 0.2, hip[2] + (knee[2] - hip[2]) * 0.45]
      const c: [number, number, number] = [knee[0] + (ankle[0] - knee[0]) * 0.45, knee[1] + (ankle[1] - knee[1]) * 0.45, knee[2] + (ankle[2] - knee[2]) * 0.45 - s * 0.1]
      const mid: [number, number, number] = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2]
      leg.limb(a, mid, 0.12, 0.12, 'steel', false)
      leg.limb(mid, c, 0.06, 0.06, 'bright', false)
      // cable along the shin
      leg.limb([knee[0], knee[1] - 0.2, knee[2] + s * 0.14], [ankle[0], ankle[1] + 0.2, ankle[2] + s * 0.12], 0.035, 0.035, 'rubber', false)
      leg.add(new THREE.SphereGeometry(0.17, 12, 8), 'steel', ankle[0], ankle[1], ankle[2])
      leg.add(rod(0.34, 0.42, 0.16, 'y', 14), 'steel', ankle[0], 0.08, ankle[2])
      leg.add(rod(0.2, 0.3, 0.14, 'y', 12), 'paint', ankle[0], 0.2, ankle[2])
      for (let i = 0; i < 3; i++) {
        const d = Math.atan2(s, f) + (i - 1) * 0.8
        leg.add(rbox(0.5, 0.12, 0.2, 0.03), 'steel', ankle[0] + Math.cos(d) * 0.45, 0.07, ankle[2] + Math.sin(d) * 0.45, 0, -d, 0)
        leg.add(rbox(0.12, 0.16, 0.16, 0.02), 'rubber', ankle[0] + Math.cos(d) * 0.72, 0.06, ankle[2] + Math.sin(d) * 0.72, 0, -d, 0)
      }
    }
  }
  h.add(rbox(0.5, 0.4, 1.0, 0.05), 'steel', -1.55, 1.3, 0)
  grille(h, -1.82, 1.3, 0, 0.05, 0.8)
  h.add(box(0.04, 0.1, 1.2), 'beacon', -1.82, 1.58, 0)

  // turret
  t.add(rod(0.78, 0.84, 0.12, 'y', 26), 'steel', 0, 1.72, 0)
  t.add(plan([[1.0, 0.45], [1.0, -0.45], [0.45, -0.82], [-0.75, -0.78], [-1.0, -0.4], [-1.0, 0.4], [-0.75, 0.78], [0.45, 0.82]], 0.42, 0.06), 'paint', 0, 1.76, 0)
  for (const s of [-1, 1]) {
    bricks(t, 0.72, 1.84, s * 0.62, 2, 1, 'x', s * -0.59)
    t.add(rbox(0.6, 0.26, 0.22, 0.03), 'paint', -0.3, 1.94, s * 0.9)
    smokeBank(t, -0.3, 2.14, s * 0.92, s, 3)
  }
  hatch(t, -0.4, 2.2, 0.25, 0.26)
  t.add(rbox(0.26, 0.26, 0.24, 0.03), 'paint', 0.35, 2.3, -0.4)
  t.add(rbox(0.02, 0.16, 0.16, 0.005), 'glass', 0.485, 2.31, -0.4)
  t.add(rod(0.03, 0.03, 0.3, 'y', 8), 'steel', -0.7, 2.3, -0.45)
  t.add(rbox(0.5, 0.2, 0.04, 0.01), 'steel', -0.7, 2.5, -0.45, 0, 0.5, 0)
  antenna(t, -0.85, 2.18, 0.55, 1.7, 0.1)
  // gun: twin stacked autocannons with a shared shroud
  g.add(rbox(0.6, 0.6, 0.6, 0.08), 'paint', 0.9, 0, 0)
  g.add(rbox(1.0, 0.5, 0.34, 0.05), 'paint', 1.7, -0.06, 0)
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) g.add(rod(0.035, 0.035, 0.02, 'z', 8), 'rubber', 1.35 + i * 0.17, -0.06, s * 0.172)
  barrel(g, [[2.2, 3.1, 0.085, 'steel'], [3.05, 3.2, 0.12, 'steel']], 0.06, 3.2)
  g.add(rod(0.07, 0.07, 0.85, 'x', 12), 'steel', 2.6, -0.24, 0)
  g.add(rod(0.1, 0.1, 0.12, 'x', 12), 'steel', 3.02, -0.24, 0)
  g.add(rod(0.045, 0.045, 0.02, 'x', 10), 'rubber', 3.085, -0.24, 0)
  for (const x of [2.35, 2.75]) g.add(rbox(0.06, 0.42, 0.2, 0.02), 'steel', x, -0.12, 0)
  // ammunition feed
  for (let i = 0; i < 6; i++) g.add(rbox(0.1, 0.07, 0.16, 0.02), 'bright', 1.5 - i * 0.08, 0.2 + Math.sin(i * 0.5) * 0.04, 0.28 + i * 0.03, 0, 0, 0.2)
  return v
}

export const VEHICLES = [wedge, crawler, hover, walker]
