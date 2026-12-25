import * as THREE from 'three'
import type { ShellKind } from '../../shared/types'
import { Builder, box, rbox, rod, torus, turning, type Mat } from './build'
import { paintTextures, tileNoise } from './textures'
import { VEHICLES } from './vehicles'
import { BODIES, driveOf } from '../../shared/weapons'
import { gearPart, topPart, type Space } from './parts'
import { damageStage, easeAngle, reverseOrForward, tossPath } from './wear'

const DEG = Math.PI / 180
export const BODY_NAMES = BODIES.map(b => b.name)
/** drawn a little larger than the simulated tank so it reads from across the map */
const SCALE = 1.35

/** What a tank may know of the world around it. All of it is optional: without it the tank stands on a flat floor by day. */
export interface TankWorld {
  ground?: (x: number, z: number) => number
  /** height of the sea: a flattened wreck floats on it where its crater has filled */
  sea?: () => number
  /** phones: plain paint, no beams, fewer sparks */
  low?: boolean
  /** lamps on */
  dim?: () => boolean
  /** dark enough for lamps to light the ground */
  night?: () => boolean
  wind?: () => { x: number; z: number }
}

export interface TankModel {
  group: THREE.Group
  body: number
  color: number
  /** paint scheme as asked for, 0..6; see `PAINTS` in ../looks */
  paint: number
  /** what it carries on the turret and along the hull, 0..2 each; see `TOPS` and `GEARS` in ../looks */
  top: number
  gear: number
  /** heading in radians (0 = +x, toward +z), elevation in degrees; the turret eases there */
  setAim(heading: number, elevation: number): void
  setShield(on: boolean): void
  setChute(on: boolean): void
  setLabel(name: string, hp: number, shield: number, active: boolean): void
  /** in smoke: the name and hull bar are not shown, nor any light that would give it away */
  setHidden(on: boolean): void
  /** how strongly its outline shows through whatever hides it, 0 to 1: for the player's own tank behind a hill */
  setGhost(amount: number): void
  /** kick the gun back as it fires */
  recoil(): void
  /** struck from a point in the world: the hull is knocked away from it, or the shield ripples there */
  hit(from: { x: number; y: number; z: number }, dmg: number, shielded: boolean): void
  /** 0 = fresh, 1 = nearly destroyed; scorches the paint, then smokes, then sparks and lists */
  setDamage(level: number): void
  /** burnt out: blackened, slumped, no label. `blown` throws the turret off now; without it, it already lies there. `whole` leaves the turret on the hull, for a wreck that something is about to land on */
  setWreck(on: boolean, blown?: boolean, whole?: boolean): void
  /** squashed nearly flat, and a little wider, by something heavy: a wreck stays so until the tank stands again. A turret that lay beside it is back on top, as flat as the rest */
  setFlat(on: boolean): void
  /** where the engine is breathing out just now, or null; call it once a frame. `hard` while it is driving */
  exhaust(dt: number): { x: number; y: number; z: number; hard: boolean } | null
  /** a place that is smoking just now, or null; call it once a frame */
  smoke(dt: number): { x: number; y: number; z: number; flame: boolean } | null
  /** which way the hull's nose is turning to point, in radians: not the turret, the body under it */
  nose(): number
  update(dt: number, time: number): void
  dispose(): void
}

let common: Record<Exclude<Mat, 'paint' | 'beacon' | 'duct' | 'lamp'>, THREE.Material> | null = null
function commonMats() {
  if (common) return common
  const tx = paintTextures()
  common = {
    steel: new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.62, metalness: 0.75, normalMap: tx.normal, normalScale: new THREE.Vector2(0.1, 0.1), roughnessMap: tx.rough }),
    bright: new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.22, metalness: 1 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141413, roughness: 0.92, metalness: 0 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0a1a22, roughness: 0.04, metalness: 0.95, envMapIntensity: 1.6 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x6a6046, roughness: 1, metalness: 0, normalMap: tx.normal, normalScale: new THREE.Vector2(0.3, 0.3) }),
    red: new THREE.MeshStandardMaterial({ color: 0x7a1a12, roughness: 0.5, metalness: 0.2, emissive: 0x3a0603 }),
    green: new THREE.MeshStandardMaterial({ color: 0x2c3f26, roughness: 0.7, metalness: 0.3 }),
  }
  return common
}

let burntMat: THREE.MeshStandardMaterial | null = null
/** everything that is not painted armour, once it has burnt */
const burnt = () => (burntMat ??= new THREE.MeshStandardMaterial({ color: 0x1a1613, roughness: 0.95, metalness: 0.25, normalMap: paintTextures().normal, normalScale: new THREE.Vector2(0.4, 0.4) }))

const SKIN = 256
const skins = new Map<string, { map: THREE.Texture; pbr: THREE.Texture | null }>()
let camoField: Float32Array | null = null
let washField: Float32Array | null = null

/** How each scheme takes the light. Chrome is all metal; camouflage swallows the light; the rest lie between. */
const FINISH = [
  { rough: 0.85, metal: 0.3, grime: 0.8, env: 0.95 },
  { rough: 0.7, metal: 0.15, grime: 0.6, env: 0.9 }, // faded recognition stripes
  { rough: 1, metal: 0, grime: 0.6, env: 0.55 },
  { rough: 0.8, metal: 0.1, grime: 0.7, env: 0.85 },
  { rough: 0.7, metal: 0.3, grime: 0.55, env: 0.9 },
  { rough: 1, metal: 1, grime: 0.5, env: 1 }, // bare worn steel
  { rough: 0.95, metal: 0, grime: 0.7, env: 0.7 }, // chalky winter whitewash
] as const

/**
 * The colour texture for one paint scheme over one colour, made once and shared by every tank that wears it.
 * Vehicle parts are mapped by box projection at 0.3 per unit, so one tile is about 3.3 units: `v` runs up the
 * sides and across the deck, which is why bands in `v` come out as lines along the length of the tank.
 * Chrome also gets a roughness (green) and metalness (blue) texture so the coloured metal and the trim differ.
 */
function paintSkin(scheme: number, base: THREE.Color): { map: THREE.Texture; pbr: THREE.Texture | null } {
  const key = `${scheme}|${base.getHex()}`
  const have = skins.get(key)
  if (have) return have
  const tx = paintTextures()
  const lum = (tx.map as THREE.DataTexture).image.data as unknown as Uint8Array, grit = (tx.rough as THREE.DataTexture).image.data as unknown as Uint8Array
  const mix = (to: number, t: number) => base.clone().lerp(new THREE.Color(to), t)
  const cream = mix(0xbdb7a2, 0.75), light = mix(0xa9a48f, 0.6), dark = new THREE.Color(0x16170f), deep = mix(0x16170f, 0.72)
  const sand = mix(0x9a8f68, 0.6), yellow = new THREE.Color(0xb28f24), silver = new THREE.Color(0x9a9fa3), tinted = mix(0x74797c, 0.72)
  if (scheme === 2) camoField ??= tileNoise(SKIN, 41, [[3, 1], [6, 0.5], [12, 0.25]])
  if (scheme === 6) washField ??= tileNoise(SKIN, 43, [[4, 1], [9, 0.7], [20, 0.5], [40, 0.3]])
  const white = mix(0xd6d4c8, 0.88), thin = mix(0xd6d4c8, 0.5)
  const frac = (n: number) => n - Math.floor(n)
  const toByte = (c: number) => Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255)
  const data = new Uint8Array(SKIN * SKIN * 4), pbr = scheme === 5 ? new Uint8Array(SKIN * SKIN * 4) : null
  const grime = FINISH[scheme].grime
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
        c = trim ? silver : tinted
      } else if (scheme === 6) {
        // whitewash brushed on in the field: most of it holds, the rest has thinned or worn back to the colour beneath
        const n = washField![i]
        c = n > 0.47 ? white : n > 0.4 ? thin : base
      }
      // the shared grime and chipping, softened so the pattern stays readable
      const k = 1 - grime + grime * (lum[i * 4] / 255)
      data[i * 4] = toByte(Math.min(1, c.r * k)); data[i * 4 + 1] = toByte(Math.min(1, c.g * k)); data[i * 4 + 2] = toByte(Math.min(1, c.b * k))
      data[i * 4 + 3] = 255
      if (pbr) {
        pbr[i * 4 + 1] = trim ? 70 : 85 + Math.round(grit[i * 4] * 0.4)
        pbr[i * 4 + 2] = 255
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

let wearTex: THREE.DataTexture | null = null
/** three unrelated noises in one texture, for wear, scorching and mud */
function wearNoise(): THREE.DataTexture {
  if (wearTex) return wearTex
  const S = 128, a = tileNoise(S, 301, [[6, 1], [12, 0.6], [24, 0.4], [48, 0.3]]), b = tileNoise(S, 302, [[3, 1], [6, 0.7], [12, 0.4]]), c = tileNoise(S, 303, [[16, 1], [32, 0.8], [64, 0.6]])
  const d = new Uint8Array(S * S * 4)
  // spread out to use the whole range
  const w = (v: number) => Math.round(Math.min(1, Math.max(0, (v - 0.5) * 1.9 + 0.5)) * 255)
  for (let i = 0; i < S * S; i++) d.set([w(a[i]), w(b[i]), w(c[i]), 255], i * 4)
  wearTex = new THREE.DataTexture(d, S, S, THREE.RGBAFormat)
  wearTex.wrapS = wearTex.wrapT = THREE.RepeatWrapping
  wearTex.generateMipmaps = true
  wearTex.minFilter = THREE.LinearMipmapLinearFilter
  wearTex.magFilter = THREE.LinearFilter
  wearTex.needsUpdate = true
  return wearTex
}

interface PaintDials { uWear: { value: number }; uHurt: { value: number }; uMud: { value: number }; uHeat: { value: number }; uRim: { value: THREE.Color }; tWear: { value: THREE.Texture } }

/** Paint that chips at the edges, scorches in patches, gathers mud below and catches a rim of the player's colour. */
function wornPaint(mat: THREE.MeshStandardMaterial, dials: PaintDials): void {
  mat.customProgramCacheKey = () => 'shellfall-paint-2'
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, dials)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float edge; varying float vEdge; varying float vHigh; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = mod( edge, 2.0 ); vHigh = position.y + step( 1.5, edge ) * 9.0; vUp = normal.y;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vEdge; varying float vHigh; varying float vUp;
        uniform float uWear; uniform float uHurt; uniform float uMud; uniform float uHeat; uniform vec3 uRim; uniform sampler2D tWear;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 coarse = texture2D( tWear, vMapUv * 0.9 ).rgb, fine = texture2D( tWear, vMapUv * 3.7 + 0.31 ).rgb;
        #ifdef USE_AOMAP
          // grime gathers where the rain does not reach, and those are the places that see little of the sky
          float nook = 1.0 - smoothstep( 0.2, 0.9, texture2D( aoMap, vAoMapUv ).r );
          diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.4, 0.37, 0.32 ), nook );
        #endif
        float chip = smoothstep( 0.62 - uWear * 0.5, 0.78 - uWear * 0.5, vEdge * ( 0.25 + coarse.r * 0.55 + fine.b * 0.35 ) );
        // soot spreads out from a few places as the hull goes, with bare metal at its border
        float burnt = coarse.g * 0.72 + fine.r * 0.28, line = 0.86 - uHurt * 0.6;
        float soot = smoothstep( line, line + 0.12, burnt );
        float bare = max( chip, smoothstep( line - 0.07, line - 0.03, burnt ) * ( 1.0 - smoothstep( line, line + 0.05, burnt ) ) * step( 0.02, uHurt ) );
        bare *= 1.0 - 0.75 * step( 1.1, uHurt );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.35, 0.34 ), bare * 0.85 );
        diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.018, 0.015, 0.013 ), mix( vec3( 0.075, 0.034, 0.018 ), vec3( 0.13, 0.12, 0.115 ), smoothstep( 0.55, 0.75, coarse.r ) ), step( 1.1, uHurt ) * smoothstep( 0.35, 0.7, fine.b * 0.5 + coarse.r * 0.5 ) ), soot * 0.94 );
        float mud = smoothstep( 1.5, 0.35, vHigh + ( coarse.r - 0.5 ) * 0.9 ) * smoothstep( 0.8 - uMud * 0.8, 1.15 - uMud * 0.6, fine.b * 0.3 + coarse.r * 0.2 + 0.5 );
        // rain has run down the sides and left its marks; dust has settled on whatever faces the sky
        float clean = ( 1.0 - soot ) * ( 1.0 - mud ) * ( 1.0 - bare );
        float streak = smoothstep( 0.5, 0.85, texture2D( tWear, vec2( vMapUv.x * 5.0, vMapUv.y * 0.22 ) ).b ) * ( 1.0 - smoothstep( 0.3, 0.75, abs( vUp ) ) ) * clean;
        diffuseColor.rgb *= 1.0 - streak * 0.3;
        float dust = smoothstep( 0.35, 0.8, vUp ) * smoothstep( 0.3, 0.75, coarse.b * 0.6 + fine.g * 0.4 ) * clean;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.3, 0.27, 0.21 ), dust * 0.24 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.075, 0.052, 0.031 ) * ( 0.7 + fine.r * 0.5 ), mud * 0.85 );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp( roughnessFactor * ( 0.8 + 0.4 * coarse.b ) + streak * 0.12 + dust * 0.15, 0.0, 1.0 );
        roughnessFactor = mix( mix( roughnessFactor, 0.34, bare ), 0.97, max( soot, mud ) );`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix( mix( metalnessFactor, 0.9, bare ), 0.0, max( soot, mud ) );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float glance = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 2.6 );
        totalEmissiveRadiance += uRim * glance;
        // a fresh wreck still glows along its seams
        float seam = smoothstep( 0.09, 0.0, abs( coarse.r - 0.5 ) ) * smoothstep( 0.4, 0.85, fine.g ) * smoothstep( 0.35, 0.7, coarse.g );
        totalEmissiveRadiance += vec3( 3.4, 0.62, 0.05 ) * seam * uHeat * uHeat;`)
  }
}

function kit(color: number, scheme: number, low: boolean): { mats: Record<Mat, THREE.Material>; dials: PaintDials } {
  const tx = paintTextures(), f = FINISH[scheme]
  // the player's colour, knocked well back toward olive drab: service paint that has seen weather, still told apart by hue
  // (mixing with a dark colour alone keeps the hue vivid, so the colour is first greyed and capped in brightness)
  const hsl = { h: 0, s: 0, l: 0 }, base = new THREE.Color(color)
  base.getHSL(hsl)
  base.setHSL(hsl.h, hsl.s * (scheme === 5 ? 0.12 : 0.3), Math.min(hsl.l, 0.38)).lerp(new THREE.Color(0x3b3d2e), 0.45)
  // the scheme carries its colours in its own texture, so the material itself is left white and wrecking can darken it
  const skin = paintSkin(scheme, base)
  const paint = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: skin.map, normalMap: tx.normal, normalScale: new THREE.Vector2(0.2, 0.2).multiplyScalar(scheme === 5 ? 0.08 : 1),
    roughnessMap: skin.pbr ?? tx.rough, metalnessMap: skin.pbr, roughness: f.rough, metalness: f.metal, envMapIntensity: f.env,
  })
  const dials: PaintDials = { uWear: { value: scheme === 5 ? 0.3 : 0.55 }, uHurt: { value: 0 }, uMud: { value: 0.15 }, uHeat: { value: 0 }, uRim: { value: new THREE.Color(0) }, tWear: { value: wearNoise() } }
  const duct = paint.clone()
  duct.side = THREE.DoubleSide
  if (!low) { wornPaint(paint, dials); wornPaint(duct, dials) }
  return {
    dials,
    mats: {
      ...commonMats(), paint, duct,
      lamp: new THREE.MeshStandardMaterial({ color: 0x4a463c, emissive: 0xffe9bf, emissiveIntensity: 0.8, roughness: 0.3 }),
      beacon: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 5, roughness: 0.4 }),
    },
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

let hexGeo: THREE.BufferGeometry | null = null
/**
 * A sphere whose triangles each know their three corners. A corner of a finely split icosahedron is the middle of
 * a hexagon, so the nearest corner tells a pixel which cell it is in, with no pinching at the poles.
 */
function hexSphere(): THREE.BufferGeometry {
  if (hexGeo) return hexGeo
  const g = new THREE.IcosahedronGeometry(1, 6), p = g.attributes.position, n = p.count
  const bary = new Float32Array(n * 3), corners = [0, 1, 2].map(() => new Float32Array(n * 3))
  for (let i = 0; i < n; i++) {
    bary[i * 3 + (i % 3)] = 1
    const t = i - (i % 3)
    for (let k = 0; k < 3; k++) corners[k].set([p.getX(t + k), p.getY(t + k), p.getZ(t + k)], i * 3)
  }
  g.setAttribute('bary', new THREE.BufferAttribute(bary, 3))
  corners.forEach((c, k) => g.setAttribute(`corner${k}`, new THREE.BufferAttribute(c, 3)))
  return (hexGeo = g)
}

const shieldShader = {
  vertexShader: /* glsl */ `
    attribute vec3 bary; attribute vec3 corner0; attribute vec3 corner1; attribute vec3 corner2;
    varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vB; varying vec3 vA0; varying vec3 vA1; varying vec3 vA2;
    void main() {
      vP = position; vB = bary; vA0 = corner0; vA1 = corner1; vA2 = corner2;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * position); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float time; uniform float since; uniform float gone; uniform vec3 strike;
    varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vB; varying vec3 vA0; varying vec3 vA1; varying vec3 vA2;
    void main() {
      vec3 b = vB;
      float hi = max(b.x, max(b.y, b.z)), lo = min(b.x, min(b.y, b.z)), mid = b.x + b.y + b.z - hi - lo;
      vec3 cell = normalize(b.x == hi ? vA0 : b.y == hi ? vA1 : vA2);
      float px = fwidth(hi - mid);
      float border = 1.0 - smoothstep(0.04, 0.07 + px * 1.5, hi - mid);
      border *= clamp(0.35 / max(px, 0.35 * 0.25), 0.25, 1.0);
      float luck = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      // when it fails the cells go out one at a time
      if (gone > luck * 0.8 + 0.15) discard;
      float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
      float far = acos(clamp(dot(cell, strike), -1.0, 1.0));
      // the wave leaves the point that was struck, cell by cell, and weakens as it goes round
      float wave = exp(-pow((far - since * 3.6) * 4.2, 2.0)) * exp(-since * 1.5) * step(since, 3.0);
      float core = exp(-far * far * 9.0) * exp(-since * 4.0);
      float sweep = pow(0.5 + 0.5 * sin(cell.y * 5.0 - time * 1.3 + luck * 1.2), 6.0);
      float a = rim * 0.42 + border * (0.035 + rim * 0.3 + 0.08 * sweep) + wave * (0.32 + border * 0.7) + core * 0.9 + gone * 0.5;
      // thin where it meets the ground
      a *= smoothstep(-0.55, -0.1, vP.y);
      vec3 c = mix(vec3(0.16, 0.8, 0.68), vec3(0.75, 1.0, 0.95), clamp(rim * 0.4 + wave + core, 0.0, 1.0));
      gl_FragColor = vec4(c * (1.1 + wave * 1.6 + core * 4.0), clamp(a, 0.0, 1.0));
    }`,
}

let beamMat: THREE.ShaderMaterial | null = null
let beamGeo: THREE.BufferGeometry | null = null
const beamLevel = { value: 0 }
/** the light of a lamp in the air: a cone along +x that fades with distance and toward its edge */
function beam(): THREE.Mesh {
  beamGeo ??= new THREE.CylinderGeometry(1.7, 0.1, 9, 20, 1, true).rotateZ(-Math.PI / 2).translate(4.5, 0, 0)
  beamMat ??= new THREE.ShaderMaterial({
    uniforms: { uLevel: beamLevel }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying float vX; varying vec3 vN; varying vec3 vV; void main() { vX = position.x / 9.0; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uLevel; varying float vX; varying vec3 vN; varying vec3 vV; void main() { float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(vec3(1.0, 0.88, 0.66), uLevel * f * pow(1.0 - vX, 1.8)); }',
  })
  const m = new THREE.Mesh(beamGeo, beamMat)
  m.renderOrder = 3
  return m
}

/** What lies on the ground under a tank: its soft shadow, a faint light in the player's colour, and a pulse on its turn. */
const underShader = {
  vertexShader: /* glsl */ `
    attribute float reach; varying float vR; varying float vFog;
    void main() { vR = reach; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFog = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: /* glsl */ `
    uniform vec3 tint; uniform float turn; uniform float beat; uniform float shade; uniform float glow; uniform float haze;
    varying float vR; varying float vFog;
    void main() {
      float shadow = smoothstep(0.62, 0.12, vR) * shade;
      float halo = exp(-pow((vR - 0.5) / 0.2, 2.0)) * 0.1 * turn;
      float ring = exp(-pow((vR - 0.62 - 0.03 * sin(beat * 2.6)) / 0.022, 2.0)) * turn;
      float wave = exp(-pow((vR - mix(0.55, 1.0, fract(beat * 0.45))) / 0.05, 2.0)) * (1.0 - fract(beat * 0.45)) * turn * 0.6;
      float seen = exp(-haze * haze * vFog * vFog);
      vec3 light = tint * ((halo * (1.0 + turn * (1.4 + 0.6 * sin(beat * 2.6))) + ring * 0.6 + wave) * glow * smoothstep(1.0, 0.85, vR));
      gl_FragColor = vec4(light * seen, shadow * seen);
    }`,
}
const UNDER_R = 6.4, UNDER_SPOKES = 28, UNDER_RINGS = 7
function underGeometry(): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0], reach: number[] = [0], index: number[] = []
  for (let r = 1; r <= UNDER_RINGS; r++) for (let s = 0; s < UNDER_SPOKES; s++) {
    const a = (s / UNDER_SPOKES) * Math.PI * 2, k = r / UNDER_RINGS
    pos.push(Math.cos(a) * k * UNDER_R, 0, Math.sin(a) * k * UNDER_R); reach.push(k)
    const at = (rr: number, ss: number) => (rr === 0 ? 0 : 1 + (rr - 1) * UNDER_SPOKES + (ss % UNDER_SPOKES))
    if (r === 1) index.push(0, at(1, s + 1), at(1, s))
    else index.push(at(r - 1, s), at(r - 1, s + 1), at(r, s), at(r, s), at(r - 1, s + 1), at(r, s + 1))
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('reach', new THREE.Float32BufferAttribute(reach, 1))
  g.setIndex(index)
  return g
}

/** Hot flecks thrown from the hull: a ring buffer of points whose flight is worked out on the graphics card. */
function sparkPool(count: number): { points: THREE.Points; emit(p: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number): void; tick(time: number): void; dispose(): void } {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(count * 3), vel = new Float32Array(count * 3), born = new Float32Array(count * 2).fill(-99)
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('vel', new THREE.BufferAttribute(vel, 3)); g.setAttribute('born', new THREE.BufferAttribute(born, 2))
  const mat = new THREE.ShaderMaterial({
    uniforms: { now: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `attribute vec3 vel; attribute vec2 born; uniform float now; varying float k;
      void main() { float t = now - born.x; k = 1.0 - t / born.y; vec3 p = position + vel * t * (1.0 - 0.25 * t) - vec3(0.0, 11.0, 0.0) * t * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = k > 0.0 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = max(1.5, 95.0 / -mv.z) * (0.5 + k); }`,
    fragmentShader: 'varying float k; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(mix(vec3(3.0, 0.5, 0.05), vec3(6.0, 4.2, 2.0), k) , (1.0 - d * 2.0) * min(1.0, k * 2.0)); }',
  })
  const points = new THREE.Points(g, mat)
  points.frustumCulled = false
  points.renderOrder = 5
  points.visible = false
  let next = 0, now = 0, until = 0
  return {
    points,
    emit(p, dir, n, speed) {
      for (let i = 0; i < Math.min(n, count); i++) {
        const j = next++ % count, r = () => Math.random() - 0.5
        pos.set([p.x, p.y, p.z], j * 3)
        const s = speed * (0.4 + Math.random())
        vel.set([(dir.x + r() * 1.5) * s, (dir.y + 0.35 + r() * 1.2) * s, (dir.z + r() * 1.5) * s], j * 3)
        born.set([now, 0.35 + Math.random() * 0.6], j * 2)
      }
      until = now + 1.1
      for (const a of ['position', 'vel', 'born']) g.attributes[a].needsUpdate = true
    },
    tick(time) { now = time; mat.uniforms.now.value = time; points.visible = time < until },
    dispose() { g.dispose(); mat.dispose() },
  }
}

let embersTex: THREE.CanvasTexture | null = null
/** what is left inside a burnt hull, seen from above: black with a few beds of coals */
function embersTexture(): THREE.CanvasTexture {
  if (embersTex) return embersTex
  const c = document.createElement('canvas'), S = 64
  c.width = c.height = S
  const g = c.getContext('2d')!
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S)
  for (let i = 0; i < 46; i++) {
    const a = i * 2.4, r = Math.sqrt(i / 46) * 23, x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r, s = 1.5 + ((i * 7) % 5)
    const q = g.createRadialGradient(x, y, 0, x, y, s)
    q.addColorStop(0, `rgba(255,${120 + ((i * 53) % 100)},70,${0.25 + ((i * 31) % 10) / 14})`); q.addColorStop(1, 'rgba(120,20,0,0)')
    g.fillStyle = q; g.fillRect(x - s, y - s, s * 2, s * 2)
  }
  embersTex = new THREE.CanvasTexture(c)
  embersTex.colorSpace = THREE.SRGBColorSpace
  return embersTex
}

/** how high the turret ring sits on each body */
const RING_TOP = [1.285, 1.79, 1.2, 1.7, 1.48, 1.4, 1.44, 1.7]
const UP = new THREE.Vector3(0, 1, 0)

/** Builds one of the four vehicles in a player's colour and paint scheme. All geometry is made here; nothing is loaded. */
export function buildTank(body: number, color: number, paintScheme = 0, world: TankWorld = {}, parts: { top?: number; gear?: number } = {}): TankModel {
  const scheme = Number.isInteger(paintScheme) && paintScheme >= 0 && paintScheme < FINISH.length ? paintScheme : 0
  const which = VEHICLES[body] ? body : 0, kind = driveOf(which), low = !!world.low, calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const v = VEHICLES[which]()
  const { mats: plain, dials } = kit(color, scheme, low)
  // a vehicle that brings its own shade wears materials of its own, each reading that picture
  const mats = plain
  if (v.shade) {
    for (const key of Object.keys(plain) as Mat[]) {
      const m = (key === 'paint' || key === 'duct' || key === 'lamp' || key === 'beacon' ? plain[key] : (mats[key] = plain[key].clone())) as THREE.MeshStandardMaterial
      m.aoMap = v.shade
      m.aoMapIntensity = 1
    }
  }
  const paint = mats.paint as THREE.MeshStandardMaterial, duct = mats.duct as THREE.MeshStandardMaterial, lampMat = mats.lamp as THREE.MeshStandardMaterial, beacon = mats.beacon as THREE.MeshStandardMaterial
  const tint = new THREE.Color(color), group = new THREE.Group()
  // the hull gets materials of its own where it has wheels, so that each tank turns only its own
  const roll = { value: 0 }
  const hullMats = { ...mats, steel: mats.steel.clone(), rubber: mats.rubber.clone(), bright: mats.bright.clone() }
  for (const m of [hullMats.steel, hullMats.rubber, hullMats.bright, mats.paint]) turning(m, roll)
  const hull = v.hull.build(hullMats), turret = v.turret.build(mats), gun = v.gun.build(mats)
  // the player's own fittings, measured against the bare hull and turret so they sit right on every body
  const top = parts.top ?? 0, gear = parts.gear ?? 0
  const space = (o: THREE.Object3D): Space => { const b = new THREE.Box3().setFromObject(o); return { min: b.min.toArray(), max: b.max.toArray() } }
  const onTop = topPart(top, space(turret)), onHull = gearPart(gear, space(hull), v.legs.length > 0, v.hang)
  if (onTop) turret.add(...onTop.build(mats).children)
  if (onHull) hull.add(...onHull.build(mats).children)
  // the gun is built around its own pivot, so it is marked as high up and stays out of the mud
  gun.traverse(o => { const e = (o as THREE.Mesh).geometry?.attributes.edge; if (e) for (let i = 0; i < e.count; i++) e.setX(i, e.getX(i) * 0.99 + 2) })
  const pivot = new THREE.Group()
  // where the gun turns up and down: at the turret's middle unless the vehicle says its trunnions are further forward
  const trunnion = v.trunnion ?? 0
  pivot.position.set(trunnion, 1.8, 0)
  gun.position.x = -trunnion
  pivot.add(gun)
  turret.add(pivot)
  const fans = v.fans.map(f => {
    const m = f.b.build(mats)
    m.position.set(...f.at)
    hull.add(m)
    return m
  })
  const legs = v.legs.map((l, i) => {
    const mesh = l.b.build(mats), at = new THREE.Group(), dx = l.foot[0] - l.hip[0], dz = l.foot[2] - l.hip[2], reach = Math.hypot(dx, dz)
    mesh.position.set(-l.hip[0], -l.hip[1], -l.hip[2])
    at.position.set(...l.hip)
    at.add(mesh)
    hull.add(at)
    // turning about this axis lifts the foot
    return { at, foot: l.foot, reach, axis: new THREE.Vector3(-dz / reach, 0, dx / reach), phase: i % 4 === 0 || i % 4 === 3 ? 0 : Math.PI, lift: 0 }
  })
  /*
   * group: where the rules say the tank is
   *   shift: trails behind a sudden move, so driving is smooth
   *     frame: turned and tilted to the ground
   *       rock: suspension, recoil, knocks and engine shake
   *         hull, turret
   */
  const shift = new THREE.Group(), frame = new THREE.Group(), rock = new THREE.Group()
  frame.scale.setScalar(SCALE)
  rock.add(hull, turret)
  frame.add(rock)
  shift.add(frame)
  group.add(shift)

  // antenna rods bend, so each is a small tube whose rings are moved every frame
  const RINGS = 6, SIDES = 5, beadGeo = new THREE.SphereGeometry(0.06, 10, 8)
  const whips = ([[v.hull, hull], [v.turret, turret]] as const).flatMap(([b, on]) => b.whips.map(w => {
    const g = new THREE.CylinderGeometry(0.012, 0.024, w.h, SIDES, RINGS, true), mesh = new THREE.Mesh(g, mats.steel), bead = new THREE.Mesh(beadGeo, beacon)
    mesh.position.set(...w.at)
    mesh.castShadow = true
    mesh.frustumCulled = false
    mesh.add(bead)
    on.add(mesh)
    return { ...w, on, mesh, bead, rest: (g.attributes.position.array as Float32Array).slice(), x: 0, z: 0, vx: 0, vz: 0 }
  }))
  const flick = (x: number, z: number) => { for (const w of whips) { const a = -w.on.rotation.y, c = Math.cos(a), s = Math.sin(a); w.vx += x * c + z * s; w.vz += z * c - x * s } }

  // the lamps' beams, and at night a real light in front
  const front = v.hull.lights.filter(l => l[1] < 1.5).slice(0, 2)
  const beams = low ? [] : front.map(l => { const m = beam(); m.position.set(...l); m.rotation.z = -0.1; hull.add(m); return m })
  let spot: THREE.SpotLight | null = null

  const under = new THREE.Mesh(underGeometry(), new THREE.ShaderMaterial({
    ...underShader, uniforms: { tint: { value: tint }, turn: { value: 0 }, beat: { value: 0 }, shade: { value: 0.55 }, glow: { value: 1 }, haze: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
  }))
  under.renderOrder = 1
  under.frustumCulled = false
  const underU = under.material.uniforms
  shift.add(under)

  const shieldMat = new THREE.ShaderMaterial({ ...shieldShader, uniforms: { time: { value: 0 }, since: { value: 9 }, gone: { value: 0 }, strike: { value: new THREE.Vector3(1, 0, 0) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  const shield = new THREE.Mesh(hexSphere(), shieldMat)
  shield.scale.setScalar(5.3)
  shield.position.y = 1.8
  shield.visible = false
  shield.renderOrder = 3
  shift.add(shield)

  const sparks = sparkPool(low ? 16 : 56)
  shift.add(sparks.points)

  // the hole the turret leaves, still hot
  const pit = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.72, 0.1, 20), new THREE.MeshStandardMaterial({ color: 0x050404, roughness: 1, emissive: 0xff6a1c, emissiveIntensity: 0, emissiveMap: embersTexture() }))
  pit.position.y = RING_TOP[which]
  pit.visible = false
  hull.add(pit)

  // parachute: a gored canopy in the player's colour and white, with rigging
  const chute = new THREE.Group()
  const canopyGeo = new THREE.SphereGeometry(3.4, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2.3)
  const cp = canopyGeo.attributes.position, cc = new Float32Array(cp.count * 3)
  for (let i = 0; i < cp.count; i++) {
    const a = Math.atan2(cp.getZ(i), cp.getX(i)) + Math.PI, gore = Math.floor((a / (Math.PI * 2)) * 12 - 1e-4) % 2
    // scallop the hem between the lines
    const edge = Math.max(0, 1 - cp.getY(i) / 3.4)
    cp.setY(i, cp.getY(i) + Math.abs(Math.sin(a * 6)) * 0.3 * edge * edge)
    cc.set(gore ? [tint.r, tint.g, tint.b] : [0.9, 0.87, 0.8], i * 3)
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
  shift.add(chute)

  const label = labelSprite()
  shift.add(label.sprite)

  const seed = (color % 97) / 10
  let wreck = false, flat = false, hidden = false, active = false, shieldOn = false, damage = 0
  // aim: what is asked for, and where the turret has got to
  let wantHead = 0, wantElev = 45, head = 0, elev = 45, aimed = false
  // the hull's own direction, which follows the way it drives
  let nose = 0, wantNose = 0, pace = 0, stride = 0
  let kick = 0, slide = 0, rx = 0, rz = 0, vrx = 0, vrz = 0, clock = seed, wreckAge = 99, groundAge = 9
  let puffIn = 0, sparkIn = 2, fumeIn = Math.random()
  // drawn only where something nearer is in the way
  const ghosts: THREE.Mesh[] = [], ghostMat = new THREE.MeshBasicMaterial({ color: tint.clone().lerp(new THREE.Color(0xffffff), 0.35), transparent: true, opacity: 0, depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false })
  const last = new THREE.Vector3(NaN), underAt = new THREE.Vector3(NaN)
  const tilt = new THREE.Quaternion(), goal = new THREE.Quaternion(), q = new THREE.Quaternion(), a3 = new THREE.Vector3(), b3 = new THREE.Vector3(), aim3 = new THREE.Vector3()
  const ground = world.ground ?? null
  /** height of the land near the tank, measured from the tank's own height */
  const rise = (x: number, z: number) => (ground ? ground(group.position.x + shift.position.x + x, group.position.z + shift.position.z + z) - group.position.y : 0)
  const swap = (from: THREE.Object3D, on: boolean) => from.traverse(o => {
    const m = o as THREE.Mesh, key = m.userData.mat as Mat | undefined
    if (key && key !== 'paint' && key !== 'duct') m.material = on ? burnt() : mats[key]
  })

  // a turret that has been blown off flies in a frame of its own, about its middle
  const loose = new THREE.Group()
  loose.scale.setScalar(SCALE)
  const MID = 1.85, tossWay = seed * 2.3 + 0.6, tossFar = 5 + (seed % 1) * 1.6
  let toss = -1
  const spinAxis = new THREE.Vector3(-Math.sin(tossWay), 0, Math.cos(tossWay)), restTurn = new THREE.Quaternion()
  function placeLoose(): void {
    const x = Math.cos(tossWay) * tossFar, z = Math.sin(tossWay) * tossFar, floor = rise(x, z) + 0.62
    const p = tossPath(toss, 1.85 * SCALE, floor)
    loose.position.set(x * p.along, p.y, z * p.along)
    // two turns in the air, then it settles leaning on its gun, at the slope of the ground
    const e = 0.8, n = a3.set(rise(x - e, z) - rise(x + e, z), e * 2, rise(x, z - e) - rise(x, z + e)).normalize()
    restTurn.setFromUnitVectors(UP, n).multiply(q.setFromAxisAngle(spinAxis, 0.42)).multiply(goal.setFromAxisAngle(UP, -tossWay * 1.7))
    const left = Math.max(0, 1 - toss / 1.72)
    loose.quaternion.setFromAxisAngle(spinAxis, -left * left * 13).multiply(restTurn)
    if (p.done) toss = 99
  }

  const model: TankModel = {
    group, body, color, paint: paintScheme, top, gear,
    nose: () => wantNose,
    setAim(heading, elevation) {
      if (wreck) return
      wantHead = heading; wantElev = elevation
      if (!aimed) { aimed = true; head = nose = wantNose = heading; elev = elevation }
    },
    setShield(on) {
      if (on === shieldOn) return
      shieldOn = on
      if (on) { shieldMat.uniforms.gone.value = 0; shieldMat.uniforms.since.value = 9; shield.visible = !wreck }
    },
    setChute(on) { chute.visible = on },
    setLabel(name, hp, sh, on) { active = on; label.draw(name, hp, sh, color, on) },
    setHidden(on) { hidden = on; label.sprite.visible = !on && !wreck },
    recoil() {
      kick = 1
      // the shell has already left along the true aim, so the gun is brought there at once
      head = wantHead; elev = wantElev
      const c = Math.cos(turret.rotation.y), s = Math.sin(turret.rotation.y), k = calm ? 0.35 : 1
      vrz += c * 1.35 * k; vrx += s * 1.35 * k
      slide = 0.26 * k
      flick(-3.5, 0)
    },
    hit(from, dmg, shielded) {
      const p = group.position
      a3.set(from.x - p.x, from.y - p.y - 1.8, from.z - p.z)
      if (a3.lengthSq() < 0.01) a3.set(0, 1, 0)
      a3.normalize()
      if (shield.visible || shielded) {
        ;(shieldMat.uniforms.strike.value as THREE.Vector3).copy(a3)
        shieldMat.uniforms.since.value = 0
      }
      const hard = Math.min(1, 0.25 + dmg / 45) * (shielded ? 0.4 : 1) * (calm ? 0.3 : 1)
      // pushed away from the blast: the top leans over and the springs bring it back
      b3.copy(a3).setY(0).applyQuaternion(q.copy(frame.quaternion).invert())
      vrz += b3.x * 2.4 * hard; vrx -= b3.z * 2.4 * hard
      flick(-b3.x * 5 * hard, -b3.z * 5 * hard)
      if (!shielded) sparks.emit(b3.copy(a3).multiplyScalar(1.9).setY(Math.max(0.8, a3.y * 2 + 2)), a3, 10 + dmg, 7)
    },
    setDamage(level) {
      if (wreck) return
      damage = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0
      dials.uHurt.value = damage
      dials.uWear.value = Math.max(dials.uWear.value, (scheme === 5 ? 0.1 : 0.45) + damage * 0.5)
      if (low) paint.color.setScalar(1).lerp(b3Color, damage * 0.7)
    },
    setWreck(on, blown = false, whole = false) {
      if (on === wreck) return
      wreck = on
      // a tank that stands again stands at its full height
      if (!on) model.setFlat(false)
      label.sprite.visible = !on && !hidden
      shield.visible = false
      shieldOn = false
      chute.visible = false
      pit.visible = on
      swap(hull, on); swap(turret, on)
      for (const w of whips) { w.mesh.material = on ? burnt() : mats.steel; w.bead.visible = !on }
      if (on) {
        dials.uHurt.value = 1.25
        dials.uHeat.value = blown ? 1 : 0.2
        paint.color.setHex(low ? 0x1c1714 : 0xb8aea6); duct.color.copy(paint.color)
        wreckAge = blown ? 0 : 99
        pivot.rotation.z = -0.1
        if (whole) {
          // the turret stays where it is, and nothing is thrown
          toss = -1
          pit.visible = false
        } else {
          toss = blown ? 0 : 99
          turret.rotation.set(0, 0, 0)
          turret.position.set(0, -MID, 0)
          loose.add(turret)
          shift.add(loose)
          placeLoose()
        }
        // hatches and springs: whatever is left of the ammunition goes up through the hole
        if (blown) sparks.emit(b3.set(0, 2.6, 0), UP, 56, 13)
      } else {
        dials.uHurt.value = 0; dials.uHeat.value = 0
        paint.color.set(0xffffff); duct.color.copy(paint.color)
        turret.position.set(0, 0, 0)
        turret.rotation.set(0, 0, 0)
        rock.add(turret)
        shift.remove(loose)
        rx = rz = vrx = vrz = 0
        damage = 0
      }
    },
    setFlat(on) {
      if (on === flat) return
      flat = on
      if (on && turret.parent === loose) {
        // whatever flattened the hull flattened the turret with it
        toss = -1
        turret.position.set(0, 0, 0)
        rock.add(turret)
        shift.remove(loose)
        pit.visible = false
      }
      frame.scale.set(SCALE * (on ? FLAT_WIDE : 1), SCALE * (on ? FLAT_HIGH : 1), SCALE * (on ? FLAT_WIDE : 1))
    },
    setGhost(amount) {
      if (amount > 0.01 && !ghosts.length) {
        const made: THREE.Mesh[] = []
        group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.mat && m.userData.mat !== 'lamp' && m.userData.mat !== 'beacon') made.push(m) })
        for (const m of made) {
          const g = new THREE.Mesh(m.geometry, ghostMat)
          g.position.copy(m.position); g.quaternion.copy(m.quaternion); g.scale.copy(m.scale)
          g.renderOrder = 9
          m.parent!.add(g)
          ghosts.push(g)
        }
      }
      ghostMat.opacity = amount * 0.32
      for (const g of ghosts) g.visible = amount > 0.01 && !wreck
    },
    exhaust(dt) {
      if (!group.visible || hidden || wreck || kind === 2 || chute.visible) return null
      const hard = pace > 0.6
      fumeIn -= dt * (hard ? 11 : 1.6)
      if (fumeIn > 0) return null
      fumeIn = 0.7 + Math.random() * 0.6
      a3.set(...v.vents[Math.random() < 0.5 ? 0 : 1])
      rock.localToWorld(a3)
      return { x: a3.x, y: a3.y, z: a3.z, hard }
    },
    smoke(dt) {
      if (!group.visible || (hidden && !wreck)) return null
      const stage = damageStage(damage), early = wreck && wreckAge < 6
      const rate = wreck ? (early ? 9 : 3.2) : stage === 3 ? 4.5 : stage === 2 ? 1.8 : 0
      puffIn -= dt * rate
      if (puffIn > 0 || rate === 0) return null
      puffIn = 0.6 + Math.random() * 0.8
      const at = v.vents[wreck ? 2 : Math.floor(Math.random() * (stage === 3 ? 2 : 1))]
      if (wreck) a3.set((Math.random() - 0.5) * 1.3, RING_TOP[which], (Math.random() - 0.5) * 1.3)
      else a3.set(...at)
      rock.localToWorld(a3)
      return { x: a3.x, y: a3.y, z: a3.z, flame: Math.random() < (wreck ? (early ? 0.8 : 0.35) : stage === 3 ? 0.4 : 0) }
    },
    update(dt, time) {
      clock += dt
      const p = group.position, live = !wreck
      // ---- a sudden step is a drive: let the picture catch up with it
      if (!(Math.abs(p.x - last.x) + Math.abs(p.z - last.z) < 60)) { shift.position.set(0, 0, 0); groundAge = 9 }
      else {
        const dx = p.x - last.x, dy = p.y - last.y, dz = p.z - last.z, far = Math.hypot(dx, dz)
        if (far > 0.01 && far < 4 && Math.abs(dy) < 4 && live) {
          shift.position.x -= dx; shift.position.y -= dy; shift.position.z -= dz
          wantNose = reverseOrForward(nose, Math.atan2(dz, dx))
          dials.uMud.value = Math.min(1, dials.uMud.value + far * 0.012)
          flick(-dx * 1.2, -dz * 1.2)
        } else if (far >= 4) { shift.position.set(0, 0, 0); groundAge = 9 }
      }
      last.copy(p)
      const before = shift.position.length(), ease = Math.exp(-dt * 6.5)
      shift.position.multiplyScalar(ease)
      const moved = before - shift.position.length()
      pace += ((dt > 0 ? moved / dt : 0) - pace) * (1 - Math.exp(-dt * 8))
      stride += moved
      // wheels turn the way it is going: forward when the picture is catching up along the nose
      roll.value += moved / SCALE * (shift.position.x * Math.cos(nose) + shift.position.z * Math.sin(nose) > 0 ? -1 : 1)
      const rolling = Math.min(1, pace / 5)
      nose = easeAngle(nose, wantNose, 1 - Math.exp(-dt * (1.5 + rolling * 6)))

      // ---- stand on the ground
      const c = Math.cos(nose), s = Math.sin(nose), L = 2.7, W = 1.9
      const f = rise(c * L, s * L), b = rise(-c * L, -s * L), r = rise(-s * W, c * W), l = rise(s * W, -c * W), mid = rise(0, 0)
      const aloft = mid + shift.position.y < -1.2 || chute.visible
      const lean = aloft ? 0 : kind === 3 ? 0.4 : kind === 2 ? 0.75 : 1
      // the slope along the hull and across it, no steeper than it could stand
      let along = THREE.MathUtils.clamp((f - b) / (2 * L), -0.75, 0.75) * lean
      const across = THREE.MathUtils.clamp((r - l) / (2 * W), -0.6, 0.6) * lean
      // the Hover's fans hang low well behind the point measured above: with a bank rising behind it, it noses down as far as the fans need
      const FAN = 4.3, low2 = which === 2 && !aloft, fan = low2 ? rise(-c * FAN, -s * FAN) : 0
      if (low2) along = Math.min(along, THREE.MathUtils.clamp((f - fan) / (L + FAN), -0.75, 0.75))
      a3.set(-c * along + s * across, 1, -s * along - c * across).normalize()
      const list = live && damageStage(damage) === 3 ? 0.085 : wreck && !flat ? 0.11 : 0
      goal.setFromUnitVectors(UP, a3).multiply(q.setFromAxisAngle(UP, -nose)).multiply(q.setFromAxisAngle(b3.set(1, 0, 0), list))
      if (wreck && !flat) goal.multiply(q.setFromAxisAngle(b3.set(0, 0, 1), 0.06))
      if (groundAge > 8) tilt.copy(goal); else tilt.slerp(goal, 1 - Math.exp(-dt * 9))
      frame.quaternion.copy(tilt)
      const sit = aloft ? 0 : THREE.MathUtils.clamp((f + b + r + l) / 4 - mid, -0.5, 0.5)
      // and rides a little higher where even that leaves the fans in the bank (their underside is 0.63 above the hull's foot)
      const clear = low2 && !wreck ? THREE.MathUtils.clamp(fan + 0.1 - (sit - along * FAN + 0.63), 0, 0.9) : 0
      // a wreck sinks onto its belly; a flattened one has next to no height left to sink by, or it would go under the grass
      const sink = wreck ? (kind === 3 ? 0.85 : kind === 2 ? 0.45 : 0.22) * (flat ? FLAT_HIGH : 1) : 0
      let y = sit + clear - sink
      if (flat && world.sea) y = Math.max(y, world.sea() + 0.15 - group.position.y)
      frame.position.y += (y - frame.position.y) * (groundAge > 8 ? 1 : 1 - Math.exp(-dt * 9))

      // ---- springs: recoil, knocks, engine
      const steps = dt > 0.02 ? 2 : 1, h = dt / steps
      for (let i = 0; i < steps; i++) {
        vrx += (-95 * rx - 7.5 * vrx) * h; vrz += (-95 * rz - 7.5 * vrz) * h
        rx += vrx * h; rz += vrz * h
      }
      kick *= Math.exp(-dt * 3.4)
      slide *= Math.exp(-dt * 5)
      const hum = live && !calm && kind !== 2 ? 0.0035 + rolling * 0.007 : 0
      rock.rotation.set(THREE.MathUtils.clamp(rx, -0.3, 0.3) + Math.sin(clock * 61) * hum, 0, THREE.MathUtils.clamp(rz, -0.3, 0.3) + Math.sin(clock * 47 + 1) * hum * 0.8 + rolling * 0.02)
      rock.position.set(-Math.cos(turret.rotation.y) * slide, Math.sin(clock * 53) * hum * 1.4, Math.sin(turret.rotation.y) * slide)
      if (live && kind === 2) {
        rock.position.y += 0.25 + Math.sin(time * 2.2 + seed) * 0.1
        rock.rotation.z += Math.sin(time * 1.3 + seed) * 0.012
        for (const fan of fans) fan.rotation.x = time * 30
      } else if (live && kind === 3) rock.position.y += Math.sin(time * 1.6 + seed) * 0.03 + Math.abs(Math.sin(stride * 1.5)) * 0.08 * rolling

      // ---- a walker puts each foot where the ground is
      for (const g of legs) {
        a3.set(g.foot[0], 0, g.foot[2]).multiplyScalar(SCALE).applyQuaternion(frame.quaternion)
        const want = aloft ? -0.4 : THREE.MathUtils.clamp((rise(a3.x, a3.z) - a3.y - frame.position.y) / SCALE - rock.position.y, -0.75, 0.9)
        const swing = stride * 1.5 + g.phase, up = Math.max(0, Math.sin(swing)) * 0.5 * rolling
        g.lift += (want - g.lift) * (1 - Math.exp(-dt * 12))
        g.at.quaternion.setFromAxisAngle(g.axis, Math.asin(THREE.MathUtils.clamp((g.lift + up) / g.reach, -0.8, 0.8))).multiply(q.setFromAxisAngle(UP, Math.cos(swing) * 0.22 * rolling))
      }

      // ---- turret and gun ease to the aim, which is a direction in the world however the hull stands
      if (live) {
        head = easeAngle(head, wantHead, 1 - Math.exp(-dt * 11))
        elev += (wantElev - elev) * (1 - Math.exp(-dt * 10))
        const ce = Math.cos(elev * DEG)
        aim3.set(Math.cos(head) * ce, Math.sin(elev * DEG), Math.sin(head) * ce).applyQuaternion(q.copy(frame.quaternion).invert())
        turret.rotation.y = -Math.atan2(aim3.z, aim3.x)
        // something tall on the stern: turned that way, the gun is carried over it, however low it is aimed
        const over = v.clear ? v.clear.lift * DEG * THREE.MathUtils.smoothstep(v.clear.arc * DEG - (Math.PI - Math.abs(turret.rotation.y)), 0, v.clear.arc * DEG * 0.25) : -9
        pivot.rotation.z = Math.max(over, Math.asin(THREE.MathUtils.clamp(aim3.y, -1, 1)))
      } else if (toss >= 0) {
        if (toss < 99) toss += dt
        placeLoose()
      }
      gun.position.x = -trunnion - Math.min(1, kick * 1.15) * (kind === 3 ? 0.3 : 0.75)

      // ---- antennas
      const wind = world.wind?.() ?? { x: 2, z: 1 }
      for (const w of whips) {
        const turn = nose - (w.on === turret && live ? turret.rotation.y : 0), tc = Math.cos(turn), ts = Math.sin(turn), gust = 0.012 * w.h * (1 + 0.6 * Math.sin(time * 1.7 + w.at[2] * 5))
        const wx = (wind.x * tc + wind.z * ts) * gust, wz = (wind.z * tc - wind.x * ts) * gust
        for (let i = 0; i < steps; i++) {
          w.vx += (-120 * (w.x - wx) - 3.2 * w.vx + (calm ? 0 : Math.sin(clock * 29 + w.h) * rolling * 14)) * h
          w.vz += (-120 * (w.z - wz) - 3.2 * w.vz + (calm ? 0 : Math.cos(clock * 23) * rolling * 14)) * h
          w.x = THREE.MathUtils.clamp(w.x + w.vx * h, -w.h * 0.6, w.h * 0.6); w.z = THREE.MathUtils.clamp(w.z + w.vz * h, -w.h * 0.6, w.h * 0.6)
        }
        const at = w.mesh.geometry.attributes.position
        const slack = wreck ? 0.5 : 0
        for (let i = 0; i < at.count; i++) {
          const u = w.rest[i * 3 + 1] / w.h + 0.5, uu = u * u
          at.setXYZ(i, w.rest[i * 3] - w.lean * w.h * u + (w.x + slack) * uu, u * w.h - (Math.abs(w.x) + Math.abs(w.z) + slack) * 0.3 * uu, w.rest[i * 3 + 2] + (w.z + slack * 0.5) * uu)
        }
        at.needsUpdate = true
        w.bead.position.set(-w.lean * w.h + w.x, w.h, w.z)
      }

      // ---- lamps
      const night = !!world.night?.(), on = live && !hidden && (night || !!world.dim?.())
      const lampGoal = on ? 9 : live ? 0.7 : 0
      lampMat.emissiveIntensity += (lampGoal - lampMat.emissiveIntensity) * Math.min(1, dt * 4)
      if (on) beamLevel.value = night ? 0.2 : 0.1
      for (const m of beams) m.visible = on
      if (night && !low && !spot) {
        spot = new THREE.SpotLight(0xfff0cf, 0, 70, 0.5, 0.85, 1.3)
        spot.position.set(3.1, 1.3, 0)
        spot.target.position.set(14, 0.2, 0)
        frame.add(spot, spot.target)
      } else if (!night && spot) { frame.remove(spot, spot.target); spot.dispose(); spot = null }
      // dimmed rather than taken away: a change in the number of lights would make every surface compile again
      if (spot) spot.intensity = live ? 380 : 0

      // ---- presence: a rim in the player's colour and a light on the ground, stronger on its turn
      const turnGoal = active && live && !hidden ? 1 : 0
      underU.turn.value += (turnGoal - underU.turn.value) * Math.min(1, dt * 5)
      underU.beat.value = time
      underU.glow.value = live && !hidden ? (night ? 0.55 : 1) : 0
      underU.shade.value = aloft || kind === 2 ? 0.3 : 0.55
      const fog = (group.parent as THREE.Scene | null)?.fog as THREE.FogExp2 | null | undefined
      underU.haze.value = fog?.density ?? 0
      const pulse = turnGoal ? 0.55 + 0.35 * Math.sin(time * 2.6) : 0
      if (live) dials.uRim.value.copy(tint).multiplyScalar(hidden ? 0 : (night ? 0.1 : 0.05) + pulse * 0.5)
      else dials.uRim.value.setScalar(0)
      beacon.emissiveIntensity = hidden ? 1 : 4 + pulse * 4
      groundAge += dt
      a3.copy(p).add(shift.position)
      if (groundAge > 0.5 || !(a3.distanceToSquared(underAt) < 0.003)) {
        groundAge = 0
        underAt.copy(a3)
        const at = under.geometry.attributes.position
        for (let i = 0; i < at.count; i++) at.setY(i, rise(at.getX(i), at.getZ(i)) - shift.position.y + 0.1)
        at.needsUpdate = true
      }
      under.visible = !(aloft && mid + shift.position.y < -25)

      // ---- shield
      if (shield.visible) {
        const u = shieldMat.uniforms
        u.time.value = time
        u.since.value += dt
        if (!shieldOn) { u.gone.value += dt * 1.9; if (u.gone.value >= 1) shield.visible = false }
      }

      // ---- damage
      sparks.tick(clock)
      if (live && !hidden && damageStage(damage) === 3) {
        sparkIn -= dt
        if (sparkIn <= 0) {
          sparkIn = 0.35 + Math.random() * 1.6
          const at = v.vents[Math.floor(Math.random() * 3)]
          a3.set(...at); shift.worldToLocal(rock.localToWorld(a3))
          sparks.emit(a3, b3.set(Math.random() - 0.5, 0.6, Math.random() - 0.5), 4 + Math.random() * 7, 5)
        }
      }
      if (wreck) {
        const was = wreckAge
        wreckAge += dt
        // two more blasts from inside, then it only smoulders
        for (const [when, n] of [[0.75, 40], [1.9, 28]]) if (was < when && wreckAge >= when) sparks.emit(b3.set(0, 2.4, 0), UP, n, 10)
        dials.uHeat.value = Math.max(0.2 + 0.05 * Math.sin(time * 5 + seed), dials.uHeat.value * Math.exp(-dt * 0.3))
        ;(pit.material as THREE.MeshStandardMaterial).emissiveIntensity = (0.25 + dials.uHeat.value * 3) * (0.8 + 0.2 * Math.sin(time * 13))
      }
      if (chute.visible) chute.rotation.z = Math.sin(time * 3) * 0.08
    },
    dispose() {
      group.traverse(o => { const g = (o as THREE.Mesh).geometry; if (g && g !== hexGeo && g !== beamGeo) g.dispose() })
      for (const m of [ghostMat, hullMats.steel, hullMats.rubber, hullMats.bright, mats.paint, mats.duct, mats.beacon, mats.lamp, under.material, shieldMat, pit.material as THREE.Material, canopy.material as THREE.Material]) m.dispose()
      sparks.dispose()
      spot?.dispose()
      label.sprite.material.map?.dispose()
      label.sprite.material.dispose()
    },
  }
  return model
}
const b3Color = new THREE.Color(0x1c1814)
/** what is left of a flattened wreck's height, and how much wider it has spread */
const FLAT_HIGH = 0.12, FLAT_WIDE = 1.12

export const SHELL_COLOR: Record<ShellKind, number> = {
  slug: 0xffc857, heavy: 0xff9a4a, scatter: 0xffe08a, frag: 0xffe08a, burrower: 0xc9a27a, mud: 0xa9855a, skipper: 0x7df0c4,
  ember: 0xff5a2a, roller: 0x9ad0ff, airburst: 0xd9b3ff, lance: 0x9dfff0, quake: 0xb98cff, sunfall: 0xfff1c2, seeker: 0xff6ad5, trident: 0x8fd3ff, napalm: 0xff7a1a, mole: 0x8a6a4a, smoke: 0xd8dde2, magnet: 0xff3355,
  breaker: 0xffb347, piercer: 0xc9a0ff, dropshot: 0x9fd8ff, furrow: 0xd9a441,
  spotting: 0xf4f1e6,
  shunt: 0x7fb8ff, slowfuse: 0xff4a3a, sapper: 0xf2e85a, minelayer: 0xb7c46a, mire: 0x9a7b4f, patch: 0x8dffb0,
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
    // a Spotting Round is a plain shell with a pale light
    case 'spotting':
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
    case 'breaker':
      // a fat bomb with a blunt nose and a box tail
      b.add(shellBody(0.55, 1.7), 'paint')
      for (const x of [-0.35, 0.2]) b.add(torus(0.56, 0.04, 'x'), 'beacon', x, 0, 0)
      b.add(rod(0.45, 0.3, 0.35, 'x', 12), 'steel', -1, 0, 0)
      fins(-1, 0.7)
      size = 1.5
      break
    case 'piercer':
      // a long hard spike on a short body
      b.add(rod(0.02, 0.2, 1.6, 'x', 10), 'bright', 0.7, 0, 0)
      b.add(rod(0.26, 0.26, 1, 'x', 12), 'paint', -0.5, 0, 0)
      b.add(torus(0.27, 0.03, 'x'), 'beacon', -0.3, 0, 0)
      b.add(rod(0.18, 0.12, 0.1, 'x', 12), 'beacon', -1.05, 0, 0)
      break
    case 'dropshot':
      // a stubby mortar bomb: round in front, a ring of fins behind
      b.add(new THREE.SphereGeometry(0.45, 16, 12).scale(1.5, 1, 1), 'paint', 0.2, 0, 0)
      b.add(torus(0.44, 0.035, 'x'), 'beacon', 0.2, 0, 0)
      b.add(rod(0.2, 0.12, 0.8, 'x', 10), 'steel', -0.7, 0, 0)
      fins(-0.9, 0.55, 6)
      break
    case 'furrow':
      // a shell with a plough blade for a nose
      b.add(rod(0.36, 0.36, 1.1, 'x', 12), 'paint', -0.3, 0, 0)
      b.add(rbox(0.7, 0.9, 0.12, 0.03), 'bright', 0.55, 0, 0)
      b.add(torus(0.37, 0.035, 'x'), 'beacon', -0.2, 0, 0)
      b.add(rod(0.25, 0.2, 0.1, 'x', 12), 'beacon', -0.9, 0, 0)
      break
    case 'shunt':
      // a blunt drum with a wide flat face: made to push, not to cut
      b.add(rod(0.55, 0.55, 0.9, 'x', 16), 'paint')
      b.add(rod(0.62, 0.62, 0.12, 'x', 16), 'bright', 0.5, 0, 0)
      b.add(torus(0.56, 0.04, 'x'), 'beacon', -0.1, 0, 0)
      fins(-0.6, 0.55)
      break
    case 'slowfuse':
      // a squat charge with a clock face on its side and a lit cap
      b.add(rod(0.5, 0.5, 1, 'x', 14), 'paint')
      b.add(rod(0.3, 0.3, 0.08, 'y', 14), 'bright', 0, 0.5, 0)
      b.add(new THREE.SphereGeometry(0.2, 10, 8), 'beacon', 0.6, 0, 0)
      for (const x of [-0.4, 0.4]) b.add(torus(0.51, 0.035, 'x'), 'lamp', x, 0, 0)
      break
    case 'sapper':
      // a bundle of three sticks, taped, with a short aerial
      for (let i = 0; i < 3; i++) b.add(rod(0.2, 0.2, 1.3, 'x', 10), 'paint', 0, Math.cos(i * 2.094) * 0.22, Math.sin(i * 2.094) * 0.22)
      for (const x of [-0.35, 0.35]) b.add(torus(0.42, 0.04, 'x'), 'beacon', x, 0, 0)
      b.add(rod(0.02, 0.02, 0.7, 'y', 6), 'bright', 0.3, 0.55, 0)
      break
    case 'minelayer':
      // a canister with three mine plates stacked along it
      b.add(rod(0.3, 0.3, 1.6, 'x', 12), 'paint')
      for (const x of [-0.45, 0, 0.45]) b.add(rod(0.52, 0.52, 0.14, 'x', 14), 'steel', x, 0, 0)
      b.add(new THREE.SphereGeometry(0.14, 8, 6), 'beacon', 0.85, 0, 0)
      fins(-0.85, 0.5)
      break
    case 'mire':
      // a sagging sack of wet earth, bound round the middle
      b.add(new THREE.IcosahedronGeometry(0.62, 1).scale(1.3, 0.85, 1), 'canvas')
      b.add(torus(0.56, 0.05, 'x'), 'beacon')
      for (let i = 0; i < 4; i++) b.add(new THREE.IcosahedronGeometry(0.2, 0), 'canvas', Math.sin(i * 1.9) * 0.55, -0.35, Math.cos(i * 1.9) * 0.4)
      break
    case 'patch':
      // a round case with a cross on it, where a warhead would be
      b.add(shellBody(0.4, 1.4), 'bright')
      b.add(rbox(0.12, 0.5, 0.9, 0.02), 'beacon', 0.1, 0, 0)
      b.add(rbox(0.12, 0.9, 0.5, 0.02), 'beacon', 0.1, 0, 0)
      b.add(torus(0.41, 0.03, 'x'), 'lamp', -0.45, 0, 0)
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
  glow.scale.setScalar(kind === 'sunfall' ? 14 : kind === 'breaker' ? 10 : kind === 'frag' ? 4 : kind === 'mud' ? 0.01 : 7)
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
