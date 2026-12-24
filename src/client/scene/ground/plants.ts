import * as THREE from 'three'
import { hash2 } from '../textures'

/** Collects thin leaves and small shapes, each corner coloured by hand. White corners take the colour of the plant they belong to. */
class Sprigs {
  pos: number[] = []; nrm: number[] = []; col: number[] = []; idx: number[] = []
  private v(x: number, y: number, z: number, n: [number, number, number], c: number[]): number {
    this.pos.push(x, y, z); this.nrm.push(...n); this.col.push(c[0], c[1], c[2])
    return this.pos.length / 3 - 1
  }
  /** A leaf from (x,z), leaning `lean` outward along `a`. */
  blade(x: number, z: number, a: number, h: number, w: number, lean: number, root: number[], tip: number[], segs = 3): void {
    const ox = Math.cos(a), oz = Math.sin(a), n: [number, number, number] = [ox * 0.35, 0.94, oz * 0.35]
    let prev = -1
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, half = w * (1 - t ** 1.6) + 0.004, c = root.map((r, i) => r + (tip[i] - r) * t)
      const px = x + ox * lean * t * t, pz = z + oz * lean * t * t, y = h * t * (1 - 0.18 * (lean / h) * t)
      const l = this.v(px - oz * half, y, pz + ox * half, n, c)
      this.v(px + oz * half, y, pz - ox * half, n, c)
      if (prev >= 0) this.idx.push(prev, prev + 1, l + 1, prev, l + 1, l)
      prev = l
    }
  }
  /** An open flower facing the sky. */
  bloom(x: number, y: number, z: number, r: number, petals: number, tilt: number): void {
    const white = [1, 1, 1], heart = [0.75, 0.5, 0.08]
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * 6.283 + tilt, b = a + (6.283 / petals) * 0.82, m = (a + b) / 2, up: [number, number, number] = [0, 1, 0]
      const c = this.v(x, y, z, up, white), p = this.v(x + Math.cos(a) * r * 0.8, y + r * 0.22, z + Math.sin(a) * r * 0.8, up, white)
      const q = this.v(x + Math.cos(m) * r * 1.12, y + r * 0.3, z + Math.sin(m) * r * 1.12, up, white), s = this.v(x + Math.cos(b) * r * 0.8, y + r * 0.22, z + Math.sin(b) * r * 0.8, up, white)
      this.idx.push(c, q, p, c, s, q)
    }
    const c = this.v(x, y + r * 0.28, z, [0, 1, 0], heart)
    const ring = [0, 1, 2, 3].map(i => this.v(x + Math.cos(i * 1.571) * r * 0.3, y + r * 0.12, z + Math.sin(i * 1.571) * r * 0.3, [0, 1, 0], heart))
    for (let i = 0; i < 4; i++) this.idx.push(c, ring[(i + 1) % 4], ring[i])
  }
  /** The brown club of a bulrush. */
  club(x: number, y: number, z: number, r: number, h: number): void {
    const c = [0.16, 0.085, 0.04], S = 5
    const rows = [0, 1].map(k => Array.from({ length: S }, (_, i) => { const a = (i / S) * 6.283; return this.v(x + Math.cos(a) * r, y + k * h, z + Math.sin(a) * r, [Math.cos(a), 0.3, Math.sin(a)], c) }))
    const top = this.v(x, y + h * 1.12, z, [0, 1, 0], c)
    for (let i = 0; i < S; i++) {
      const j = (i + 1) % S
      this.idx.push(rows[0][i], rows[1][i], rows[1][j], rows[0][i], rows[1][j], rows[0][j], rows[1][i], top, rows[1][j])
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex(this.idx)
    return g
  }
}

/** A loose clump of flowers on stems. */
export function flowerGeometry(): THREE.BufferGeometry {
  const g = new Sprigs(), r = (i: number, k: number) => hash2(i, k, 61)
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, d = 0.15 + Math.sqrt(i / 9) * 1.15, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.5 + r(i, 1) * 0.5
    g.blade(x, z, a, h, 0.025, 0.12, [0.06, 0.1, 0.03], [0.13, 0.2, 0.06], 1)
    g.blade(x, z, a + 2, h * 0.55, 0.05, 0.22, [0.06, 0.1, 0.03], [0.16, 0.24, 0.07], 2)
    g.bloom(x + Math.cos(a) * 0.12, h * 0.97, z + Math.sin(a) * 0.12, 0.13 + r(i, 2) * 0.07, 5, r(i, 3) * 6)
  }
  return g.build()
}

/** Tall reeds with a few bulrushes. */
export function reedGeometry(): THREE.BufferGeometry {
  const g = new Sprigs(), r = (i: number, k: number) => hash2(i, k, 62)
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4, d = Math.sqrt(i / 22) * 0.95
    g.blade(Math.cos(a) * d, Math.sin(a) * d, a + r(i, 1), 1.5 + r(i, 2) * 1.5, 0.055, 0.25 + r(i, 3) * 0.7, [0.09, 0.1, 0.035], [0.3, 0.29, 0.12], 3)
  }
  for (let i = 0; i < 4; i++) {
    const a = i * 1.9 + 0.5, x = Math.cos(a) * 0.4, z = Math.sin(a) * 0.4, h = 2.2 + r(i, 5) * 0.7
    g.blade(x, z, a, h, 0.025, 0.02, [0.1, 0.11, 0.04], [0.2, 0.17, 0.08], 1)
    g.club(x, h - 0.45, z, 0.075, 0.42)
  }
  return g.build()
}

type Sway = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }) => void

/** Flowers and reeds share this. The colour given to a plant goes to its white parts only, so stems stay green. */
export function sprigMaterial(sway: Sway): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 })
  mat.onBeforeCompile = shader => {
    sway(shader)
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
      vColor = vec4(color.rgb, 1.0);
      #ifdef USE_INSTANCING_COLOR
        // near black means the plant was burnt, and then all of it is
        float whole = max(step(0.98, min(color.r, min(color.g, color.b))), step(instanceColor.r + instanceColor.g + instanceColor.b, 0.2));
        vColor.rgb = mix(vColor.rgb, vColor.rgb * instanceColor.rgb, whole);
      #endif`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace(/gl_FrontFacing \? 1\.0 : - ?1\.0/, '1.0'))
  }
  return mat
}
