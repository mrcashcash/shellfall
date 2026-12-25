import * as THREE from 'three'
import { addAuthored, authored } from './authored'
import type { Hang } from './parts'
import { antenna, barrel, boltRow, box, Builder, grille, hatch, headlight, machineGun, plan, rbox, rod, slab, smokeBank, torus, trackSet, wheel } from './build'

export interface Vehicle { hull: Builder; turret: Builder; gun: Builder; fans: { b: Builder; at: [number, number, number] }[]; hover: boolean; /** shade worked out beforehand, for a vehicle loaded from a file */ shade?: THREE.Texture; /** where hull armour hangs, when the sides are not those of a box */ hang?: Hang; /** what stands in the gun's way on the stern: within `arc` degrees of dead astern the gun is drawn no lower than `lift` degrees */ clear?: { arc: number; lift: number }; /** how far ahead of the turret's middle the gun turns up and down, for a gun whose mantlet sits at the turret's face */ trunnion?: number; /** a walker's legs, each turning about its hip */ legs: { b: Builder; hip: [number, number, number]; foot: [number, number, number] }[]; /** where smoke comes out when the hull is holed, and the usual exhausts */ vents: [number, number, number][] }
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
  // the mantlet is at the turret's face, so the gun turns there: raised straight up it stays seated, and does not lift off the roof
  v.trunnion = 1.2
  const file = authored('wedge')
  if (file) {
    // the armour and its fittings come from the file; what turns, bends or shines is still made here
    v.shade = file.shade
    for (const s of [-1, 1]) {
      trackSet(h, s * 1.32, s, -2.15, 2.2, 6)
      h.lights.push([2.38, 1.12, s * 0.82])
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    antenna(t, -1.25, 1.95, 0.55, 1.9, 0.08)
    antenna(t, -1.25, 1.95, -0.58, 1.3, 0.05)
    t.add(box(0.04, 0.3, 1.1), 'beacon', -1.6, 1.68, 0, 0, 0, -0.36)
    return v
  }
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
  const file = authored('crawler')
  if (file) {
    // armour, suspension and fittings come from the file; the wheels turn, so they are still made here
    v.shade = file.shade
    for (const s of [-1, 1]) {
      for (const x of xs) wheel(h, x, 0.56, s * 1.42, 0.56, 0.5, true, s)
      h.lights.push([2.9, 1.1, s * 0.92])
      for (const z of [0.62, 0.9]) h.lights.push([2.46, 1.735, s * z])
      // marker strips either side of the spare wheel
      h.add(box(0.03, 0.16, 0.44), 'beacon', -2.47, 1.38, s * 0.86)
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    antenna(t, -1.3, 2.54, -0.6, 2.1, 0.06)
    return v
  }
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
  // the hull is rounded: armour stands on the rub rail along the straight middle of each side, as a bulwark to the deck
  v.hang = { band: [0.82, 1.12], runs: [{ axis: 'x', from: -1.0, to: 0.8, edge: 1.85, out: 1 }, { axis: 'x', from: -1.0, to: 0.8, edge: -1.85, out: -1 }] }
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
  // the blades of a thrust fan, which spin. The two fans hang off the stern, more than half below the deck, with the tops of their ducts
  // at 1.41: the level gun's underside passes at 1.6, so it swings over them, and over the low cabin, the whole way round, even dipped 3 degrees
  const thrustFan = (s: number): void => {
    const fan = new Builder()
    fan.add(rod(0.085, 0.085, 0.11, 'x', 10), 'steel')
    for (let i = 0; i < 5; i++) fan.add(rbox(0.028, 0.31, 0.13, 0.009), 'steel', 0, Math.cos(i * 1.2566) * 0.232, Math.sin(i * 1.2566) * 0.232, i * 1.2566 + 0.0, 0.45, 0)
    v.fans.push({ b: fan, at: [-2.84, 0.94, s * 1.0] })
  }
  const file = authored('hover')
  if (file) {
    // hull, skirt, ducts, turret and gun come from the file; the blades, the lights, the whips and what glows are still made here
    v.shade = file.shade
    for (const s of [-1, 1]) {
      h.lights.push([2.32, 1.245, s * 0.4])
      thrustFan(s)
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    h.add(plan(outline(2.31, 1.71), 0.05, 0.01), 'beacon', 0, 0.96, 0)
    // both whips stand on the turret's bin: on the cabin's roof the gun would sweep through one
    antenna(t, -0.78, 1.72, -0.3, 1.4, 0.1)
    antenna(t, -0.9, 1.72, 0.3, 1.1, 0.1)
    for (const x of [1.5, 1.9, 2.3, 2.7]) g.add(torus(0.2, 0.018, 'x'), 'beacon', x + 0.07, 0, 0)
    return v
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
  h.add(slab([[0.9, 1.14], [2.2, 1.14], [2.05, 1.32], [1.72, 1.47], [0.9, 1.47]], 1.5, 0.06), 'paint')
  h.add(rbox(0.04, 0.2, 1.2, 0.01), 'glass', 1.9, 1.395, 0, 0, 0, -0.55)
  for (const s of [-1, 1]) {
    h.add(rbox(0.5, 0.15, 0.03, 0.01), 'glass', 1.35, 1.365, s * 0.755)
    headlight(h, 2.3, 1.2, s * 0.55, 0.11)
    // railings
    h.limb([-1.9, 1.44, s * 1.5], [0.8, 1.44, s * 1.5], 0.028, 0.028, 'steel', false)
    for (const x of [-1.9, -1.0, -0.1, 0.8]) h.add(rod(0.02, 0.02, 0.3, 'y', 6), 'steel', x, 1.29, s * 1.5)
    // lift-fan intake on the deck
    h.add(rod(0.42, 0.42, 0.09, 'y', 20), 'steel', -0.1, 1.185, s * 1.0)
    grille(h, -0.1, 1.24, s * 1.0, 0.7, 0.7)
    // thrust duct hung off the stern on two arms, with a rudder behind it
    for (const k of [-1, 1]) h.add(rbox(1.5, 0.08, 0.07, 0.02), 'paint', -2.45, 1.095, s * 1.0 + k * 0.5)
    h.add(torus(0.43, 0.04, 'x'), 'paint', -2.97, 0.94, s * 1.0)
    h.add(new THREE.CylinderGeometry(0.445, 0.43, 0.52, 24, 1, true).rotateZ(-Math.PI / 2), 'duct', -2.97, 0.94, s * 1.0)
    h.add(rod(0.095, 0.06, 0.36, 'x', 12), 'steel', -3.09, 0.94, s * 1.0)
    for (let i = 0; i < 3; i++) h.limb([-3.04, 0.94, s * 1.0], [-3.04, 0.94 + Math.cos(i * 2.094) * 0.43, s * 1.0 + Math.sin(i * 2.094) * 0.43], 0.024, 0.04, 'steel')
    h.add(rbox(0.3, 0.88, 0.03, 0.01), 'paint', -3.5, 0.94, s * 1.0)
    h.add(rod(0.02, 0.02, 0.92, 'y', 6), 'steel', -3.35, 0.94, s * 1.0)
    h.add(new THREE.SphereGeometry(0.05, 8, 6), s < 0 ? 'red' : 'green', 1.2, 1.47, s * 0.7)
    thrustFan(s)
  }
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
  antenna(t, -0.75, 1.72, 0.45, 1.1, 0.1)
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
  // the legs own the corners: armour hangs on each flank of the pod, between the hips
  v.hang = { band: [0.85, 1.2], runs: [{ axis: 'x', from: -0.55, to: 0.55, edge: 0.98, out: 1 }, { axis: 'x', from: -0.55, to: 0.55, edge: -0.98, out: -1 }] }
  const file = authored('walker')
  if (file) {
    // the pod, its hip housings, the turret and the gun come from the file; the legs turn about their hips, so they are made here
    v.shade = file.shade
    for (const s of [-1, 1]) {
      h.lights.push([1.82, 1.3, s * 0.62])
      for (const f of [-1, 1]) {
        const hip: [number, number, number] = [f * 1.05, 1.2, s * 0.95]
        const knee: [number, number, number] = [f * 1.75, 1.75, s * 1.6]
        const ankle: [number, number, number] = [f * 2.0, 0.3, s * 1.95]
        const leg = new Builder()
        v.legs.push({ b: leg, hip, foot: ankle })
        const H = new THREE.Vector3(...hip), K = new THREE.Vector3(...knee), A = new THREE.Vector3(...ankle)
        const at = (p: THREE.Vector3): [number, number, number] => [p.x, p.y, p.z]
        // a limb's own up and side, turned the way `limb` turns its bars, so plates can be laid on its faces
        const faces = (a: THREE.Vector3, b: THREE.Vector3) => {
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize())
          return { up: new THREE.Vector3(0, 1, 0).applyQuaternion(q), side: new THREE.Vector3(0, 0, 1).applyQuaternion(q) }
        }
        const along = (a: THREE.Vector3, b: THREE.Vector3, k: number, up = 0, side = 0) => { const fc = faces(a, b); return a.clone().lerp(b, k).addScaledVector(fc.up, up).addScaledVector(fc.side, side) }
        const stud = (p: THREE.Vector3, n: THREE.Vector3) => leg.limb(at(p.clone().addScaledVector(n, -0.01)), at(p.clone().addScaledVector(n, 0.022)), 0.04, 0.04, 'bright', false)
        // the axis the knee bends about: level, and square to the way the leg reaches
        const axis = new THREE.Vector3(-(ankle[2] - hip[2]), 0, ankle[0] - hip[0]).normalize()
        const th = faces(H, K), sh = faces(K, A)

        // thigh: a collar where it leaves the hip, the box beam, a spine along its top and bolted armour on both flanks
        leg.limb(at(along(H, K, 0.22)), at(along(H, K, 0.4)), 0.36, 0.32, 'steel')
        leg.limb(hip, knee, 0.3, 0.26, 'paint')
        leg.limb(at(along(H, K, 0.3, 0.12)), at(along(H, K, 1, 0.12)), 0.12, 0.3, 'steel')
        for (const k of [-1, 1]) {
          leg.limb(at(along(H, K, 0.44, -0.01, k * 0.14)), at(along(H, K, 0.86, -0.01, k * 0.14)), 0.25, 0.035, 'paint')
          for (const t of [0.48, 0.65, 0.82]) for (const u of [-0.09, 0.07]) stud(along(H, K, t, u, k * 0.155), th.side.clone().multiplyScalar(k))
        }
        for (const t of [0.5, 0.7, 0.9]) leg.limb(at(along(H, K, t - 0.03, 0.19)), at(along(H, K, t + 0.03, 0.19)), 0.04, 0.2, 'steel')
        // knee: a ball on a pin with capped ends, under a cap of armour
        leg.add(new THREE.SphereGeometry(0.24, 14, 10), 'steel', knee[0], knee[1], knee[2])
        leg.limb(at(K.clone().addScaledVector(axis, -0.29)), at(K.clone().addScaledVector(axis, 0.29)), 0.24, 0.24, 'steel', false)
        for (const k of [-1, 1]) {
          leg.limb(at(K.clone().addScaledVector(axis, k * 0.29)), at(K.clone().addScaledVector(axis, k * 0.33)), 0.3, 0.3, 'paint', false)
          leg.limb(at(K.clone().addScaledVector(axis, k * 0.33)), at(K.clone().addScaledVector(axis, k * 0.36)), 0.1, 0.1, 'bright', false)
        }
        leg.add(rbox(0.3, 0.34, 0.3, 0.05), 'paint', knee[0] + f * 0.08, knee[1] + 0.1, knee[2] + s * 0.08)
        leg.add(rbox(0.2, 0.05, 0.2, 0.02), 'steel', knee[0] + f * 0.08, knee[1] + 0.28, knee[2] + s * 0.08)
        // shin: the beam, a guard down its front, a collar above the ankle
        leg.limb(knee, ankle, 0.22, 0.2, 'paint')
        leg.limb(at(along(K, A, 0.2, 0.115)), at(along(K, A, 0.72, 0.115)), 0.04, 0.25, 'paint')
        for (const t of [0.25, 0.46, 0.67]) for (const k of [-0.09, 0.09]) stud(along(K, A, t, 0.13, k), sh.up)
        leg.limb(at(along(K, A, 0.8)), at(along(K, A, 0.9)), 0.27, 0.25, 'steel')
        for (const k of [-1, 1]) leg.limb(at(along(K, A, 0.3, 0, k * 0.1)), at(along(K, A, 0.7, 0, k * 0.1)), 0.14, 0.03, 'steel')
        // hydraulic ram from thigh to shin, on a lug at each end
        const a: [number, number, number] = [hip[0] + (knee[0] - hip[0]) * 0.45, hip[1] + (knee[1] - hip[1]) * 0.45 - 0.2, hip[2] + (knee[2] - hip[2]) * 0.45]
        const c: [number, number, number] = [knee[0] + (ankle[0] - knee[0]) * 0.45, knee[1] + (ankle[1] - knee[1]) * 0.45, knee[2] + (ankle[2] - knee[2]) * 0.45 - s * 0.1]
        const mid: [number, number, number] = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2]
        leg.limb(a, mid, 0.12, 0.12, 'steel', false)
        leg.limb(mid, c, 0.06, 0.06, 'bright', false)
        const ram = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]).normalize()
        leg.limb(at(new THREE.Vector3(...mid).addScaledVector(ram, -0.05)), mid, 0.15, 0.15, 'steel', false)
        leg.limb(at(new THREE.Vector3(...a).addScaledVector(ram, 0.03)), at(new THREE.Vector3(...a).addScaledVector(ram, 0.07)), 0.15, 0.15, 'steel', false)
        leg.add(rbox(0.16, 0.2, 0.16, 0.03), 'steel', a[0], a[1] + 0.06, a[2])
        leg.add(new THREE.SphereGeometry(0.075, 10, 8), 'steel', c[0], c[1], c[2])
        // its hose, and a cable along the shin held by clips
        leg.limb([a[0], a[1] + 0.04, a[2] + s * 0.07], [mid[0], mid[1] + 0.03, mid[2] + s * 0.08], 0.03, 0.03, 'rubber', false)
        leg.limb([knee[0], knee[1] - 0.2, knee[2] + s * 0.14], [ankle[0], ankle[1] + 0.2, ankle[2] + s * 0.12], 0.035, 0.035, 'rubber', false)
        for (const t of [0.3, 0.55, 0.8]) leg.add(rbox(0.07, 0.04, 0.07, 0.01), 'steel', knee[0] + (ankle[0] - knee[0]) * t, knee[1] - 0.2 + (ankle[1] + 0.4 - knee[1]) * t, knee[2] + s * 0.14 + (ankle[2] - knee[2] - s * 0.02) * t)
        // ankle and a three-toed foot: each toe on a pin, with a claw of rubber
        leg.add(new THREE.SphereGeometry(0.17, 12, 8), 'steel', ankle[0], ankle[1], ankle[2])
        leg.add(rod(0.34, 0.42, 0.16, 'y', 14), 'steel', ankle[0], 0.08, ankle[2])
        leg.add(rod(0.2, 0.3, 0.14, 'y', 12), 'paint', ankle[0], 0.2, ankle[2])
        leg.add(torus(0.3, 0.025, 'y'), 'steel', ankle[0], 0.165, ankle[2])
        for (let i = 0; i < 6; i++) leg.add(rod(0.028, 0.028, 0.03, 'y', 6), 'bright', ankle[0] + Math.cos(i * 1.047 + 0.5) * 0.36, 0.165, ankle[2] + Math.sin(i * 1.047 + 0.5) * 0.36)
        for (let i = 0; i < 3; i++) {
          const d = Math.atan2(s, f) + (i - 1) * 0.8
          leg.add(rbox(0.5, 0.12, 0.2, 0.03), 'steel', ankle[0] + Math.cos(d) * 0.45, 0.07, ankle[2] + Math.sin(d) * 0.45, 0, -d, 0)
          leg.add(rbox(0.3, 0.04, 0.14, 0.015), 'paint', ankle[0] + Math.cos(d) * 0.5, 0.145, ankle[2] + Math.sin(d) * 0.5, 0, -d, 0)
          leg.add(rod(0.035, 0.035, 0.26, 'z', 8), 'bright', ankle[0] + Math.cos(d) * 0.3, 0.12, ankle[2] + Math.sin(d) * 0.3, 0, -d, 0)
          leg.add(rbox(0.12, 0.16, 0.16, 0.02), 'rubber', ankle[0] + Math.cos(d) * 0.72, 0.06, ankle[2] + Math.sin(d) * 0.72, 0, -d, 0)
        }
        // a spur behind the heel
        const back = Math.atan2(s, f) + Math.PI
        leg.add(rbox(0.3, 0.1, 0.16, 0.03), 'steel', ankle[0] + Math.cos(back) * 0.4, 0.06, ankle[2] + Math.sin(back) * 0.4, 0, -back, 0)
      }
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    h.add(box(0.04, 0.1, 1.2), 'beacon', -1.895, 1.615, 0, 0, 0, -0.785)
    antenna(t, -0.72, 2.2, 0.4, 1.7, 0.1)
    return v
  }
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

// ---------- 5. Bulwark: a tracked siege gun behind a dozer blade ----------

export function bulwark(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  v.vents = [[-2.1, 1.75, 0.6], [-2.1, 1.75, -0.6], [0.2, 2.3, 0.2]]
  // the mantlet is at the turret's face, so the gun turns there and stays seated when raised straight up
  v.trunnion = 1.45
  const file = authored('bulwark')
  if (file) {
    // the armour, the blade and their fittings come from the file; what turns, bends or shines is still made here
    v.shade = file.shade
    // in the file the exhausts stand at the rear corners, where the turret's bustle swings clear of them
    v.vents = [[-2.2, 2.0, 1.45], [-2.2, 2.0, -1.45], [0.2, 2.3, 0.2]]
    for (const s of [-1, 1]) {
      trackSet(h, s * 1.36, s, -2.2, 2.1, 5)
      h.lights.push([2.46, 1.3, s * 1.3])
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    antenna(t, -1.5, 2.35, 0.8, 1.6, 0.06)
    antenna(t, -1.5, 2.35, -0.8, 1.1, 0.04)
    h.add(box(0.04, 0.1, 1.5), 'beacon', -2.425, 1.3, 0)
    return v
  }
  for (const s of [-1, 1]) {
    trackSet(h, s * 1.36, s, -2.2, 2.1, 5)
    // deep skirts in three slabs, with a step cut into the middle one
    for (let i = 0; i < 3; i++) {
      const x = -1.45 + i * 1.45
      h.add(rbox(1.38, 0.62, 0.07, 0.02), 'paint', x, 0.86, s * 1.74)
      boltRow(h, [x - 0.55, 1.1, s * 1.785], [x + 0.55, 1.1, s * 1.785], 4, 'z')
    }
    h.add(rbox(4.5, 0.06, 0.78, 0.02), 'paint', -0.05, 1.2, s * 1.36)
    headlight(h, 2.2, 1.3, s * 0.8, 0.12)
    // arms that carry the blade
    h.limb([1.6, 0.75, s * 1.05], [2.75, 0.55, s * 1.05], 0.14, 0.16, 'steel', false)
    h.add(rod(0.1, 0.1, 0.24, 'z', 10), 'bright', 1.6, 0.75, s * 1.05)
    // upright exhaust stacks with rain caps
    h.add(rod(0.1, 0.1, 0.9, 'y', 12), 'steel', -2.1, 1.75, s * 0.6)
    h.add(rod(0.13, 0.13, 0.3, 'y', 12), 'steel', -2.1, 1.6, s * 0.6)
    h.add(rbox(0.26, 0.02, 0.2, 0.005), 'steel', -2.14, 2.24, s * 0.6, 0, 0, 0.35)
    grille(h, -1.5, 1.5, s * 0.5, 0.9, 0.7)
  }
  // hull: a tall box with a short steep nose
  h.add(slab([[-2.4, 0.42], [2.0, 0.42], [2.45, 0.85], [2.2, 1.46], [-2.4, 1.46]], 2.0, 0.05), 'paint')
  boltRow(h, [2.0, 1.48, -0.9], [2.0, 1.48, 0.9], 8, 'y')
  hatch(h, 1.5, 1.47, -0.5, 0.25)
  for (const z of [-0.7, -0.5, -0.3]) h.add(rbox(0.07, 0.07, 0.15, 0.01), 'glass', 2.12, 1.42, z, 0, 0, -0.2)
  // the blade: a curved plate with a cutting edge and ribs behind it
  for (let i = 0; i < 4; i++) h.add(rbox(0.1, 0.3, 3.5, 0.02), 'paint', 2.92 + Math.abs(i - 1.5) * 0.07 - 0.1, 0.25 + i * 0.27, 0, 0, 0, (i - 1.5) * 0.16)
  h.add(rbox(0.12, 0.1, 3.56, 0.01), 'steel', 2.98, 0.08, 0)
  for (const z of [-1.4, -0.47, 0.47, 1.4]) h.add(rbox(0.22, 0.9, 0.06, 0.01), 'steel', 2.74, 0.62, z)
  // tools and kit along the engine deck
  shovel(h, -0.8, 1.5, -0.85)
  crate(h, -0.7, 1.47, 0.7, 0.7, 0.2, 0.4)
  for (const z of [-0.3, 0.3]) jerryCan(h, -2.25, 1.47, z, Math.PI / 2)
  h.add(torus(0.1, 0.035, 'z'), 'steel', -2.48, 0.7, 0)
  h.add(box(0.04, 0.1, 1.5), 'beacon', -2.42, 1.3, 0)

  // turret: a slab-sided box with spaced plates hung off it
  t.add(rod(1.0, 1.0, 0.1, 'y', 28), 'steel', 0, 1.5, 0)
  t.add(plan([[1.35, 0.8], [1.35, -0.8], [0.9, -1.05], [-1.5, -1.05], [-1.75, -0.7], [-1.75, 0.7], [-1.5, 1.05], [0.9, 1.05]], 0.72, 0.05), 'paint', 0, 1.55, 0)
  t.add(rbox(2.2, 0.06, 1.7, 0.02), 'paint', -0.3, 2.3, 0)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      t.add(rbox(0.72, 0.56, 0.05, 0.02), 'paint', -1.1 + i * 0.78, 1.92, s * 1.2)
      for (const y of [1.74, 2.1]) t.add(rod(0.03, 0.03, 0.14, 'z', 6), 'steel', -1.1 + i * 0.78, y, s * 1.12)
    }
    smokeBank(t, 1.0, 2.36, s * 0.75, s, 3)
    t.add(torus(0.07, 0.02, 'x'), 'steel', -1.0, 2.35, s * 0.8)
  }
  // a square commander's box, periscope head and a searchlight
  t.add(rbox(0.6, 0.22, 0.6, 0.04), 'paint', -0.6, 2.44, -0.4)
  for (const a of [0, 1, 2, 3]) t.add(rbox(0.04, 0.08, 0.3, 0.005), 'glass', -0.6 + Math.cos(a * Math.PI / 2) * 0.31, 2.46, -0.4 + Math.sin(a * Math.PI / 2) * 0.31, 0, -a * Math.PI / 2, 0)
  hatch(t, -0.6, 2.55, -0.4, 0.22)
  hatch(t, -0.5, 2.33, 0.45, 0.25)
  t.add(rod(0.05, 0.05, 0.3, 'y', 8), 'steel', 0.6, 2.45, 0.55)
  t.add(rod(0.17, 0.14, 0.2, 'x', 14), 'steel', 0.62, 2.68, 0.55)
  t.add(rod(0.14, 0.14, 0.02, 'x', 14), 'lamp', 0.73, 2.68, 0.55)
  antenna(t, -1.55, 2.33, 0.8, 1.6, 0.06)
  // rear bustle: a rack of shell cases
  t.add(rbox(0.5, 0.5, 1.5, 0.03), 'steel', -2.0, 1.85, 0)
  for (let i = 0; i < 5; i++) t.add(rod(0.11, 0.11, 0.06, 'x', 12), 'bright', -2.27, 1.85, -0.56 + i * 0.28)
  // gun: a short fat howitzer with a slotted brake
  g.add(rbox(0.7, 0.8, 1.1, 0.1), 'paint', 1.35, 0, 0)
  g.add(rbox(0.3, 0.6, 0.8, 0.14), 'canvas', 1.75, 0, 0)
  barrel(g, [[1.6, 2.2, 0.27], [2.2, 2.7, 0.23], [2.7, 3.2, 0.3, 'steel']], 0.17, 3.2)
  for (const x of [2.82, 2.95, 3.08]) g.add(rbox(0.06, 0.2, 0.64, 0.01), 'rubber', x, 0, 0)
  g.add(torus(0.28, 0.025, 'x'), 'steel', 2.2, 0, 0)
  for (const s of [-1, 1]) g.add(rod(0.07, 0.07, 0.8, 'x', 10), 'bright', 2.0, 0.32, s * 0.2)
  return v
}

// ---------- 6. Rover: a six-wheeled scout car under a roll cage ----------

export function rover(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  const xs = [-1.6, 0, 1.6]
  v.vents = [[-2.15, 1.25, 0.55], [-2.15, 1.25, -0.55], [0.1, 2.1, 0.2]]
  const file = authored('rover')
  if (file) {
    // the body, its suspension and the gun mount come from the file; the six wheels turn, so they are still made here
    v.shade = file.shade
    for (const s of [-1, 1]) {
      for (const x of xs) wheel(h, x, 0.5, s * 1.3, 0.5, 0.42, true, s)
      h.lights.push([2.3, 1.02, s * 0.5])
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    // the marking sits on the armour panel between the rear wheels
    for (const s of [-1, 1]) h.add(rbox(0.5, 0.26, 0.02, 0.01), 'beacon', -0.9, 1.06, s * 0.9)
    antenna(h, -2.0, 1.32, 0.7, 2.1, 0.14)
    return v
  }
  for (const s of [-1, 1]) {
    for (const x of xs) {
      wheel(h, x, 0.5, s * 1.3, 0.5, 0.42, true, s)
      h.add(rod(0.06, 0.06, 0.5, 'z', 8), 'steel', x, 0.5, s * 0.92)
      // a long-travel wishbone and a coil over it
      h.limb([x, 0.5, s * 1.02], [x - 0.1, 0.85, s * 0.72], 0.07, 0.06, 'steel')
      for (let i = 0; i < 5; i++) h.add(torus(0.07, 0.015, 'y'), 'bright', x + 0.12, 0.62 + i * 0.07, s * 0.95)
      // cycle guards over each wheel
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.42
        h.add(rbox(0.25, 0.03, 0.46, 0.01), 'paint', x + Math.sin(a) * 0.6, 0.5 + Math.cos(a) * 0.6, s * 1.3, 0, 0, -a)
      }
    }
    // the cage: hoops over the crew and a rail down each side
    h.limb([1.1, 1.3, s * 0.8], [0.7, 1.75, s * 0.7], 0.05, 0.05, 'steel')
    h.limb([-1.3, 1.3, s * 0.8], [-1.1, 1.75, s * 0.7], 0.05, 0.05, 'steel')
    h.limb([0.7, 1.75, s * 0.7], [-1.1, 1.75, s * 0.7], 0.05, 0.05, 'steel')
    h.limb([1.1, 1.3, s * 0.8], [2.05, 1.0, s * 0.72], 0.04, 0.04, 'steel')
    // low side panel with a step and number plate
    h.add(rbox(2.6, 0.36, 0.05, 0.02), 'paint', -0.1, 1.05, s * 0.87)
    h.add(rbox(0.5, 0.26, 0.02, 0.01), 'beacon', -0.9, 1.06, s * 0.9)
    h.add(rbox(0.9, 0.04, 0.2, 0.01), 'steel', 0.8, 0.72, s * 0.95)
    headlight(h, 2.2, 1.02, s * 0.5, 0.12)
    h.add(rod(0.08, 0.08, 0.5, 'x', 10), 'steel', -2.15, 1.2, s * 0.55)
    h.add(rod(0.05, 0.05, 0.02, 'x', 10), 'rubber', -2.41, 1.2, s * 0.55)
    jerryCan(h, -1.75, 1.3, s * 0.62)
  }
  // hull: a narrow tub, long bonnet, flat rear deck
  h.add(slab([[-2.2, 0.62], [1.9, 0.62], [2.35, 0.85], [2.25, 1.08], [1.0, 1.32], [-2.2, 1.32]], 1.66, 0.05), 'paint')
  grille(h, 1.6, 1.24, 0, 0.7, 0.9)
  h.add(rbox(0.06, 0.3, 1.3, 0.01), 'steel', 2.42, 0.75, 0)
  h.add(torus(0.09, 0.03, 'z'), 'steel', 2.5, 0.7, 0)
  // a folded-down screen and the crossbars of the cage
  h.add(rbox(0.03, 0.26, 1.3, 0.005), 'glass', 1.02, 1.46, 0, 0, 0, -0.35)
  for (const x of [0.7, -1.1]) h.limb([x, 1.75, -0.7], [x, 1.75, 0.7], 0.05, 0.05, 'steel')
  // spare wheel lying on the rear deck, strapped down
  h.add(rod(0.46, 0.46, 0.3, 'y', 20), 'rubber', -1.55, 1.48, 0)
  h.add(rod(0.26, 0.26, 0.32, 'y', 14), 'steel', -1.55, 1.48, 0)
  h.add(box(1.0, 0.03, 0.06), 'canvas', -1.55, 1.64, 0)
  bedroll(h, -0.75, 1.46, 0, 1.2, 'z')
  antenna(h, -2.0, 1.32, 0.7, 2.1, 0.14)

  // turret: an open ring mount with a gun shield
  t.add(rod(0.7, 0.76, 0.14, 'y', 24), 'steel', 0, 1.43, 0)
  t.add(rod(0.6, 0.66, 0.36, 'y', 10), 'paint', 0, 1.66, 0)
  t.add(plan([[0.95, 0.75], [0.95, -0.75], [0.6, -0.95], [0.4, -0.95], [0.4, 0.95], [0.6, 0.95]], 0.75, 0.03), 'paint', 0, 1.5, 0)
  for (const s of [-1, 1]) {
    t.add(rbox(0.03, 0.14, 0.3, 0.005), 'glass', 0.97, 2.05, s * 0.4)
    // a three-tube launcher on each side
    t.add(rbox(0.7, 0.2, 0.36, 0.03), 'paint', -0.1, 1.95, s * 0.95)
    for (let i = 0; i < 3; i++) {
      t.add(rod(0.07, 0.07, 0.72, 'x', 10), 'steel', -0.1, 2.0, s * 0.95 + (i - 1) * 0.11)
      t.add(rod(0.045, 0.045, 0.02, 'x', 8), 'red', 0.27, 2.0, s * 0.95 + (i - 1) * 0.11)
    }
  }
  t.add(rbox(0.5, 0.3, 0.5, 0.05), 'canvas', -0.55, 1.95, 0)
  t.add(rod(0.03, 0.03, 0.5, 'y', 6), 'steel', -0.75, 2.15, 0.3)
  t.add(new THREE.SphereGeometry(0.08, 10, 8), 'glass', -0.75, 2.43, 0.3)
  // gun: a long slim cannon in a perforated jacket
  g.add(rbox(0.5, 0.36, 0.4, 0.06), 'paint', 0.95, 0, 0)
  g.add(rbox(0.7, 0.2, 0.26, 0.03), 'steel', 0.6, 0.02, 0)
  barrel(g, [[1.15, 2.3, 0.1, 'steel'], [2.3, 3.1, 0.07, 'steel'], [3.1, 3.2, 0.1, 'steel']], 0.05, 3.2)
  for (let i = 0; i < 7; i++) g.add(torus(0.105, 0.016, 'x'), 'rubber', 1.3 + i * 0.15, 0, 0)
  g.add(rbox(0.3, 0.26, 0.2, 0.03), 'paint', 0.9, -0.05, 0.3)
  g.add(rod(0.05, 0.05, 0.4, 'x', 10), 'glass', 1.0, 0.24, 0)
  return v
}

// ---------- 7. Manta: a delta-winged skimmer, its fans in a row across the stern ----------

export function manta(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  v.hover = true
  v.vents = [[0.6, 1.3, 1.0], [0.6, 1.3, -1.0], [-0.8, 1.3, 0]]
  // a delta has one straight edge, the stern: armour stands there, on the rail
  v.hang = { band: [0.8, 1.08], runs: [{ axis: 'z', from: -1.5, to: 1.5, edge: -2.44, out: -1 }] }
  const file = authored('manta')
  if (file) {
    // deck, skirt, ducts, turret and guns come from the file; the lamps shine and the antenna bends, so those are placed here
    v.shade = file.shade
    for (const s of [-1, 1]) h.lights.push([2.54, 1.12, s * 0.2])
    // four small fans in a row, each in its own duct: all of it is lower than the level guns, which swing over the stern freely. They spin, so they are made here
    for (const z of [-1.05, -0.35, 0.35, 1.05]) {
      const fan = new Builder()
      fan.add(rod(0.05, 0.05, 0.08, 'x', 10), 'steel')
      for (let i = 0; i < 5; i++) fan.add(rbox(0.02, 0.19, 0.075, 0.006), 'steel', 0, Math.cos(i * 1.2566) * 0.14, Math.sin(i * 1.2566) * 0.14, i * 1.2566, 0.45, 0)
      v.fans.push({ b: fan, at: [-1.72, 1.28, z] })
    }
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    // the whip stands on the turret's bin: on the hull the guns would sweep through it
    antenna(t, -0.93, 1.925, 0.2, 1.5, 0.12)
    return v
  }
  // built here it has one great fan, whose duct stands taller than the guns: turned astern they are carried over it and not through it
  v.clear = { arc: 45, lift: 40 }
  const fan = new Builder()
  fan.add(rod(0.12, 0.12, 0.14, 'x', 10), 'steel')
  for (let i = 0; i < 6; i++) fan.add(rbox(0.03, 0.62, 0.18, 0.01), 'steel', 0, Math.cos(i * 1.0472) * 0.36, Math.sin(i * 1.0472) * 0.36, i * 1.0472, 0.45, 0)
  v.fans.push({ b: fan, at: [-1.6, 1.98, 0] })
  // a blunt arrowhead, widest at the stern
  const delta = (k: number): [number, number][] => [[2.7, 0.25], [2.7, -0.25], [1.3, -1.05], [-1.7, -1.95], [-2.3, -1.7], [-2.3, 1.7], [-1.7, 1.95], [1.3, 1.05]].map(([x, z]) => [x * k, z * k] as [number, number])
  // skirt in rubber segments along each edge, then rail and deck
  const rim = delta(1.03)
  rim.forEach(([x, z], i) => {
    const [nx, nz] = rim[(i + 1) % rim.length], n = Math.max(1, Math.round(Math.hypot(nx - x, nz - z) / 0.42)), a = Math.atan2(nz - z, nx - x)
    for (let j = 0; j < n; j++) h.add(new THREE.SphereGeometry(0.3, 8, 8).scale(0.75, 1.15, 1), 'rubber', x + ((nx - x) * (j + 0.5)) / n, 0.42, z + ((nz - z) * (j + 0.5)) / n, 0, -a, 0)
  })
  h.add(plan(delta(1), 0.3, 0.05), 'rubber', 0, 0.45, 0)
  h.add(plan(delta(1.06), 0.1, 0.03), 'steel', 0, 0.75, 0)
  h.add(plan(delta(1), 0.26, 0.1), 'paint', 0, 0.84, 0)
  h.add(plan(delta(1.005), 0.05, 0.01), 'beacon', 0, 0.94, 0)
  // a raised spine from bow to fan
  h.add(slab([[-1.2, 1.08], [2.0, 1.08], [1.6, 1.3], [0.9, 1.42], [-1.2, 1.42]], 1.1, 0.08), 'paint')
  h.add(rbox(0.04, 0.2, 0.8, 0.01), 'glass', 1.78, 1.24, 0, 0, 0, -0.5)
  hatch(h, 1.15, 1.42, 0, 0.22)
  for (const s of [-1, 1]) {
    headlight(h, 2.45, 1.02, s * 0.3, 0.1)
    // lift intakes set into the wings
    for (const [x, z, r] of [[0.6, 1.0, 0.34], [-0.9, 1.25, 0.42]] as const) {
      h.add(rod(r, r, 0.12, 'y', 20), 'steel', x, 1.12, s * z)
      grille(h, x, 1.19, s * z, r * 1.5, r * 1.5)
    }
    // swept tail fins with a light at the tip
    h.add(slab([[-2.3, 1.08], [-1.2, 1.08], [-1.9, 2.3], [-2.4, 2.3]], 0.06, 0.01), 'paint', 0, 0, s * 1.55)
    h.add(new THREE.SphereGeometry(0.06, 8, 6), s < 0 ? 'red' : 'green', -2.15, 2.33, s * 1.55)
    h.limb([-1.5, 1.2, s * 0.95], [-1.75, 1.95, s * 0.5], 0.06, 0.1, 'steel')
    boltRow(h, [1.0, 1.1, s * 1.05], [-1.5, 1.1, s * 1.75], 7, 'y')
  }
  // the fan: one wide duct at the stern, with a rudder vane behind it
  h.add(torus(0.74, 0.08, 'x'), 'paint', -1.8, 1.98, 0)
  h.add(new THREE.CylinderGeometry(0.77, 0.74, 0.55, 28, 1, true).rotateZ(-Math.PI / 2), 'duct', -1.8, 1.98, 0)
  h.add(rod(0.14, 0.09, 0.45, 'x', 12), 'steel', -1.75, 1.98, 0)
  h.add(rbox(0.4, 0.5, 0.16, 0.03), 'paint', -1.75, 1.32, 0)
  for (const z of [-0.3, 0.3]) h.add(rbox(0.45, 1.3, 0.04, 0.01), 'paint', -2.4, 1.98, z)
  antenna(h, -1.0, 1.42, -0.4, 1.5, 0.12)

  // turret: a flat eight-sided drum
  t.add(rod(0.86, 0.92, 0.12, 'y', 28), 'steel', 0, 1.46, 0)
  t.add(rod(0.8, 0.92, 0.5, 'y', 8), 'paint', 0, 1.76, 0)
  t.add(rod(0.55, 0.8, 0.12, 'y', 8), 'paint', 0, 2.06, 0)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39
    t.add(rod(0.03, 0.03, 0.04, 'y', 6), 'bright', Math.cos(a) * 0.72, 2.03, Math.sin(a) * 0.72)
  }
  hatch(t, -0.2, 2.13, 0, 0.24)
  t.add(rbox(0.22, 0.16, 0.5, 0.03), 'steel', 0.35, 2.18, 0)
  for (const z of [-0.14, 0.14]) t.add(new THREE.SphereGeometry(0.07, 10, 8), 'glass', 0.46, 2.19, z)
  // gun: two barrels side by side under a shared cowl
  g.add(rbox(0.6, 0.4, 0.9, 0.08), 'paint', 1.0, 0, 0)
  g.add(rbox(0.9, 0.12, 0.7, 0.03), 'paint', 1.6, 0.14, 0)
  for (const s of [-1, 1]) {
    g.add(rod(0.1, 0.1, 1.2, 'x', 12), 'paint', 1.8, 0, s * 0.2)
    g.add(rod(0.075, 0.075, 1.0, 'x', 12), 'steel', 2.7, 0, s * 0.2)
    g.add(rod(0.1, 0.1, 0.14, 'x', 12), 'steel', 3.13, 0, s * 0.2)
    g.add(rod(0.05, 0.05, 0.02, 'x', 10), 'rubber', 3.205, 0, s * 0.2)
    g.add(torus(0.1, 0.014, 'x'), 'beacon', 2.4, 0, s * 0.2)
  }
  g.add(rbox(0.08, 0.1, 0.5, 0.01), 'steel', 2.6, 0, 0)
  return v
}

// ---------- 8. Strider: a six-legged pod that picks its way over anything ----------

export function strider(): Vehicle {
  const v = fresh(), h = v.hull, t = v.turret, g = v.gun
  v.vents = [[-1.25, 1.75, 0.35], [-1.25, 1.75, -0.35], [0.2, 1.75, 0.3]]
  // an egg has no flat side: one short run of armour stands behind the tail, where the body is nearest to straight
  v.hang = { band: [0.9, 1.2], runs: [{ axis: 'z', from: -0.45, to: 0.45, edge: -1.58, out: -1 }] }
  const file = authored('strider')
  if (file) {
    // the pod, its hip housings, the turret and the gun come from the file; the legs step, so they are still made here
    v.shade = file.shade
    for (const s of [-1, 1]) h.lights.push([1.42, 0.8, s * 0.3])
    addAuthored(file, 'hull', h)
    addAuthored(file, 'turret', t)
    addAuthored(file, 'gun', g)
    h.add(box(0.04, 0.1, 0.9), 'beacon', -1.425, 1.25, 0)
    antenna(t, -0.55, 2.1, 0.35, 1.5, 0.12)
    const order: [number, number][] = [[-1, 38], [-1, 90], [1, 38], [-1, 142], [1, 90], [1, 142]]
    for (const [s, deg] of order) {
      const a = (deg * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a) * s
      const hip: [number, number, number] = [c * 1.15, 1.0, n * 0.92]
      const knee: [number, number, number] = [c * 1.75, 1.95, n * 1.55]
      const ankle: [number, number, number] = [c * 2.35, 0.3, n * 2.2]
      const leg = new Builder()
      v.legs.push({ b: leg, hip, foot: ankle })
      // a point part of the way along a bone, pushed off it: `off` outward along the ground, `up` straight up
      const along = (p: [number, number, number], q: [number, number, number], k: number, off = 0, up = 0): [number, number, number] => [p[0] + (q[0] - p[0]) * k + c * off, p[1] + (q[1] - p[1]) * k + up, p[2] + (q[2] - p[2]) * k + n * off]
      const turn = -Math.atan2(n, c)
      leg.limb(hip, knee, 0.2, 0.17, 'paint')
      // thigh: two clamped bands, and a ram on its back that drives the knee
      for (const k of [0.56, 0.8]) leg.limb(along(hip, knee, k - 0.04), along(hip, knee, k + 0.04), 0.24, 0.24, 'steel')
      leg.limb(along(hip, knee, 0.5, -0.17, 0.02), along(hip, knee, 0.8, -0.15, 0.02), 0.1, 0.1, 'steel', false)
      leg.limb(along(hip, knee, 0.78, -0.15, 0.02), along(hip, knee, 1.02, -0.1, 0.06), 0.04, 0.04, 'bright', false)
      leg.limb(along(hip, knee, 0.5, 0.13, -0.06), along(hip, knee, 0.95, 0.13, -0.06), 0.03, 0.03, 'rubber', false)
      // knee: a ball between two bolted side plates, under a cap
      leg.add(new THREE.SphereGeometry(0.19, 12, 8), 'steel', knee[0], knee[1], knee[2])
      leg.add(rod(0.21, 0.21, 0.3, 'z', 14), 'paint', knee[0], knee[1], knee[2], 0, turn, 0)
      leg.add(rod(0.12, 0.12, 0.36, 'z', 12), 'steel', knee[0], knee[1], knee[2], 0, turn, 0)
      leg.add(rod(0.05, 0.05, 0.4, 'z', 6), 'bright', knee[0], knee[1], knee[2], 0, turn, 0)
      leg.add(rod(0.1, 0.1, 0.3, 'y', 8), 'bright', knee[0], knee[1] + 0.12, knee[2])
      leg.limb(knee, ankle, 0.14, 0.11, 'paint')
      // shin: an armoured greave over its upper half, a tendon cable down its back, a ram on its front
      leg.limb(along(knee, ankle, 0.14), along(knee, ankle, 0.55), 0.19, 0.19, 'paint')
      for (const k of [0.16, 0.53]) leg.limb(along(knee, ankle, k - 0.02), along(knee, ankle, k + 0.02), 0.22, 0.22, 'steel')
      leg.limb([knee[0] - c * 0.12, knee[1] - 0.1, knee[2] - n * 0.12], [ankle[0] - c * 0.1, ankle[1] + 0.25, ankle[2] - n * 0.1], 0.03, 0.03, 'rubber', false)
      leg.limb(along(knee, ankle, 0.5, 0.13), along(knee, ankle, 0.8, 0.1), 0.07, 0.07, 'steel', false)
      leg.limb(along(knee, ankle, 0.78, 0.1), along(knee, ankle, 0.97, 0.06), 0.035, 0.035, 'bright', false)
      leg.add(new THREE.SphereGeometry(0.12, 10, 8), 'steel', ankle[0], ankle[1], ankle[2])
      leg.add(rod(0.07, 0.07, 0.3, 'z', 10), 'steel', ankle[0], ankle[1], ankle[2], 0, turn, 0)
      // a spike of a foot on a broad rubber pad, with three toes
      leg.add(rod(0.12, 0.2, 0.26, 'y', 10), 'steel', ankle[0], 0.16, ankle[2])
      leg.add(rod(0.3, 0.34, 0.07, 'y', 14), 'rubber', ankle[0], 0.04, ankle[2])
      leg.add(rod(0.22, 0.22, 0.03, 'y', 14), 'steel', ankle[0], 0.085, ankle[2])
      for (let i = 0; i < 3; i++) {
        const b = -turn + (i - 1) * 0.9
        leg.add(rbox(0.3, 0.07, 0.12, 0.02), 'steel', ankle[0] + Math.cos(b) * 0.3, 0.05, ankle[2] + Math.sin(b) * 0.3, 0, -b, 0)
        leg.add(rod(0.025, 0.025, 0.03, 'y', 6), 'bright', ankle[0] + Math.cos(b) * 0.24, 0.11, ankle[2] + Math.sin(b) * 0.24)
      }
    }
    return v
  }
  // body: a flattened pod with a belt of rivets and a belly plate
  h.add(new THREE.SphereGeometry(1.2, 28, 16).scale(1.2, 0.56, 0.95), 'paint', 0, 1.08, 0)
  h.add(rod(1.0, 0.8, 0.14, 'y', 24), 'steel', 0, 0.5, 0)
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2
    h.add(rod(0.03, 0.03, 0.05, 'y', 6), 'bright', Math.cos(a) * 1.44, 1.1, Math.sin(a) * 1.14)
  }
  // a cluster of eyes at the bow and a feeler either side
  for (const [y, z, r] of [[1.2, 0, 0.16], [1.02, 0.28, 0.1], [1.02, -0.28, 0.1], [1.32, 0.3, 0.07], [1.32, -0.3, 0.07]] as const) {
    h.add(rod(r + 0.03, r + 0.03, 0.1, 'x', 12), 'steel', 1.36 - Math.abs(z) * 0.3, y, z)
    h.add(new THREE.SphereGeometry(r, 12, 8), z === 0 ? 'lamp' : 'glass', 1.42 - Math.abs(z) * 0.3, y, z)
  }
  for (const s of [-1, 1]) {
    headlight(h, 1.2, 0.8, s * 0.55, 0.09)
    h.limb([1.2, 1.35, s * 0.5], [2.0, 1.7, s * 0.75], 0.02, 0.02, 'steel', false)
    // twin exhaust stubs on the back
    h.add(rod(0.07, 0.07, 0.4, 'y', 10), 'steel', -1.25, 1.55, s * 0.35)
    h.add(rod(0.09, 0.09, 0.12, 'y', 10), 'steel', -1.25, 1.7, s * 0.35)
    // a pannier slung on each flank
    h.add(rbox(0.7, 0.3, 0.2, 0.04), 'canvas', -0.5, 0.82, s * 1.08)
    h.add(box(0.05, 0.32, 0.22), 'steel', -0.5, 0.82, s * 1.08)
  }
  h.add(box(0.04, 0.1, 0.9), 'beacon', -1.42, 1.1, 0)
  grille(h, -1.0, 1.52, 0, 0.5, 0.5)
  // legs: pushed in this order so that they step as two tripods
  const order: [number, number][] = [[-1, 38], [-1, 90], [1, 38], [-1, 142], [1, 90], [1, 142]]
  for (const [s, deg] of order) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a) * s
    const hip: [number, number, number] = [c * 1.15, 1.0, n * 0.92]
    const knee: [number, number, number] = [c * 1.75, 1.95, n * 1.55]
    const ankle: [number, number, number] = [c * 2.35, 0.3, n * 2.2]
    h.add(new THREE.SphereGeometry(0.26, 14, 10), 'steel', hip[0], hip[1], hip[2])
    h.add(torus(0.2, 0.04, 'y'), 'bright', hip[0], hip[1] + 0.2, hip[2])
    const leg = new Builder()
    v.legs.push({ b: leg, hip, foot: ankle })
    leg.limb(hip, knee, 0.2, 0.17, 'paint')
    leg.add(new THREE.SphereGeometry(0.19, 12, 8), 'steel', knee[0], knee[1], knee[2])
    leg.add(rod(0.1, 0.1, 0.3, 'y', 8), 'bright', knee[0], knee[1] + 0.12, knee[2])
    leg.limb(knee, ankle, 0.14, 0.11, 'paint')
    // a tendon cable down the back of the shin
    leg.limb([knee[0] - c * 0.12, knee[1] - 0.1, knee[2] - n * 0.12], [ankle[0] - c * 0.1, ankle[1] + 0.25, ankle[2] - n * 0.1], 0.03, 0.03, 'rubber', false)
    leg.add(new THREE.SphereGeometry(0.12, 10, 8), 'steel', ankle[0], ankle[1], ankle[2])
    // a spike of a foot on a broad rubber pad
    leg.add(rod(0.12, 0.2, 0.26, 'y', 10), 'steel', ankle[0], 0.16, ankle[2])
    leg.add(rod(0.3, 0.34, 0.07, 'y', 14), 'rubber', ankle[0], 0.04, ankle[2])
    for (let i = 0; i < 2; i++) leg.add(rbox(0.3, 0.07, 0.12, 0.02), 'steel', ankle[0] + Math.cos(a * s + (i - 0.5)) * 0.3, 0.05, ankle[2] + Math.sin(a * s + (i - 0.5)) * 0.3, 0, -(a * s + (i - 0.5)), 0)
  }

  // turret: a small dome with a ring of lenses
  t.add(rod(0.66, 0.72, 0.12, 'y', 24), 'steel', 0, 1.72, 0)
  t.add(new THREE.SphereGeometry(0.7, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.08, 0.8, 1), 'paint', 0, 1.76, 0)
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5
    t.add(rbox(0.05, 0.08, 0.2, 0.01), 'glass', Math.cos(a) * 0.72, 1.9, Math.sin(a) * 0.67, 0, -a, 0)
  }
  hatch(t, -0.2, 2.3, 0, 0.22)
  t.add(rod(0.03, 0.03, 0.34, 'y', 6), 'steel', -0.5, 2.3, -0.3)
  t.add(rbox(0.36, 0.14, 0.04, 0.01), 'steel', -0.5, 2.5, -0.3, 0, 0.6, 0)
  antenna(t, -0.55, 2.1, 0.35, 1.5, 0.12)
  // gun: three thin barrels bound in a triangle
  g.add(rbox(0.5, 0.44, 0.5, 0.08), 'paint', 0.8, 0, 0)
  g.add(rod(0.2, 0.17, 0.5, 'x', 14), 'paint', 1.25, 0, 0)
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2, y = Math.sin(a) * 0.085, z = Math.cos(a) * 0.085
    g.add(rod(0.05, 0.05, 1.75, 'x', 10), 'steel', 2.32, y, z)
    g.add(rod(0.03, 0.03, 0.02, 'x', 8), 'rubber', 3.205, y, z)
  }
  for (const x of [1.7, 2.3, 2.9]) g.add(rod(0.15, 0.15, 0.07, 'x', 14), 'steel', x, 0, 0)
  g.add(rod(0.16, 0.16, 0.1, 'x', 14), 'bright', 3.12, 0, 0)
  g.add(rbox(0.3, 0.2, 0.16, 0.03), 'paint', 0.95, -0.02, 0.32)
  return v
}

export const VEHICLES = [wedge, crawler, hover, walker, bulwark, rover, manta, strider]
