import * as THREE from 'three'
import { hash2 } from './textures'

/** Where each picture sits in the foliage sheet: [u0, v0, u1, v1]. */
type Rect = [number, number, number, number]
const NEEDLE: Rect = [0.012, 0.512, 0.488, 0.988]
const LEAF: Rect = [0.512, 0.512, 0.988, 0.988]
const BARK: Rect = [0.02, 0.03, 0.72, 0.47]
const GREEN: Rect = [0.79, 0.05, 0.97, 0.45]

const seeded = (seed: number) => { let i = 0; return () => hash2(i++, 17, seed) }

/** One sheet holding a fir bough, a spray of leaves, bark and a patch of dense leaf, so every tree draws with one material. */
export function foliageTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 1024
  const g = c.getContext('2d')!
  g.scale(2, 2)
  g.lineCap = 'round'
  const rnd = seeded(91)

  // fir bough: base at the bottom of its cell, tip at the top
  const needles = (x0: number, y0: number, x1: number, y1: number, light: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0), ax = (x1 - x0) / len, ay = (y1 - y0) / len
    g.strokeStyle = `hsl(28 30% ${10 + light * 8}%)`
    g.lineWidth = 1.6
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke()
    for (let d = 0; d < len; d += 1.7) {
      for (const s of [-1, 1]) {
        const a = (0.75 + rnd() * 0.5) * s, n = 4 + rnd() * 5
        const dx = ax * Math.cos(a) - ay * Math.sin(a), dy = ax * Math.sin(a) + ay * Math.cos(a)
        g.strokeStyle = `hsl(${84 + rnd() * 40} ${18 + rnd() * 13}% ${11 + light * 18 + rnd() * 9}%)`
        g.lineWidth = 1.1 + rnd() * 0.7
        g.beginPath(); g.moveTo(x0 + ax * d, y0 + ay * d); g.lineTo(x0 + ax * d + dx * n, y0 + ay * d + dy * n); g.stroke()
      }
    }
  }
  for (let t = 0.02; t < 0.94; t += 0.058) {
    const y = 250 - t * 236, half = 112 * Math.pow(1 - t, 0.75) * Math.min(1, 0.35 + t * 6)
    for (const s of [-1, 1]) {
      const a = 0.85 + rnd() * 0.3
      const twig = half * (0.62 + rnd() * 0.42)
      needles(128, y, 128 + s * twig, y - twig / Math.tan(a) * 0.6, 0.25 + t * 0.75 + rnd() * 0.15)
    }
  }
  needles(128, 252, 128, 10, 0.8)

  // spray of broad leaves, darkest first so the bright ones sit on top
  const leaves = Array.from({ length: 190 }, () => ({ r: 108 * Math.sqrt(rnd()), a: rnd() * 6.283, rot: rnd() * 6.283, l: rnd(), w: 11 + rnd() * 8 }))
  leaves.sort((p, q) => p.l - q.l)
  for (const f of leaves) {
    g.save()
    g.translate(384 + Math.cos(f.a) * f.r, 128 + Math.sin(f.a) * f.r)
    g.rotate(f.rot)
    g.fillStyle = `hsl(${64 + rnd() * 36} ${24 + rnd() * 15}% ${11 + f.l * 23}%)`
    g.beginPath(); g.ellipse(0, 0, f.w, f.w * 0.48, 0, 0, 6.283); g.fill()
    g.strokeStyle = `hsl(76 28% ${20 + f.l * 24}%)`
    g.lineWidth = 0.8
    g.beginPath(); g.moveTo(-f.w, 0); g.lineTo(f.w, 0); g.stroke()
    g.restore()
  }

  // bark
  g.fillStyle = '#5d4d3e'
  g.fillRect(0, 256, 384, 256)
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * 384, y = 256 + rnd() * 256, n = 14 + rnd() * 70
    g.strokeStyle = rnd() < 0.6 ? `rgba(28,20,14,${0.25 + rnd() * 0.4})` : `rgba(150,128,104,${0.15 + rnd() * 0.25})`
    g.lineWidth = 0.8 + rnd() * 2.2
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 5, Math.min(511, y + n)); g.stroke()
  }
  // dense leaf, for the inside of a crown
  g.fillStyle = '#242c17'
  g.fillRect(384, 256, 128, 256)
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `hsl(${70 + rnd() * 34} 26% ${9 + rnd() * 15}%)`
    g.beginPath(); g.ellipse(384 + rnd() * 128, 256 + rnd() * 256, 3 + rnd() * 5, 2 + rnd() * 3, rnd() * 3.14, 0, 6.283); g.fill()
  }

  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** Collects triangles with their own shading normals, sheet coordinates and shade. */
class Geo {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = []
  vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, shade: number): number {
    this.pos.push(p.x, p.y, p.z); this.nrm.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(shade, shade, shade)
    return this.pos.length / 3 - 1
  }
  quad(a: number, b: number, c: number, d: number): void { this.idx.push(a, b, c, a, c, d) }
  /** Adds a ready-made shape, mapping its own 0..1 coordinates into one picture of the sheet. */
  merge(src: THREE.BufferGeometry, r: Rect, shade: (x: number, y: number, z: number) => number): void {
    const base = this.pos.length / 3, p = src.attributes.position, n = src.attributes.normal, t = src.attributes.uv
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nrm.push(n.getX(i), n.getY(i), n.getZ(i))
      this.uv.push(r[0] + (r[2] - r[0]) * t.getX(i), r[1] + (r[3] - r[1]) * t.getY(i))
      const s = shade(p.getX(i), p.getY(i), p.getZ(i)); this.col.push(s, s, s)
    }
    if (src.index) for (let i = 0; i < src.index.count; i++) this.idx.push(base + src.index.getX(i))
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i)
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex(this.idx)
    return g
  }
}

function wobble(geo: THREE.BufferGeometry, amount: number, seed: number): THREE.BufferGeometry {
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const k = (v: number) => (hash2(Math.round(x * 31 + v), Math.round(y * 37 + z * 41), seed) - 0.5) * 2 * amount
    p.setXYZ(i, x + k(1), y + k(2) * 0.5, z + k(3))
  }
  geo.computeVertexNormals()
  return geo
}

const UP = new THREE.Vector3(0, 1, 0)
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number): THREE.BufferGeometry {
  const d = b.clone().sub(a), len = d.length()
  const g = new THREE.CylinderGeometry(r1, r0, len, 6, 1, true).translate(0, len / 2, 0)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()))
  return g.translate(a.x, a.y, a.z)
}

/** A fir bough: two drooping strips meeting along the twig like a shallow roof. */
function bough(g: Geo, y: number, angle: number, len: number, pitch: number, droop: number, shade: number): void {
  const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x)
  const W = len * 0.4, SEG = 3, mid = (NEEDLE[0] + NEEDLE[2]) / 2
  const nMid = out.clone().multiplyScalar(0.45).add(UP).normalize()
  let prev: number[] | null = null
  for (let s = 0; s <= SEG; s++) {
    const t = s / SEG, along = len * t
    const spine = new THREE.Vector3(0, y + along * Math.sin(pitch) - droop * len * t * t, 0).addScaledVector(out, along * Math.cos(pitch))
    const v = NEEDLE[1] + (NEEDLE[3] - NEEDLE[1]) * t, sh = shade * (0.62 + 0.66 * t)
    const row = [-1, 0, 1].map(k => {
      if (k === 0) return g.vert(spine, nMid, mid, v, sh)
      const p = spine.clone().addScaledVector(side, k * W * 0.86).addScaledVector(UP, -W * 0.5)
      return g.vert(p, nMid.clone().addScaledVector(side, k * 0.55).normalize(), k < 0 ? NEEDLE[0] : NEEDLE[2], v, sh * 0.92)
    })
    if (prev) { g.quad(prev[0], prev[1], row[1], row[0]); g.quad(prev[1], prev[2], row[2], row[1]) }
    prev = row
  }
}

export function pineGeometry(low: boolean): THREE.BufferGeometry {
  const g = new Geo(), rnd = seeded(11), H = 9.6
  g.merge(wobble(new THREE.CylinderGeometry(0.04, 0.3, H, 7, 6, true).translate(0, H / 2, 0), 0.035, 3), BARK, (_x, y) => 0.95 - (y / H) * 0.35)
  const whorls = low ? 10 : 13
  for (let i = 0; i < whorls; i++) {
    const k = i / (whorls - 1), y = 1.5 + k * (H - 2.1)
    const reach = 2.75 * Math.pow(1 - k, 0.8) + 0.5, n = low ? 5 : k < 0.65 ? 8 : 6, a0 = rnd() * 6.283
    for (let j = 0; j < n; j++) {
      bough(g, y + (rnd() - 0.5) * 0.3, a0 + (j / n) * 6.283 + (rnd() - 0.5) * 0.5, reach * (0.78 + rnd() * 0.4),
        -0.12 + k * 0.65 + (rnd() - 0.5) * 0.15, 0.36 - k * 0.2 + rnd() * 0.1, 0.62 + 0.45 * k)
    }
  }
  for (let j = 0; j < 4; j++) bough(g, H - 1.0, j * 1.571 + 0.4, 1.15, 1.25, 0, 1.1)
  return g.build()
}

export function broadleafGeometry(low: boolean): THREE.BufferGeometry {
  const g = new Geo(), rnd = seeded(23)
  const fork = new THREE.Vector3(0, 3.1, 0), centre = new THREE.Vector3(0, 4.7, 0)
  g.merge(wobble(new THREE.CylinderGeometry(0.2, 0.38, 3.3, 7, 3, true).translate(0, 1.65, 0), 0.04, 9), BARK, () => 0.9)
  const blobs: [number, number, number, number][] = [[0, 5.1, 0, 2.1], [1.6, 4.2, 0.5, 1.5], [-1.4, 4.4, -0.9, 1.6], [0.3, 4.0, 1.6, 1.4], [-0.4, 6.2, 0.3, 1.45], [-1.0, 3.9, 1.3, 1.2], [1.0, 4.7, -1.3, 1.35]]
  blobs.forEach(([x, y, z, r], bi) => {
    const c = new THREE.Vector3(x, y, z)
    g.merge(limb(fork, c.clone().lerp(fork, 0.25), 0.17, 0.06), BARK, () => 0.7)
    g.merge(wobble(new THREE.IcosahedronGeometry(r * 0.66, 1).translate(x, y, z), r * 0.1, 40 + bi), GREEN, (_x, py) => 0.5 + Math.min(1, Math.max(0, (py - 2.6) / 4.6)) * 0.45)
    const cards = low ? 8 : 14
    for (let i = 0; i < cards; i++) {
      // spread evenly over the ball, then knocked about
      const yy = 1 - ((i + 0.5) / cards) * 2, rad = Math.sqrt(1 - yy * yy), th = i * 2.399963 + bi
      const dir = new THREE.Vector3(Math.cos(th) * rad, yy, Math.sin(th) * rad)
      const p = c.clone().addScaledVector(dir, r * (0.66 + rnd() * 0.24))
      const face = dir.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.5)).normalize()
      const t1 = new THREE.Vector3().crossVectors(face, Math.abs(face.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize()
      const t2 = new THREE.Vector3().crossVectors(face, t1)
      const roll = rnd() * 6.283, size = r * (0.62 + rnd() * 0.3)
      const a = t1.clone().multiplyScalar(Math.cos(roll)).addScaledVector(t2, Math.sin(roll)).multiplyScalar(size)
      const b = t1.clone().multiplyScalar(-Math.sin(roll)).addScaledVector(t2, Math.cos(roll)).multiplyScalar(size)
      const corners: [number, number, number, number][] = [[-1, -1, LEAF[0], LEAF[1]], [1, -1, LEAF[2], LEAF[1]], [1, 1, LEAF[2], LEAF[3]], [-1, 1, LEAF[0], LEAF[3]]]
      const ids = corners.map(([sa, sb, u, v]) => {
        const q = p.clone().addScaledVector(a, sa).addScaledVector(b, sb)
        // shade as one rounded crown, not as flat cards
        const n = q.clone().sub(centre).normalize().multiplyScalar(0.75).addScaledVector(UP, 0.35).normalize()
        const lift = Math.min(1, Math.max(0, (q.y - 2.6) / 4.8)), away = Math.min(1, q.distanceTo(centre) / 3.4)
        return g.vert(q, n, u, v, 0.5 + lift * 0.4 + away * 0.25)
      })
      g.quad(ids[0], ids[1], ids[2], ids[3])
    }
  })
  return g.build()
}

/** A bare, weathered tree: a crooked trunk and forking limbs, long since silver. */
export function deadTreeGeometry(low: boolean): THREE.BufferGeometry {
  const g = new Geo(), rnd = seeded(37), H = 6.6
  const spine = [0, 1, 2, 3, 4].map(i => new THREE.Vector3((rnd() - 0.5) * 0.16 * i * i * 0.6, (i / 4) * H, (rnd() - 0.5) * 0.16 * i * i * 0.6))
  const thick = [0.42, 0.29, 0.21, 0.13, 0.03]
  for (let i = 0; i < 4; i++) g.merge(limb(spine[i], spine[i + 1], thick[i], thick[i + 1]), BARK, () => 1.75)
  const limbs = low ? 6 : 10
  for (let i = 0; i < limbs; i++) {
    const k = 0.3 + (i / limbs) * 0.62, at = k * 4, s = Math.floor(at)
    const from = spine[s].clone().lerp(spine[s + 1], at - s), a = i * 2.4 + rnd(), len = (2.5 - k * 1.7) * (0.7 + rnd() * 0.6)
    const mid = from.clone().add(new THREE.Vector3(Math.cos(a) * len * 0.55, len * (0.12 + rnd() * 0.3), Math.sin(a) * len * 0.55))
    const end = mid.clone().add(new THREE.Vector3(Math.cos(a + 0.5) * len * 0.5, len * (0.25 + rnd() * 0.4), Math.sin(a + 0.5) * len * 0.5))
    g.merge(limb(from, mid, 0.12 - k * 0.05, 0.06), BARK, () => 1.65)
    g.merge(limb(mid, end, 0.06, 0.012), BARK, () => 1.8)
    if (low) continue
    for (const side of [-1, 1]) {
      const fork = from.clone().lerp(mid, 0.6 + side * 0.25), b = a + side * (0.7 + rnd() * 0.5)
      g.merge(limb(fork, fork.clone().add(new THREE.Vector3(Math.cos(b) * len * 0.38, len * 0.3, Math.sin(b) * len * 0.38)), 0.04, 0.008), BARK, () => 1.8)
    }
  }
  return g.build()
}

/** A low, spreading bush: the same leaves as the broad trees, close to the ground. */
export function bushGeometry(low: boolean): THREE.BufferGeometry {
  const g = new Geo(), rnd = seeded(53), centre = new THREE.Vector3(0, 0.1, 0)
  const blobs: [number, number, number, number][] = [[0, 0.62, 0, 0.85], [0.85, 0.42, 0.3, 0.62], [-0.65, 0.45, 0.55, 0.65], [-0.1, 0.4, -0.85, 0.6]]
  blobs.forEach(([x, y, z, r], bi) => {
    g.merge(wobble(new THREE.IcosahedronGeometry(r * 0.72, 1).translate(x, y, z), r * 0.12, 70 + bi), GREEN, (_x, py) => 0.55 + Math.min(1, Math.max(0, py)) * 0.6)
    const cards = low ? 5 : 11
    for (let i = 0; i < cards; i++) {
      const yy = 1 - ((i + 0.5) / cards) * 1.5, rad = Math.sqrt(1 - yy * yy), th = i * 2.399963 + bi
      const dir = new THREE.Vector3(Math.cos(th) * rad, yy, Math.sin(th) * rad), p = new THREE.Vector3(x, y, z).addScaledVector(dir, r * 0.8)
      const face = dir.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.4)).normalize()
      const t1 = new THREE.Vector3().crossVectors(face, Math.abs(face.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), t2 = new THREE.Vector3().crossVectors(face, t1)
      const size = r * (0.55 + rnd() * 0.3)
      const ids = ([[-1, -1, LEAF[0], LEAF[1]], [1, -1, LEAF[2], LEAF[1]], [1, 1, LEAF[2], LEAF[3]], [-1, 1, LEAF[0], LEAF[3]]] as const).map(([a, b, u, v]) => {
        const q = p.clone().addScaledVector(t1, a * size).addScaledVector(t2, b * size)
        const n = q.clone().sub(centre).normalize().multiplyScalar(0.7).addScaledVector(UP, 0.45).normalize()
        return g.vert(q, n, u, v, 0.62 + Math.min(1, Math.max(0, q.y / 1.4)) * 0.75)
      })
      g.quad(ids[0], ids[1], ids[2], ids[3])
    }
  })
  return g.build()
}

type Sway = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }) => void

/** The material for every kind of tree, with its shadow twin; `tick` moves the wind through them, and `sway` lends that wind to other plants. */
export function foliageMaterials(): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial; sway: Sway; tick(time: number, wind: number): void; /** open a window in the trees in front of this point of the picture (x, y and depth as the camera projects them), or close it */ see(at: THREE.Vector3 | null, aspect: number, dt: number): void } {
  const map = foliageTexture()
  const uniforms = { uTime: { value: 0 }, uWind: { value: 0.5 }, uSee: { value: new THREE.Vector4(0, 0, 0, 0) }, uSeeAspect: { value: 1 } }
  const sway = (shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }) => {
    shader.uniforms.uTime = uniforms.uTime
    shader.uniforms.uWind = uniforms.uWind
    shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
      #else
        float ph = 0.0;
      #endif
      float hgt = max(0.0, position.y), reach = length(position.xz);
      float lean = (sin(uTime * 1.1 + ph) + 0.5 * sin(uTime * 2.3 + ph * 1.7)) * 0.003 * uWind * hgt * hgt;
      transformed.x += lean + sin(uTime * 3.1 + ph + position.y * 1.9) * 0.022 * uWind * reach;
      transformed.z += lean * 0.6 + cos(uTime * 2.7 + ph + position.x * 2.3) * 0.022 * uWind * reach;
      transformed.y += sin(uTime * 3.7 + ph + position.x * 2.1 + position.z * 1.7) * 0.02 * uWind * reach;`)
  }
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.88 })
  mat.onBeforeCompile = shader => {
    sway(shader)
    // A tree standing between the camera and the player's own tank is thinned out in a round window, so the tank is
    // never lost behind it. It still casts its shadow, and trees behind the tank are left whole.
    shader.uniforms.uSee = uniforms.uSee
    shader.uniforms.uSeeAspect = uniforms.uSeeAspect
    shader.vertexShader = 'varying vec4 vSee;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n      vSee = gl_Position;')
    shader.fragmentShader = 'uniform vec4 uSee;\nuniform float uSeeAspect;\nvarying vec4 vSee;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if ( uSee.w > 0.0 ) {
        vec3 seen = vSee.xyz / vSee.w;
        if ( seen.z < uSee.z ) {
          float away = length( ( seen.xy - uSee.xy ) * vec2( uSeeAspect, 1.0 ) );
          float open = ( 1.0 - smoothstep( 0.16, 0.34, away ) ) * uSee.w;
          if ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) < open ) discard;
        }
      }`)
    // leaves are lit by the rounded normals given to them, whichever way the card happens to face
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace(/gl_FrontFacing \? 1\.0 : - ?1\.0/, '1.0'))
  }
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42, side: THREE.DoubleSide })
  depth.onBeforeCompile = sway
  return {
    mat, depth, sway,
    tick(time, wind) { uniforms.uTime.value = time; uniforms.uWind.value = wind },
    see(at, aspect, dt) {
      const u = uniforms.uSee.value, on = !!at && at.z < 1 && Math.abs(at.x) < 1.3 && Math.abs(at.y) < 1.3
      if (on) { u.x = at!.x; u.y = at!.y; u.z = at!.z }
      u.w += ((on ? 0.92 : 0) - u.w) * Math.min(1, dt * 6)
      if (u.w < 0.01) u.w = 0
      uniforms.uSeeAspect.value = aspect
    },
  }
}
