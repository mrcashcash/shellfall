import { boltRow, box, Builder, rbox, rod, torus } from './build'

/** The box a hull or a turret fills, in its own space: +x is forward, +y up. */
export interface Space { min: [number, number, number]; max: [number, number, number] }

const whole = (n: number) => (Number.isInteger(n) ? n : 0)

/**
 * What a player has chosen to carry on the turret (see `TOPS` in ../looks). Both hang off the back of the turret,
 * so they turn with it and never foul the gun.
 *   1  a stowage rack: a tube basket with a rolled tarp and a fuel can
 *   2  a sensor mast: a sight head on a pole, with a bracket and a cable
 */
export function topPart(n: number, t: Space): Builder | null {
  const kind = whole(n)
  if (kind !== 1 && kind !== 2) return null
  const b = new Builder(), back = t.min[0], width = t.max[2] - t.min[2], tall = t.max[1] - t.min[1]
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
 * A walker's sides belong to its legs, so there the same armour goes across the nose and the tail.
 */
export function gearPart(n: number, h: Space, legged: boolean): Builder | null {
  const kind = whole(n)
  if (kind !== 1 && kind !== 2) return null
  const b = new Builder(), tall = h.max[1] - h.min[1]
  const off = kind === 1 ? 0.07 : 0.24
  // a band at about wheel-top height, never a wall: tall bodies do not get taller plates
  const high = Math.min(tall * 0.4, 0.5), y0 = h.min[1] + tall * 0.34, y1 = y0 + high, mid = (y0 + y1) / 2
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
  if (legged) {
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
