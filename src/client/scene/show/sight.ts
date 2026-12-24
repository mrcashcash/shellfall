interface P { x: number; y: number; z: number }

/** Whether the ground stands between an eye and a point: the straight line between them dips under the land somewhere on the way. */
export function hiddenBy(ground: (x: number, z: number) => number, from: P, to: P, steps = 28): boolean {
  for (let i = 1; i < steps; i++) {
    // the last stretch is left out: the ground a tank stands on does not hide it, and neither does a lip that only grazes the line
    const k = (i / steps) * 0.92
    if (from.y + (to.y - from.y) * k < ground(from.x + (to.x - from.x) * k, from.z + (to.z - from.z) * k) - 1.5) return true
  }
  return false
}
