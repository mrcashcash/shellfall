import * as THREE from 'three'
import type { ShellKind } from '../../shared/types'
import { Builder, box, rbox, rod, torus, type Mat } from './build'
import { paintTextures, tileNoise } from './textures'
import { VEHICLES } from './vehicles'

const DEG = Math.PI / 180
export const BODY_NAMES = ['Wedge', 'Crawler', 'Hover', 'Walker'] as const

export interface TankModel {
  group: THREE.Group
  body: number
  color: number
  /** paint scheme as asked for, 0..5; see `PAINTS` in ../looks */
  paint: number
  /** heading in radians (0 = +x, toward +z), elevation in degrees */
  setAim(heading: number, elevation: number): void
  setShield(on: boolean): void
  setChute(on: boolean): void
  setLabel(name: string, hp: number, shield: number, active: boolean): void
  /** in smoke: the name and hull bar are not shown */
  setHidden(on: boolean): void
  /** kick the gun back as it fires */
  recoil(): void
  /** 0 = fresh, 1 = nearly destroyed; scorches the paint */
  setDamage(level: number): void
  /** burnt out: blackened, slumped, gun down, no label */
  setWreck(on: boolean): void
  update(dt: number, time: number): void
  dispose(): void
}

let common: Record<Exclude<Mat, 'paint' | 'beacon' | 'duct'>, THREE.Material> | null = null
function commonMats() {
  if (common) return common
  const tx = paintTextures()
  common = {
    steel: new THREE.MeshStandardMaterial({ color: 0x34373a, roughness: 0.62, metalness: 0.75, normalMap: tx.normal, normalScale: new THREE.Vector2(0.1, 0.1), roughnessMap: tx.rough }),
    bright: new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.22, metalness: 1 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.92, metalness: 0 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0a1a22, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0x33302a, emissive: 0xffe9bf, emissiveIntensity: 6 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x6a6046, roughness: 1, metalness: 0, normalMap: tx.normal, normalScale: new THREE.Vector2(0.3, 0.3) }),
    red: new THREE.MeshStandardMaterial({ color: 0x7a1a12, roughness: 0.5, metalness: 0.2, emissive: 0x3a0603 }),
    green: new THREE.MeshStandardMaterial({ color: 0x2c3f26, roughness: 0.7, metalness: 0.3 }),
  }
  return common
}

const SKIN = 256
const skins = new Map<string, { map: THREE.Texture; pbr: THREE.Texture | null }>()
let camoField: Float32Array | null = null

/**
 * The colour texture for one paint scheme over one colour, made once and shared by every tank that wears it.
 * Vehicle parts are mapped by box projection at 0.3 per unit, so one tile is about 3.3 units: `v` runs up the
 * sides and across the deck, which is why bands in `v` come out as lines along the length of the tank.
 * Chrome also gets a roughness (green) and metalness (blue) texture so only the trim shines.
 */
function paintSkin(scheme: number, base: THREE.Color): { map: THREE.Texture; pbr: THREE.Texture | null } {
  const key = `${scheme}|${base.getHex()}`
  const have = skins.get(key)
  if (have) return have
  const tx = paintTextures()
  const lum = (tx.map as THREE.DataTexture).image.data as unknown as Uint8Array, grit = (tx.rough as THREE.DataTexture).image.data as unknown as Uint8Array
  const mix = (to: number, t: number) => base.clone().lerp(new THREE.Color(to), t)
  const cream = mix(0xe6dfcc, 0.8), light = mix(0xe6dfcc, 0.7), dark = new THREE.Color(0x16170f), deep = mix(0x16170f, 0.72)
  const sand = mix(0x9a8f68, 0.6), yellow = new THREE.Color(0xf2b90f), silver = new THREE.Color(0xd9dde2)
  if (scheme === 2) camoField ??= tileNoise(SKIN, 41, [[3, 1], [6, 0.5], [12, 0.25]])
  const frac = (n: number) => n - Math.floor(n)
  const toByte = (c: number) => Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255)
  const data = new Uint8Array(SKIN * SKIN * 4), pbr = scheme === 5 ? new Uint8Array(SKIN * SKIN * 4) : null
  for (let y = 0; y < SKIN; y++) {
    for (let x = 0; x < SKIN; x++) {
      const i = y * SKIN + x, u = x / SKIN, v = y / SKIN
      let c = base, trim = false
      if (scheme === 1) {
        // a pair of pale racing stripes either side of the centre line
        const d = Math.abs(frac(v * 2 + 0.5) - 0.5)
        if (d > 0.04 && d < 0.16) c = cream
      } else if (scheme === 2) {
        const n = camoField![i]
        c = n > 0.57 ? deep : n < 0.43 ? sand : base
      } else if (scheme === 3) {
        // a band of slanted yellow and black, the rest left in the player's colour
        const s = frac(v * 2)
        if (s >= 0.25 && s < 0.6) c = frac(u * 8 + s * 3) < 0.5 ? yellow : dark
      } else if (scheme === 4) {
        const s = frac(v)
        c = Math.abs(s - 0.5) < 0.012 || s < 0.012 || s > 0.988 ? dark : s >= 0.5 ? light : base
      } else if (scheme === 5) {
        trim = frac(v * 3) < 0.12
        if (trim) c = silver
      }
      // the shared grime and chipping, softened so the pattern stays readable
      const k = trim ? 1 : 0.45 + 0.55 * (lum[i * 4] / 255)
      data[i * 4] = toByte(Math.min(1, c.r * k)); data[i * 4 + 1] = toByte(Math.min(1, c.g * k)); data[i * 4 + 2] = toByte(Math.min(1, c.b * k))
      data[i * 4 + 3] = 255
      if (pbr) {
        pbr[i * 4 + 1] = trim ? 30 : Math.round(grit[i * 4] * 0.6)
        pbr[i * 4 + 2] = trim ? 255 : 190
        pbr[i * 4 + 3] = 255
      }
    }
  }
  const finish = (bytes: Uint8Array, color: boolean) => {
    const t = new THREE.DataTexture(bytes, SKIN, SKIN, THREE.RGBAFormat)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.generateMipmaps = true
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.magFilter = THREE.LinearFilter
    t.anisotropy = 8
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.needsUpdate = true
    return t
  }
  const made = { map: finish(data, true), pbr: pbr && finish(pbr, false) }
  skins.set(key, made)
  return made
}

function kit(color: number, scheme = 0): Record<Mat, THREE.Material> {
  const tx = paintTextures()
  // the player's colour, knocked back a little so it reads as paint on armour rather than plastic
  const base = new THREE.Color(color).lerp(new THREE.Color(0x34362a), 0.5)
  // a scheme carries its colours in its own texture, so the material itself is left white; scorching and
  // wrecking darken the material colour and so work the same on every scheme
  const skin = scheme > 0 ? paintSkin(scheme, base) : null
  const paint = !skin
    ? new THREE.MeshStandardMaterial({ color: base, map: tx.map, normalMap: tx.normal, normalScale: new THREE.Vector2(0.12, 0.12), roughnessMap: tx.rough, roughness: 0.9, metalness: 0.5 })
    : new THREE.MeshStandardMaterial({
        color: 0xffffff, map: skin.map, normalMap: tx.normal, normalScale: new THREE.Vector2(0.12, 0.12),
        roughnessMap: skin.pbr ?? tx.rough, metalnessMap: skin.pbr, roughness: skin.pbr ? 1 : 0.9, metalness: skin.pbr ? 1 : 0.5,
      })
  const duct = paint.clone()
  duct.side = THREE.DoubleSide
  return {
    ...commonMats(), paint, duct,
    beacon: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 5, roughness: 0.4 }),
  }
}

function labelSprite(): { sprite: THREE.Sprite; draw(name: string, hp: number, shield: number, color: number, active: boolean): void } {
  const canvas = document.createElement('canvas')
  canvas.width = 256; canvas.height = 72
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }))
  sprite.scale.set(0.2, 0.056, 1)
  sprite.position.y = 8
  sprite.renderOrder = 10
  let key = ''
  return {
    sprite,
    draw(name, hp, shield, color, active) {
      const k = `${name}|${hp}|${shield}|${color}|${active}`
      if (k === key) return
      key = k
      const g = canvas.getContext('2d')!
      g.clearRect(0, 0, 256, 72)
      g.font = '600 26px Barlow, system-ui, sans-serif'
      g.textAlign = 'center'
      g.lineWidth = 5
      g.strokeStyle = 'rgba(12,10,30,.9)'
      g.strokeText(name, 128, 28)
      g.fillStyle = active ? '#ffc857' : '#f3ead8'
      g.fillText(name, 128, 28)
      g.fillStyle = 'rgba(12,10,30,.85)'
      g.fillRect(38, 40, 180, 14)
      g.fillStyle = '#' + color.toString(16).padStart(6, '0')
      g.fillRect(41, 43, 174 * Math.max(0, Math.min(1, hp / 100)), 8)
      if (shield > 0) {
        g.fillStyle = '#7df0c4'
        g.fillRect(41, 58, 174 * Math.min(1, shield / 60), 4)
      }
      tex.needsUpdate = true
    },
  }
}

const shieldShader = {
  vertexShader: /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vP = position;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float time; uniform float hit;
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    float hex(vec2 p) {
      p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5;
      p = abs(fract(p) - 0.5);
      return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0);
    }
    void main() {
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
      vec3 d = normalize(vP);
      vec2 uv = vec2(atan(d.z, d.x) * 3.2, d.y * 5.0);
      float cell = smoothstep(0.1, 0.0, hex(uv * 2.0));
      float sweep = 0.5 + 0.5 * sin(d.y * 9.0 - time * 2.5);
      float a = rim * 0.85 + cell * (0.1 + 0.25 * sweep + hit) + hit * 0.25;
      gl_FragColor = vec4(mix(vec3(0.25, 0.95, 0.75), vec3(0.8, 1.0, 0.95), rim + hit) * a * 1.5, a);
    }`,
}

/** Builds one of the four vehicles in a player's colour and paint scheme. All geometry is made here; nothing is loaded. */
export function buildTank(body: number, color: number, paintScheme = 0): TankModel {
  const scheme = Number.isInteger(paintScheme) && paintScheme >= 0 && paintScheme <= 5 ? paintScheme : 0
  const mats = kit(color, scheme)
  const paint = mats.paint as THREE.MeshStandardMaterial
  const fresh = paint.color.clone()
  const group = new THREE.Group()
  const v = VEHICLES[body % 4]()
  const hull = v.hull.build(mats), turret = v.turret.build(mats), gun = v.gun.build(mats)
  const pivot = new THREE.Group()
  pivot.position.y = 1.8
  pivot.add(gun)
  turret.add(pivot)
  const fans = v.fans.map(f => {
    const m = f.b.build(mats)
    m.position.set(...f.at)
    hull.add(m)
    return m
  })
  // drawn a little larger than the simulated tank so it reads from across the map
  const rigid = new THREE.Group()
  rigid.add(hull, turret)
  rigid.scale.setScalar(1.35)
  group.add(rigid)

  const shieldMat = new THREE.ShaderMaterial({ ...shieldShader, uniforms: { time: { value: 0 }, hit: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  const shield = new THREE.Mesh(new THREE.SphereGeometry(5.3, 40, 24), shieldMat)
  shield.position.y = 1.8
  shield.visible = false
  shield.renderOrder = 3
  group.add(shield)

  // parachute: a gored canopy in the player's colour and white, with rigging
  const chute = new THREE.Group()
  const canopyGeo = new THREE.SphereGeometry(3.4, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2.3)
  const cp = canopyGeo.attributes.position, cc = new Float32Array(cp.count * 3), pc = new THREE.Color(color)
  for (let i = 0; i < cp.count; i++) {
    const a = Math.atan2(cp.getZ(i), cp.getX(i)) + Math.PI, gore = Math.floor((a / (Math.PI * 2)) * 12 - 1e-4) % 2
    // scallop the hem between the lines
    const edge = Math.max(0, 1 - cp.getY(i) / 3.4)
    cp.setY(i, cp.getY(i) + Math.abs(Math.sin(a * 6)) * 0.3 * edge * edge)
    cc.set(gore ? [pc.r, pc.g, pc.b] : [0.9, 0.87, 0.8], i * 3)
  }
  canopyGeo.setAttribute('color', new THREE.BufferAttribute(cc, 3))
  canopyGeo.computeVertexNormals()
  const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }))
  canopy.position.y = 7.5
  canopy.castShadow = true
  chute.add(canopy)
  const lines: number[] = []
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    lines.push(Math.cos(a) * 3.3, 8.2, Math.sin(a) * 3.3, 0, 3.2, 0)
  }
  const lg = new THREE.BufferGeometry()
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3))
  chute.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xd8d2c0, transparent: true, opacity: 0.8 })))
  chute.visible = false
  group.add(chute)

  const label = labelSprite()
  group.add(label.sprite)
  let kick = 0, seed = (color % 97) / 10, wreck = false

  return {
    group, body, color, paint: paintScheme,
    setAim(heading, elevation) {
      if (wreck) return
      turret.rotation.y = -heading
      pivot.rotation.z = elevation * DEG
    },
    setShield(on) {
      if (on && shield.visible) shieldMat.uniforms.hit.value = 1
      shield.visible = on
    },
    setChute(on) { chute.visible = on },
    setLabel(name, hp, sh, active) { label.draw(name, hp, sh, color, active) },
    setHidden(on) { label.sprite.visible = !on && !wreck },
    recoil() { kick = 1 },
    setDamage(level) { if (!wreck) paint.color.copy(fresh).lerp(new THREE.Color(0x1c1814), Math.min(0.75, level * 0.8)) },
    setWreck(on) {
      if (on === wreck) return
      wreck = on
      label.sprite.visible = !on
      shield.visible = false
      chute.visible = false
      if (on) {
        paint.color.set(0x15120f)
        pivot.rotation.z = -0.12
        turret.rotation.y += 0.7
        turret.rotation.z = 0.09
        rigid.rotation.set(0.07, 0, -0.1)
        rigid.position.y = -0.25
      } else {
        paint.color.copy(fresh)
        turret.rotation.z = 0
        rigid.rotation.set(0, 0, 0)
        rigid.position.y = 0
      }
    },
    update(dt, time) {
      if (wreck) return
      kick *= Math.exp(-dt * 5)
      gun.position.x = -kick * 0.55
      // the whole machine rocks back on its suspension, then settles
      const c = Math.cos(turret.rotation.y), s = Math.sin(turret.rotation.y), rock = kick * Math.sin(kick * 9) * 0.035
      hull.rotation.z = rock * c
      hull.rotation.x = rock * s
      if (v.hover) {
        hull.position.y = turret.position.y = 0.25 + Math.sin(time * 2.2 + seed) * 0.1
        hull.rotation.z += Math.sin(time * 1.3 + seed) * 0.012
        for (const f of fans) f.rotation.x = time * 30
      } else if (body % 4 === 3) {
        hull.position.y = turret.position.y = Math.sin(time * 1.6 + seed) * 0.03
      }
      if (shield.visible) {
        shieldMat.uniforms.time.value = time
        shieldMat.uniforms.hit.value *= Math.exp(-dt * 4)
      }
      if (chute.visible) chute.rotation.z = Math.sin(time * 3) * 0.08
    },
    dispose() {
      group.traverse(o => (o as THREE.Mesh).geometry?.dispose())
      mats.paint.dispose(); mats.duct.dispose(); mats.beacon.dispose()
      shieldMat.dispose()
      ;(canopy.material as THREE.Material).dispose()
      label.sprite.material.map?.dispose()
      label.sprite.material.dispose()
    },
  }
}

export const SHELL_COLOR: Record<ShellKind, number> = {
  slug: 0xffc857, heavy: 0xff9a4a, scatter: 0xffe08a, frag: 0xffe08a, burrower: 0xc9a27a, mud: 0xa9855a, skipper: 0x7df0c4,
  ember: 0xff5a2a, roller: 0x9ad0ff, airburst: 0xd9b3ff, lance: 0x9dfff0, quake: 0xb98cff, sunfall: 0xfff1c2, seeker: 0xff6ad5, trident: 0x8fd3ff, napalm: 0xff7a1a, mole: 0x8a6a4a, smoke: 0xd8dde2, magnet: 0xff3355,
}

let glowTex: THREE.Texture | null = null
export function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.2, 'rgba(255,255,255,.5)')
  grad.addColorStop(0.5, 'rgba(255,255,255,.12)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  glowTex = new THREE.CanvasTexture(c)
  return glowTex
}

/** an artillery shell body turned on a lathe, nose toward +x */
function shellBody(r: number, len: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.001, -len * 0.5), new THREE.Vector2(r * 0.8, -len * 0.5), new THREE.Vector2(r, -len * 0.4)]
  for (let i = 0; i <= 8; i++) { const k = i / 8; pts.push(new THREE.Vector2(r * Math.cos(k * Math.PI / 2) ** 0.7 + 0.001, len * 0.05 + Math.sin(k * Math.PI / 2) * len * 0.5)) }
  return new THREE.LatheGeometry(pts, 16).rotateZ(-Math.PI / 2)
}

/** A shell pointing along +x, with a glow so it reads against the sky from far away. */
export function buildShell(kind: ShellKind): THREE.Object3D {
  const color = SHELL_COLOR[kind]
  const b = new Builder()
  const mats = {
    ...commonMats(),
    paint: new THREE.MeshStandardMaterial({ color: 0x4a4f45, roughness: 0.5, metalness: 0.6 }),
    duct: commonMats().steel,
    beacon: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 4 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xb08d3c, roughness: 0.3, metalness: 1 }),
  } as Record<Mat, THREE.Material>
  const fins = (x: number, r: number, n = 4) => { for (let i = 0; i < n; i++) b.add(rbox(0.5, r, 0.03, 0.01), 'steel', x, Math.cos((i / n) * Math.PI * 2) * r * 0.6, Math.sin((i / n) * Math.PI * 2) * r * 0.6, (i / n) * Math.PI * 2, 0, 0) }
  let size = 1
  switch (kind) {
    case 'heavy': size = 1.5
    // falls through
    case 'slug':
      b.add(shellBody(0.3, 1.5), 'paint')
      b.add(torus(0.3, 0.035, 'x'), 'lamp', -0.5, 0, 0)
      b.add(torus(0.29, 0.025, 'x'), 'beacon', 0.05, 0, 0)
      b.add(rod(0.2, 0.12, 0.1, 'x', 12), 'beacon', -0.8, 0, 0)
      break
    case 'frag': b.add(new THREE.DodecahedronGeometry(0.34), 'steel'); b.add(new THREE.IcosahedronGeometry(0.22), 'beacon'); break
    case 'scatter':
      b.add(shellBody(0.42, 1.5), 'paint')
      for (let i = 0; i < 6; i++) b.add(new THREE.SphereGeometry(0.13, 8, 6), 'beacon', -0.1, Math.cos(i * 1.047) * 0.4, Math.sin(i * 1.047) * 0.4)
      for (const x of [-0.45, 0.2]) b.add(torus(0.43, 0.03, 'x'), 'lamp', x, 0, 0)
      break
    case 'burrower':
      b.add(new THREE.ConeGeometry(0.42, 1.5, 12).rotateZ(-Math.PI / 2), 'steel', 0.5, 0, 0)
      for (let i = 0; i < 5; i++) b.add(torus(0.36 - i * 0.07, 0.04, 'x'), 'bright', 0.05 + i * 0.25, 0, 0)
      b.add(rod(0.36, 0.42, 0.6, 'x', 12), 'paint', -0.55, 0, 0)
      b.add(rod(0.25, 0.2, 0.1, 'x', 12), 'beacon', -0.88, 0, 0)
      break
    case 'mud':
      b.add(new THREE.IcosahedronGeometry(0.7, 1), 'canvas')
      for (let i = 0; i < 7; i++) b.add(new THREE.IcosahedronGeometry(0.26, 0), 'canvas', Math.sin(i * 2.4) * 0.5, Math.cos(i * 1.7) * 0.5, Math.sin(i * 0.9 + 1) * 0.5)
      break
    case 'skipper':
      b.add(new THREE.SphereGeometry(0.75, 20, 10).scale(1, 0.3, 1), 'paint')
      b.add(torus(0.74, 0.07, 'y'), 'beacon')
      b.add(rod(0.3, 0.36, 0.12, 'y', 14), 'bright', 0, 0.2, 0)
      break
    case 'ember':
      b.add(new THREE.IcosahedronGeometry(0.5, 1), 'beacon')
      for (let i = 0; i < 6; i++) b.add(rbox(0.5, 0.14, 0.4, 0.03), 'steel', Math.sin(i * 1.05) * 0.5, Math.cos(i * 1.05) * 0.5, Math.sin(i * 2.1) * 0.3, i, i * 0.7, 0)
      break
    case 'roller':
      b.add(new THREE.SphereGeometry(0.72, 20, 14), 'steel')
      b.add(torus(0.73, 0.06, 'x'), 'beacon')
      b.add(torus(0.73, 0.06, 'z'), 'bright')
      for (let i = 0; i < 8; i++) b.add(new THREE.ConeGeometry(0.1, 0.25, 8), 'bright', 0, Math.cos(i * 0.785) * 0.8, Math.sin(i * 0.785) * 0.8, i * 0.785, 0, 0)
      break
    case 'airburst':
      b.add(shellBody(0.34, 1.7), 'paint')
      for (const x of [-0.45, -0.1, 0.25]) b.add(torus(0.35, 0.04, 'x'), 'beacon', x, 0, 0)
      fins(-0.75, 0.5)
      break
    case 'lance':
      b.add(rod(0.03, 0.14, 2.8, 'x', 10), 'beacon')
      b.add(rod(0.16, 0.16, 0.3, 'x', 10), 'bright', -1.2, 0, 0)
      fins(-1.25, 0.4, 3)
      break
    case 'quake':
      b.add(new THREE.OctahedronGeometry(0.75, 0), 'steel')
      b.add(new THREE.OctahedronGeometry(0.5, 0), 'beacon', 0, 0, 0, 0.6, 0.6, 0)
      for (let i = 0; i < 3; i++) b.add(torus(0.8, 0.035, i === 0 ? 'x' : i === 1 ? 'y' : 'z'), 'bright')
      size = 1.2
      break
    case 'sunfall':
      b.add(new THREE.IcosahedronGeometry(0.8, 2), 'beacon')
      b.add(torus(1.25, 0.06, 'x'), 'bright')
      b.add(torus(1.1, 0.05, 'z'), 'bright')
      for (let i = 0; i < 6; i++) b.add(box(0.2, 0.1, 0.1), 'steel', 0, Math.cos(i * 1.047) * 1.25, Math.sin(i * 1.047) * 1.25)
      size = 1.5
      break
  }
  const g = b.build(mats)
  g.traverse(o => { o.castShadow = false })
  g.scale.setScalar(size * 1.5)
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }))
  glow.scale.setScalar(kind === 'sunfall' ? 14 : kind === 'frag' ? 4 : kind === 'mud' ? 0.01 : 7)
  const root = new THREE.Group()
  root.add(g, glow)
  root.userData.spin = kind === 'roller' || kind === 'quake' || kind === 'mud' || kind === 'ember' || kind === 'frag' || kind === 'skipper'
  root.userData.body = g
  return root
}

const wreckKits = new Map<number, { paint: THREE.Material; burnt: THREE.Material }>()
/** Wreckage thrown out when a tank dies: plates, a wheel, a hatch, twisted bars. */
export function buildDebris(color: number): THREE.Mesh[] {
  let k = wreckKits.get(color)
  if (!k) {
    const tx = paintTextures()
    k = {
      paint: new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0x1a1612), 0.55), map: tx.map, roughness: 0.9, metalness: 0.4 }),
      burnt: new THREE.MeshStandardMaterial({ color: 0x15120f, roughness: 0.95, metalness: 0.3 }),
    }
    wreckKits.set(color, k)
  }
  const out: THREE.Mesh[] = []
  for (let i = 0; i < 16; i++) {
    const s = 0.4 + Math.random() * 1.0, pick = i % 5
    const geo = pick === 0 ? rbox(s * 1.6, 0.1, s, 0.03) : pick === 1 ? rod(s * 0.5, s * 0.5, 0.35, 'z', 14) : pick === 2 ? rod(0.06, 0.06, s * 2.2, 'x', 6)
      : pick === 3 ? new THREE.TetrahedronGeometry(s * 0.7) : rbox(s, s * 0.5, s * 0.7, 0.05)
    const m = new THREE.Mesh(geo, i % 3 === 0 ? k.burnt : k.paint)
    m.castShadow = true
    out.push(m)
  }
  return out
}
