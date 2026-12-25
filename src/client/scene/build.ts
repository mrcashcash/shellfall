import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Mat = 'paint' | 'steel' | 'bright' | 'rubber' | 'glass' | 'lamp' | 'beacon' | 'canvas' | 'red' | 'green' | 'duct'

const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
const X = new THREE.Vector3(1, 0, 0)

/**
 * Collects many small parts and merges them into one mesh per material, so a vehicle made of
 * hundreds of pieces still costs only a handful of draw calls. UVs are re-projected from the
 * final positions so paint and grime keep one scale across every part.
 */
export class Builder {
  private parts = new Map<Mat, THREE.BufferGeometry[]>()
  /** where this part's headlights are, so that beams can be put on them */
  lights: [number, number, number][] = []
  /** antenna rods, which are drawn apart from the rest because they bend */
  whips: { at: [number, number, number]; h: number; lean: number }[] = []
  /** while set, parts added belong to a wheel that turns about this point (x, y) with this radius; with a radius below zero they are a track link, and (x, y) is the step to the link behind, that far away */
  axle: [number, number, number] | null = null

  add(geo: THREE.BufferGeometry, mat: Mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    m4.compose(v3.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one)
    return this.push(geo, mat, m4)
  }

  /** A bar of the given cross-section running from one point to another. */
  limb(a: [number, number, number], b: [number, number, number], w: number, d: number, mat: Mat, round = true): this {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B)
    const geo = round ? edged(new RoundedBoxGeometry(len, w, d, 2, Math.min(w, d) * 0.28), 3) : new THREE.CylinderGeometry(w / 2, d / 2, len, 8).rotateZ(-Math.PI / 2)
    m4.compose(A.clone().add(B).multiplyScalar(0.5), q.setFromUnitVectors(X, B.clone().sub(A).normalize()), one)
    return this.push(geo, mat, m4)
  }

  private push(geo: THREE.BufferGeometry, mat: Mat, matrix: THREE.Matrix4): this {
    const g = geo.index ? geo.toNonIndexed() : geo
    g.applyMatrix4(matrix)
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2)
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i))
      if (ay >= ax && ay >= az) uv.set([p.getX(i) * 0.3, p.getZ(i) * 0.3], i * 2)
      else if (ax >= az) uv.set([p.getZ(i) * 0.3, p.getY(i) * 0.3], i * 2)
      else uv.set([p.getX(i) * 0.3, p.getY(i) * 0.3], i * 2)
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    // a second unwrap, for shade worked out beforehand; parts without one all read the same clear corner of that picture
    if (!g.attributes.uv1) g.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2))
    if (!g.attributes.edge) g.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(p.count), 1))
    const axle = new Float32Array(p.count * 3)
    if (this.axle) for (let i = 0; i < p.count; i++) axle.set(this.axle, i * 3)
    g.setAttribute('axle', new THREE.BufferAttribute(axle, 3))
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'uv1', 'edge', 'axle'].includes(name)) g.deleteAttribute(name)
    const list = this.parts.get(mat) ?? []
    list.push(g)
    this.parts.set(mat, list)
    return this
  }

  build(mats: Record<Mat, THREE.Material>): THREE.Group {
    const group = new THREE.Group()
    for (const [key, list] of this.parts) {
      const merged = mergeGeometries(list)
      for (const g of list) g.dispose()
      if (!merged) continue
      const mesh = new THREE.Mesh(merged, mats[key])
      mesh.castShadow = key !== 'lamp' && key !== 'beacon'
      mesh.receiveShadow = true
      mesh.userData.mat = key
      group.add(mesh)
    }
    return group
  }
}

/**
 * Marks the bevels of a part, where paint wears down to the metal first: any facet that does not face squarely
 * along the axes given (1 = the bevel leans along x or y as well as z, and so on).
 */
function edged<T extends THREE.BufferGeometry>(geo: T, axis: 1 | 2 | 3): T {
  const n = geo.attributes.normal, e = new Float32Array(n.count)
  for (let i = 0; i < n.count; i++) {
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i))
    const square = axis === 1 ? Math.max(y, Math.hypot(x, z)) : axis === 2 ? Math.max(z, Math.hypot(x, y)) : Math.max(x, y, z)
    e[i] = Math.min(1, Math.max(0, (1 - square) * 5))
  }
  geo.setAttribute('edge', new THREE.BufferAttribute(e, 1))
  return geo
}

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
export const rbox = (w: number, h: number, d: number, r = 0.06) => edged(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), 3)
/** a cylinder lying along the given axis */
export function rod(r1: number, r2: number, len: number, axis: 'x' | 'y' | 'z' = 'x', seg = 14): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r2, len, seg)
  if (axis === 'x') g.rotateZ(-Math.PI / 2)
  else if (axis === 'z') g.rotateX(Math.PI / 2)
  return g
}
/** a side profile (x forward, y up) pushed out to a width along z, with chamfered edges */
export function slab(points: [number, number][], width: number, bevel = 0.05): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
  g.translate(0, 0, -(width - bevel * 2) / 2)
  return edged(g, 2)
}
/** a plan outline (x forward, z sideways) raised to a height, sitting on y=0 */
export function plan(points: [number, number][], height: number, bevel = 0.05): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))
  const g = new THREE.ExtrudeGeometry(s, { depth: height - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
  g.rotateX(-Math.PI / 2)
  g.translate(0, bevel, 0)
  return edged(g, 1)
}
export const torus = (r: number, tube: number, axis: 'x' | 'y' | 'z' = 'y', arc = Math.PI * 2) => {
  const g = new THREE.TorusGeometry(r, tube, 8, 20, arc)
  if (axis === 'y') g.rotateX(Math.PI / 2)
  else if (axis === 'x') g.rotateY(Math.PI / 2)
  return g
}

// ---------- shared fittings ----------

/** A road wheel or tyre with hub, rim and bolts, axle along z. */
export function wheel(b: Builder, x: number, y: number, z: number, r: number, w: number, tyre: boolean, side: number): void {
  b.axle = [x, y, r]
  if (tyre) {
    b.add(rod(r, r, w, 'z', 20), 'rubber', x, y, z)
    b.add(torus(r - 0.03, 0.07, 'z'), 'rubber', x, y, z - w * 0.32)
    b.add(torus(r - 0.03, 0.07, 'z'), 'rubber', x, y, z + w * 0.32)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      b.add(box(0.1, 0.06, w * 1.02), 'rubber', x + Math.cos(a) * (r + 0.015), y + Math.sin(a) * (r + 0.015), z, 0, 0, a + Math.PI / 2)
    }
    b.add(rod(r * 0.6, r * 0.6, w + 0.03, 'z', 16), 'steel', x, y, z)
    b.add(rod(r * 0.5, r * 0.34, 0.1, 'z', 16), 'paint', x, y, z + side * (w / 2 + 0.03))
  } else {
    b.add(rod(r, r, w, 'z', 18), 'rubber', x, y, z)
    b.add(rod(r * 0.82, r * 0.82, w + 0.03, 'z', 18), 'paint', x, y, z)
    b.add(rod(r * 0.5, r * 0.62, 0.07, 'z', 14), 'steel', x, y, z + side * (w / 2 + 0.03))
  }
  b.add(rod(r * 0.2, r * 0.16, 0.12, 'z', 10), 'bright', x, y, z + side * (w / 2 + 0.07))
  const bolts = tyre ? 8 : 6
  for (let i = 0; i < bolts; i++) {
    const a = (i / bolts) * Math.PI * 2
    b.add(rod(0.03, 0.03, 0.06, 'z', 6), 'bright', x + Math.cos(a) * r * 0.36, y + Math.sin(a) * r * 0.36, z + side * (w / 2 + 0.05))
  }
  b.axle = null
}

/** Makes a material turn the wheels drawn with it: `roll` is how far the vehicle has driven, in its own units. */
export function turning(mat: THREE.Material, roll: { value: number }): void {
  const before = mat.onBeforeCompile, key = mat.customProgramCacheKey()
  mat.customProgramCacheKey = () => key + '+wheels'
  mat.onBeforeCompile = (shader, renderer) => {
    before.call(mat, shader, renderer)
    shader.uniforms.uRoll = roll
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 axle; uniform float uRoll;\nvec2 rolled( vec2 p ) { float a = - uRoll / axle.z, c = cos( a ), s = sin( a ); return vec2( c * p.x - s * p.y, s * p.x + c * p.y ); }')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif ( axle.z > 0.0 ) objectNormal.xy = rolled( objectNormal.xy );')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif ( axle.z > 0.0 ) transformed.xy = axle.xy + rolled( transformed.xy - axle.xy ); else if ( axle.z < 0.0 ) transformed.xy += axle.xy * fract( uRoll / - axle.z );')
  }
}

/** A full tracked running gear on one side: sprocket, idler, road wheels, return rollers and every track link. */
export function trackSet(b: Builder, z: number, side: number, xRear: number, xFront: number, wheels: number): void {
  const r = 0.31, width = 0.58, top = 0.92
  const span = xFront - xRear
  for (let i = 0; i < wheels; i++) wheel(b, xRear + 0.48 + (i / (wheels - 1)) * (span - 0.96), r + 0.07, z, r, width * 0.72, false, side)
  // drive sprocket at the rear, with teeth
  const sy = 0.6, sr = 0.3
  b.add(rod(sr, sr, width * 0.5, 'z', 16), 'steel', xRear, sy, z)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    b.add(box(0.1, 0.09, width * 0.62), 'steel', xRear + Math.cos(a) * (sr + 0.03), sy + Math.sin(a) * (sr + 0.03), z, 0, 0, a)
  }
  b.add(rod(0.14, 0.1, 0.16, 'z', 10), 'bright', xRear, sy, z + side * (width * 0.3))
  // idler at the front
  wheel(b, xFront, sy, z, 0.28, width * 0.6, false, side)
  for (let i = 0; i < 3; i++) b.add(rod(0.1, 0.1, width * 0.6, 'z', 10), 'steel', xRear + span * (0.28 + i * 0.22), top - 0.13, z)

  // the track itself: a closed path of links around sprocket, ground run, idler and return run
  const path: [number, number][] = []
  const arc = (cx: number, cy: number, rr: number, a0: number, a1: number, steps: number) => {
    for (let i = 0; i <= steps; i++) { const a = a0 + ((a1 - a0) * i) / steps; path.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]) }
  }
  const tr = 0.35
  path.push([xRear + 0.3, 0.04], [xFront - 0.3, 0.04])
  arc(xFront, sy, tr, -Math.PI / 2 + 0.5, Math.PI / 2, 8)
  for (let i = 1; i < 8; i++) { const k = i / 8; path.push([xFront + (xRear - xFront) * k, sy + tr - Math.sin(k * Math.PI) * 0.07]) }
  arc(xRear, sy, tr, Math.PI / 2, (Math.PI * 3) / 2 - 0.5, 8)
  path.push(path[0])
  const pitch = 0.2
  let carry = 0
  for (let i = 0; i < path.length - 1; i++) {
    const [x0, y0] = path[i], [x1, y1] = path[i + 1]
    const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0)
    for (let d = carry; d < len; d += pitch) {
      const k = d / len, px = x0 + (x1 - x0) * k, py = y0 + (y1 - y0) * k
      b.axle = [-Math.cos(ang) * pitch, -Math.sin(ang) * pitch, -pitch]
      b.add(box(pitch * 0.9, 0.06, width), 'rubber', px, py, z, 0, 0, ang)
      b.add(box(0.05, 0.11, width * 0.94), 'steel', px, py, z, 0, 0, ang)
      b.add(box(0.07, 0.13, 0.08), 'steel', px, py, z + side * 0.12, 0, 0, ang)
    }
    carry = (carry - len) % pitch
    if (carry < 0) carry += pitch
  }
  b.axle = null
}

export function antenna(b: Builder, x: number, y: number, z: number, h: number, lean = 0): void {
  b.add(rod(0.05, 0.06, 0.16, 'y', 8), 'steel', x, y + 0.08, z)
  b.whips.push({ at: [x, y + 0.16, z], h, lean })
}

/** A headlight facing +x with a guard. */
export function headlight(b: Builder, x: number, y: number, z: number, r = 0.13): void {
  b.lights.push([x + 0.1, y, z])
  b.add(rod(r, r * 0.85, 0.16, 'x', 14), 'steel', x, y, z)
  b.add(rod(r * 0.82, r * 0.82, 0.03, 'x', 14), 'lamp', x + 0.085, y, z)
  b.add(torus(r + 0.04, 0.018, 'x'), 'steel', x + 0.12, y, z)
  b.add(box(0.02, r * 2.2, 0.02), 'steel', x + 0.12, y, z)
}

export function hatch(b: Builder, x: number, y: number, z: number, r: number, open = 0): void {
  b.add(rod(r + 0.04, r + 0.06, 0.07, 'y', 18), 'steel', x, y, z)
  b.add(rod(r, r, 0.05, 'y', 18), 'paint', x - Math.sin(open) * r * 0.5, y + 0.05 + Math.sin(open) * r * 0.9, z, 0, 0, open)
  if (!open) b.add(torus(0.08, 0.015, 'z', Math.PI), 'bright', x, y + 0.08, z)
  b.add(box(0.1, 0.05, 0.18), 'steel', x - r - 0.03, y + 0.04, z)
}

/** An engine grille: a frame with louvres. */
export function grille(b: Builder, x: number, y: number, z: number, w: number, d: number): void {
  b.add(rbox(w, 0.05, d, 0.02), 'steel', x, y, z)
  const n = Math.max(4, Math.round(w / 0.11))
  for (let i = 0; i < n; i++) b.add(box(0.035, 0.05, d * 0.88), 'steel', x - w / 2 + ((i + 0.5) / n) * w, y + 0.035, z, 0, 0, 0.5)
}

/** A bank of smoke-grenade tubes fanned outward. */
export function smokeBank(b: Builder, x: number, y: number, z: number, side: number, count = 4): void {
  b.add(rbox(0.16 * count, 0.08, 0.16, 0.02), 'steel', x, y - 0.08, z)
  for (let i = 0; i < count; i++) {
    const px = x + (i - (count - 1) / 2) * 0.15
    b.add(rod(0.055, 0.055, 0.28, 'x', 10), 'steel', px, y + 0.02, z + side * 0.06, 0, -side * (0.9 + i * 0.12), 0.45)
    b.add(rod(0.04, 0.04, 0.02, 'x', 10), 'rubber', px + 0.08, y + 0.08, z + side * 0.16, 0, -side * (0.9 + i * 0.12), 0.45)
  }
}

/** A pintle-mounted machine gun pointing +x. */
export function machineGun(b: Builder, x: number, y: number, z: number): void {
  b.add(rod(0.04, 0.05, 0.3, 'y', 8), 'steel', x, y + 0.15, z)
  b.add(rbox(0.5, 0.11, 0.09, 0.02), 'steel', x + 0.05, y + 0.34, z)
  b.add(rod(0.022, 0.022, 0.75, 'x', 8), 'steel', x + 0.6, y + 0.35, z)
  b.add(rod(0.04, 0.04, 0.3, 'x', 8), 'steel', x + 0.45, y + 0.35, z)
  b.add(rbox(0.2, 0.16, 0.12, 0.02), 'paint', x + 0.05, y + 0.26, z + 0.11)
  b.add(box(0.03, 0.14, 0.03), 'steel', x - 0.22, y + 0.3, z)
}

export function boltRow(b: Builder, from: [number, number, number], to: [number, number, number], n: number, axis: 'x' | 'y' | 'z'): void {
  for (let i = 0; i < n; i++) {
    const k = n === 1 ? 0.5 : i / (n - 1)
    b.add(rod(0.028, 0.028, 0.035, axis, 6), 'bright', from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k)
  }
}

/** A gun barrel along +x from the pivot, drawn in sections. `tip` is where the muzzle ends. */
export function barrel(b: Builder, sections: [number, number, number, Mat?][], bore: number, tip: number): void {
  for (const [x0, x1, r, mat] of sections) b.add(rod(r, r, x1 - x0, 'x', 16), mat ?? 'paint', (x0 + x1) / 2, 0, 0)
  b.add(rod(bore, bore, 0.03, 'x', 14), 'rubber', tip + 0.006, 0, 0)
}
