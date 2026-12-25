import { boltRow, box, Builder, rbox, rod, torus } from './build'

/** The box a hull or a turret fills, in its own space: +x is forward, +y up. */
export interface Space { min: [number, number, number]; max: [number, number, number] }
/**
 * Where a vehicle's hull armour hangs, for bodies whose sides are not the sides of a box (a rounded hovercraft, a
 * delta, a pod between legs): each run goes from `from` to `to` along `axis`, standing out from `edge`, and all of
 * them share one band of height.
 */
export interface Hang { band: [number, number]; runs: { axis: 'x' | 'z'; from: number; to: number; edge: number; out: 1 | -1 }[] }

const whole = (n: number) => (Number.isInteger(n) ? n : 0)

/**
 * What a player has chosen to carry on the turret (see `TOPS` in ../looks). All hang off the back of the turret,
 * so they turn with it and never foul the gun.
 *   1  a stowage rack: a tube basket with a rolled tarp and a fuel can
 *   2  a sensor mast: a sight head on a pole, with a bracket and a cable
 *   3  command aerials: a radio set with two long whips, one flying a pennant
 */
export function topPart(n: number, t: Space): Builder | null {
  const kind = whole(n)
  if (kind < 1 || kind > 3) return null
  const b = new Builder(), back = t.min[0], width = t.max[2] - t.min[2], tall = t.max[1] - t.min[1]
  if (kind === 3) {
    const w = width * 0.5, boxTop = t.min[1] + tall * 0.3 + 0.3, x = back - 0.17
    // the set itself, in a case on the turret wall, with a lid and two clasps
    b.add(rbox(0.3, 0.3, w, 0.03), 'paint', x, boxTop - 0.15, 0)
    b.add(rbox(0.32, 0.03, w + 0.02, 0.01), 'steel', x, boxTop + 0.005, 0)
    for (const s of [-1, 1]) b.add(box(0.02, 0.07, 0.05), 'bright', x - 0.155, boxTop - 0.05, s * w * 0.28)
    // two whips of unequal height, leaning a little back as they do on the move
    for (const [s, rise, lean] of [[-1, 1.7, 0.2], [1, 1.25, 0.12]] as const) {
      const z = s * width * 0.36, foot = boxTop - 0.12, tip = t.max[1] + rise
      b.add(rbox(0.12, 0.05, 0.12, 0.015), 'steel', x, foot - 0.02, z) // bracket
      b.add(rod(0.03, 0.04, 0.2, 'y', 8), 'rubber', x, foot + 0.1, z) // the sprung base
      b.add(torus(0.036, 0.01, 'y'), 'steel', x, foot + 0.2, z)
      b.limb([x, foot + 0.2, z], [x - lean, tip, z], 0.022, 0.01, 'steel', false)
      const run = Math.abs(z) - w / 2
      b.add(rod(0.008, 0.008, run, 'z', 5), 'rubber', x, foot + 0.02, s * (w / 2 + run / 2)) // feed cable to the set
      // a small pennant on the taller one, so the troop can find its leader
      if (s < 0) b.add(box(0.26, 0.11, 0.008), 'canvas', x - lean * 0.93 - 0.13, tip - 0.16, z)
    }
    return b
  }
  if (kind === 1) {
    const w = width * 0.78, deep = 0.5, low = t.min[1] + tall * 0.15, high = Math.min(t.max[1] - 0.05, low + 0.42), x0 = back - deep, x1 = back - 0.02
    // floor of slats, then the rail round the top
    for (let i = 0; i < 4; i++) b.add(box(deep, 0.025, 0.05), 'steel', (x0 + x1) / 2, low, -w / 2 + 0.06 + (i * (w - 0.12)) / 3)
    for (const y of [low, high]) {
      b.add(rod(0.022, 0.022, w, 'z', 8), 'steel', x0, y, 0)
      for (const s of [-1, 1]) b.add(rod(0.022, 0.022, deep, 'x', 8), 'steel', (x0 + x1) / 2, y, (s * w) / 2)
    }
    for (const s of [-1, 1]) for (const x of [x0, (x0 + x1) / 2]) b.add(rod(0.02, 0.02, high - low, 'y', 8), 'steel', x, (low + high) / 2, (s * w) / 2)
    for (let i = 1; i < 4; i++) b.add(rod(0.016, 0.016, high - low, 'y', 6), 'steel', x0, (low + high) / 2, -w / 2 + (i * w) / 4)
    // the load: a rolled tarp across the back, a can beside it
    const roll = Math.min(0.13, (high - low) * 0.42)
    b.add(rod(roll, roll, w * 0.6, 'z', 10), 'canvas', x0 + roll + 0.04, low + roll + 0.02, -w * 0.14)
    for (const k of [-0.3, 0.06]) b.add(torus(roll + 0.006, 0.012, 'z'), 'rubber', x0 + roll + 0.04, low + roll + 0.02, -w * 0.14 + k * w)
    b.add(rbox(0.17, Math.min(0.34, high - low - 0.02), 0.26, 0.03), 'green', x1 - 0.14, low + Math.min(0.34, high - low - 0.02) / 2 + 0.02, w * 0.3)
    return b
  }
  const z = width * 0.28, x = back - 0.09, foot = t.min[1] + tall * 0.25, top = t.max[1] + 0.75
  b.add(rbox(0.16, 0.2, 0.2, 0.02), 'steel', back - 0.07, foot + 0.1, z) // bracket on the turret wall
  b.add(rod(0.035, 0.045, top - foot, 'y', 10), 'steel', x, (top + foot) / 2, z)
  b.add(torus(0.05, 0.012, 'y'), 'steel', x, foot + (top - foot) * 0.55, z)
  // the head: a housing with a lens looking forward, and a small shade over it
  b.add(rbox(0.2, 0.2, 0.26, 0.03), 'paint', x, top + 0.08, z)
  b.add(rod(0.07, 0.07, 0.03, 'x', 12), 'glass', x + 0.105, top + 0.09, z)
  b.add(rbox(0.26, 0.02, 0.3, 0.008), 'steel', x + 0.02, top + 0.2, z)
  // the cable down the pole
  b.add(rod(0.012, 0.012, top - foot - 0.1, 'y', 5), 'rubber', x - 0.045, (top + foot) / 2, z)
  return b
}

/**
 * What a player has bolted to the hull (see `GEARS` in ../looks).
 *   1  armour skirts: plates hung along the sides
 *   2  cage armour: a fence of slats stood off from the sides
 *   3  sandbags: two courses of filled bags on a shelf, as crews pile on in the field
 * A walker's sides belong to its legs, so there the same armour goes across the nose and the tail.
 */
export function gearPart(n: number, h: Space, legged: boolean, hang?: Hang): Builder | null {
  const kind = whole(n)
  if (kind < 1 || kind > 3) return null
  const b = new Builder(), tall = h.max[1] - h.min[1]
  const off = kind === 1 ? 0.07 : kind === 2 ? 0.24 : 0.12
  // a band at about wheel-top height, never a wall: tall bodies do not get taller plates
  const y0 = hang ? hang.band[0] : h.min[1] + tall * 0.34, high = hang ? hang.band[1] - hang.band[0] : Math.min(tall * 0.4, 0.5), y1 = y0 + high, mid = (y0 + y1) / 2
  /** one run of armour from `a` to `b` along `axis`, standing `off` beyond `edge` */
  const run = (axis: 'x' | 'z', a: number, c: number, edge: number, out: number) => {
    const len = c - a, at = edge + out * off, centre = (a + c) / 2
    const put = (geo: Parameters<Builder['add']>[0], mat: Parameters<Builder['add']>[1], along: number, y: number, across = at) =>
      axis === 'x' ? b.add(geo, mat, along, y, across) : b.add(geo, mat, across, y, along)
    if (kind === 1) {
      const count = Math.max(2, Math.round(len / 0.9)), w = len / count
      for (let i = 0; i < count; i++) {
        const p = a + w * (i + 0.5)
        put(axis === 'x' ? rbox(w - 0.04, high, 0.05, 0.02) : rbox(0.05, high, w - 0.04, 0.02), 'paint', p, mid)
        const bolt = at + out * 0.03
        if (axis === 'x') boltRow(b, [p - w * 0.32, y1 - 0.07, bolt], [p + w * 0.32, y1 - 0.07, bolt], 3, 'z')
        else boltRow(b, [bolt, y1 - 0.07, p - w * 0.32], [bolt, y1 - 0.07, p + w * 0.32], 3, 'x')
      }
      // the rail they hang from
      put(axis === 'x' ? box(len, 0.04, 0.03) : box(0.03, 0.04, len), 'steel', centre, y1 + 0.01, edge + out * 0.035)
      return
    }
    if (kind === 3) {
      const deep = 0.2, bag = high / 2, count = Math.max(3, Math.round(len / 0.55)), w = len / count
      // the shelf they sit on, and a strap rail to keep them there
      put(axis === 'x' ? box(len, 0.03, deep + 0.03) : box(deep + 0.03, 0.03, len), 'steel', centre, y0 + 0.015, edge + (out * (deep + 0.03)) / 2)
      put(axis === 'x' ? box(len, 0.025, 0.015) : box(0.015, 0.025, len), 'steel', centre, y0 + bag, at + out * (deep / 2 + 0.005))
      // laid like bricks: the upper course sits over the joints of the lower
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i < count - row; i++) {
          const p = a + w * (i + 0.5 + row * 0.5), sag = ((i * 7 + row * 3) % 5) * 0.006
          put(axis === 'x' ? rbox(w - 0.02, bag - sag, deep, 0.07) : rbox(deep, bag - sag, w - 0.02, 0.07), 'canvas', p, y0 + 0.03 + bag * (row + 0.5) - sag / 2, at - out * row * 0.015)
        }
      }
      return
    }
    const bars = 5, posts = Math.max(3, Math.round(len / 0.8) + 1)
    for (let i = 0; i < bars; i++) put(axis === 'x' ? box(len, 0.035, 0.02) : box(0.02, 0.035, len), 'steel', centre, y0 + (high * i) / (bars - 1))
    for (let i = 0; i < posts; i++) {
      const p = a + 0.03 + ((len - 0.06) * i) / (posts - 1)
      put(box(0.035, high + 0.05, 0.035), 'steel', p, mid, at - out * 0.02)
      // standoffs back to the hull, top and bottom
      for (const y of [y0 + high * 0.15, y1 - high * 0.15]) {
        const arm = off - 0.02
        put(axis === 'x' ? box(0.03, 0.03, arm) : box(arm, 0.03, 0.03), 'steel', p, y, edge + (out * arm) / 2)
      }
    }
  }
  if (hang) for (const r of hang.runs) run(r.axis, r.from, r.to, r.edge, r.out)
  else if (legged) {
    const half = (h.max[2] - h.min[2]) * 0.36
    run('z', -half, half, h.max[0], 1)
    run('z', -half, half, h.min[0], -1)
  } else {
    const a = h.min[0] + (h.max[0] - h.min[0]) * 0.1, c = h.max[0] - (h.max[0] - h.min[0]) * 0.12
    run('x', a, c, h.max[2], 1)
    run('x', a, c, h.min[2], -1)
  }
  return b
}
