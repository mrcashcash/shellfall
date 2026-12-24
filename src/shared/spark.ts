/** Rounds a coordinate to one decimal place, so paths stay short. */
function round1(n: number): number {
  const r = Math.round(n * 10) / 10
  return r === 0 ? 0 : r
}

/**
 * The points of a small line chart (a sparkline) inside a width x height
 * SVG box, one per value, used to draw a player's rank points over their
 * last matches. The largest value sits at the top, the smallest at the
 * bottom, and a single value is drawn as a flat line across the middle.
 */
export function sparkPoints(
  values: readonly number[],
  width: number,
  height: number,
  pad = 2,
): { x: number; y: number }[] {
  if (values.length === 0) return []

  const left = pad
  const right = width - pad
  const top = pad
  const bottom = height - pad
  const middle = round1(height / 2)

  if (values.length === 1) {
    return [
      { x: round1(left), y: middle },
      { x: round1(right), y: middle },
    ]
  }

  // A value that is not a real number repeats the last real one, or 0.
  const clean: number[] = []
  let last = 0
  for (const v of values) {
    if (Number.isFinite(v)) last = v
    clean.push(last)
  }

  let min = clean[0]
  let max = clean[0]
  for (const v of clean) {
    if (v < min) min = v
    if (v > max) max = v
  }
  const range = max - min
  const flat = !(range > 0) || !Number.isFinite(range)
  const steps = clean.length - 1

  return clean.map((v, i) => ({
    x: round1(left + ((right - left) * i) / steps),
    y: flat ? middle : round1(bottom - ((v - min) / range) * (bottom - top)),
  }))
}

/**
 * The SVG path ("d" attribute) of the sparkline for the given values:
 * 'M x y' for the first point then ' L x y' for each later one, or ''
 * when there is nothing to draw.
 */
export function sparkPath(
  values: readonly number[],
  width: number,
  height: number,
  pad = 2,
): string {
  return sparkPoints(values, width, height, pad)
    .map((p, i) => `${i === 0 ? 'M' : ' L'} ${p.x} ${p.y}`)
    .join('')
}
