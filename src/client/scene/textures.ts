import * as THREE from 'three'

/** Small integer hash -> [0,1). Deterministic, so every client grows the same world. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const smooth = (t: number) => t * t * (3 - 2 * t)

/** Value noise over the plane, for things placed in world space (biomes, forests). */
export function worldNoise(x: number, y: number, seed = 0): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), tx = smooth(x - x0), ty = smooth(y - y0)
  const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed), c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed)
  return a + (b - a) * tx + (c + (d - c) * tx - (a + (b - a) * tx)) * ty
}

export function worldFbm(x: number, y: number, seed = 0): number {
  return worldNoise(x, y, seed) * 0.5 + worldNoise(x * 2.1, y * 2.1, seed + 1) * 0.3 + worldNoise(x * 4.3, y * 4.3, seed + 2) * 0.2
}

/** Tileable fractal noise, values 0..1, as a size x size field. */
export function tileNoise(size: number, seed: number, octaves: [number, number][] = [[4, 1], [8, 0.5], [16, 0.25], [32, 0.13], [64, 0.07]]): Float32Array {
  const out = new Float32Array(size * size)
  let total = 0
  for (const [cells, amp] of octaves) {
    total += amp
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells, y0 = Math.floor(fy), ty = smooth(fy - y0)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, x0 = Math.floor(fx), tx = smooth(fx - x0)
        const a = hash2(x0 % cells, y0 % cells, seed + cells), b = hash2((x0 + 1) % cells, y0 % cells, seed + cells)
        const c = hash2(x0 % cells, (y0 + 1) % cells, seed + cells), d = hash2((x0 + 1) % cells, (y0 + 1) % cells, seed + cells)
        out[y * size + x] += amp * (a + (b - a) * tx + (c + (d - c) * tx - (a + (b - a) * tx)) * ty)
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= total
  return out
}

function finish(data: Uint8Array, size: number, color: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.generateMipmaps = true
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.anisotropy = 8
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.needsUpdate = true
  return t
}

/** Greyscale texture mapping the field to [lo,hi]; used as a brightness multiplier. */
export function grayTexture(field: Float32Array, size: number, lo: number, hi: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < field.length; i++) {
    const v = Math.round((lo + (hi - lo) * field[i]) * 255)
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v
    data[i * 4 + 3] = 255
  }
  return finish(data, size, false)
}

/** Tangent-space normal map from a tileable height field. */
export function normalTexture(field: Float32Array, size: number, strength: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => field[((y + size) % size) * size + ((x + size) % size)]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength
      const len = Math.hypot(dx, dy, 1), i = (y * size + x) * 4
      data[i] = Math.round((-dx / len * 0.5 + 0.5) * 255)
      data[i + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255)
      data[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255)
      data[i + 3] = 255
    }
  }
  return finish(data, size, false)
}

let puff: THREE.Texture | null = null
/** A soft, lumpy billboard used for every smoke and fire particle. */
export function puffTexture(): THREE.Texture {
  if (puff) return puff
  const size = 128
  const n = tileNoise(size, 91, [[3, 1], [6, 0.6], [12, 0.35], [24, 0.2]])
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5, dy = (y + 0.5) / size - 0.5
      const r = Math.hypot(dx, dy) * 2
      const edge = Math.max(0, 1 - r)
      const a = Math.min(1, Math.max(0, Math.pow(edge, 1.4) * 1.7 * (0.3 + n[y * size + x] * 1.1) - 0.1))
      const i = (y * size + x) * 4
      const shade = Math.round((0.72 + n[y * size + x] * 0.28) * 255)
      data[i] = data[i + 1] = data[i + 2] = shade
      data[i + 3] = Math.round(smooth(a) * 255)
    }
  }
  puff = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  puff.magFilter = THREE.LinearFilter
  puff.minFilter = THREE.LinearMipmapLinearFilter
  puff.generateMipmaps = true
  puff.needsUpdate = true
  return puff
}

let camo: { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } | null = null
/** Shared vehicle paint: camouflage blotches, chipped and grimy, with a fine surface grain. */
export function paintTextures(): { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture } {
  if (camo) return camo
  const size = 256
  const big = tileNoise(size, 7, [[3, 1], [6, 0.5], [12, 0.2]])
  const grime = tileNoise(size, 13, [[8, 1], [16, 0.6], [32, 0.4], [64, 0.3]])
  const fine = tileNoise(size, 29, [[32, 1], [64, 0.8], [128, 0.6]])
  const lum = new Float32Array(size * size), rough = new Float32Array(size * size)
  for (let i = 0; i < lum.length; i++) {
    const blotch = big[i] > 0.56 ? 0.58 : big[i] > 0.44 ? 0.8 : 1
    const dirt = 1 - Math.max(0, grime[i] - 0.55) * 1.3
    const chip = fine[i] > 0.74 && grime[i] > 0.5 ? 1.35 : 1
    lum[i] = Math.min(1, blotch * dirt * chip * (0.92 + fine[i] * 0.16))
    rough[i] = Math.min(1, 0.42 + grime[i] * 0.45 - (chip > 1 ? 0.25 : 0))
  }
  camo = { map: grayTexture(lum, size, 0, 1), normal: normalTexture(fine, size, 2.2), rough: grayTexture(rough, size, 0, 1) }
  return camo
}

export type Surface = 'grass' | 'rock' | 'dirt' | 'sand' | 'snow' | 'char'

const surfaces = new Map<Surface, THREE.DataTexture>()
/** A tileable colour texture for one kind of ground, generated here so nothing has to be downloaded. */
export function surfaceTexture(kind: Surface): THREE.DataTexture {
  const have = surfaces.get(kind)
  if (have) return have
  const size = 512, seed = 100 + kind.charCodeAt(0) * 7 + kind.length
  const broad = tileNoise(size, seed, [[4, 1], [8, 0.6], [16, 0.4]])
  const mid = tileNoise(size, seed + 1, [[16, 1], [32, 0.7], [64, 0.5]])
  const fine = tileNoise(size, seed + 2, [[64, 1], [128, 0.8], [256, 0.6]])
  const data = new Uint8Array(size * size * 4)
  const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  const cl = (v: number) => Math.min(1, Math.max(0, v))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x, b = broad[i], m = mid[i], f = fine[i]
      let c: number[]
      if (kind === 'grass') {
        // blades: stretched fine noise sampled along a wobbling direction
        const blade = fine[((y + Math.round(m * 9)) % size) * size + ((x + Math.round(f * 5)) % size)]
        c = mix([0.13, 0.22, 0.07], [0.36, 0.47, 0.16], cl(blade * 1.5 - 0.25))
        c = mix(c, [0.46, 0.44, 0.2], cl((b - 0.55) * 2.2))
        c = mix(c, [0.07, 0.12, 0.04], cl((0.42 - m) * 2.5))
      } else if (kind === 'rock') {
        const crack = 1 - Math.abs(m * 2 - 1), strata = 0.5 + 0.5 * Math.sin((y / size) * Math.PI * 2 * 9 + b * 14)
        c = mix([0.17, 0.15, 0.13], [0.42, 0.38, 0.33], cl(b * 0.7 + f * 0.5 + strata * 0.12 - 0.1))
        c = mix(c, [0.06, 0.055, 0.05], cl((crack - 0.9) * 9))
        c = mix(c, [0.45, 0.47, 0.3], cl((f - 0.7) * 3) * cl((b - 0.5) * 3))
      } else if (kind === 'dirt') {
        c = mix([0.25, 0.17, 0.1], [0.5, 0.38, 0.25], cl(b * 0.6 + m * 0.6 - 0.1))
        c = mix(c, [0.66, 0.6, 0.5], cl((f - 0.72) * 6))
        c = mix(c, [0.14, 0.1, 0.06], cl((0.3 - f) * 5))
      } else if (kind === 'sand') {
        const ripple = 0.5 + 0.5 * Math.sin((x / size) * Math.PI * 2 * 22 + b * 16 + m * 3)
        c = mix([0.62, 0.52, 0.36], [0.87, 0.79, 0.6], cl(ripple * 0.55 + b * 0.35 + f * 0.25 - 0.05))
        c = mix(c, [0.4, 0.33, 0.24], cl((f - 0.78) * 7))
      } else if (kind === 'snow') {
        c = mix([0.74, 0.8, 0.9], [0.98, 0.98, 1], cl(b * 0.8 + m * 0.5 - 0.1))
        c = mix(c, [1, 1, 1], cl((f - 0.7) * 4))
      } else {
        const crack = 1 - Math.abs(m * 2 - 1)
        c = mix([0.035, 0.03, 0.028], [0.16, 0.14, 0.13], cl(b * 0.7 + f * 0.6 - 0.2))
        c = mix(c, [0.42, 0.4, 0.38], cl((f - 0.74) * 5) * cl(b * 1.6))
        c = mix(c, [0.01, 0.01, 0.01], cl((crack - 0.9) * 9))
      }
      // stored as sRGB bytes
      data[i * 4] = Math.round(Math.pow(cl(c[0]), 1 / 2.2) * 255)
      data[i * 4 + 1] = Math.round(Math.pow(cl(c[1]), 1 / 2.2) * 255)
      data[i * 4 + 2] = Math.round(Math.pow(cl(c[2]), 1 / 2.2) * 255)
      data[i * 4 + 3] = 255
    }
  }
  const t = finish(data, size, true)
  surfaces.set(kind, t)
  return t
}
