export interface Rng {
  /** uniform in [0,1) */
  next(): number
  /** uniform in [a,b) */
  range(a: number, b: number): number
  /** integer in [a,b], both inclusive */
  int(a: number, b: number): number
  /** value that, passed to makeRng, continues this sequence */
  state(): number
}

/** mulberry32: small, fast, and its whole state is one 32-bit integer. */
export function makeRng(seed: number): Rng {
  let s = seed >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    state: () => s,
  }
}
