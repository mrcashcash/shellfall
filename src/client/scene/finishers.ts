// Finishers in the scene: the models, and the runner that acts out a finisher's beats on a wreck.
// What happens when is decided in ../finisher.ts; this file only shows and sounds it. Nothing here touches the
// ground, the tanks' state or the match: every mesh it adds it takes away again, but for the sink and the anvil, which
// lie on the wreck they fell on until the ground is new.
// The tumbleweed of a shot that landed miles from anyone is here too: it needs the same things and is cleared away with them.
import * as THREE from 'three'
import type { FinisherId } from '../../shared/finish'
import { finisherPlan, finisherView, leanOf, planEnd, type Cue, type FinisherStep } from '../finisher'
import { Builder, box, rbox, rod, slab, torus, type Mat } from './build'

export interface FinisherDeps {
  scene: THREE.Scene
  camera: THREE.Camera
  /** height of the land */
  ground(x: number, z: number): number
  /** how hard a thump at a place shakes this viewer's picture; nothing under reduced motion */
  fx: { shakeFrom(pos: { x: number; y: number; z: number }, r: number, camera: THREE.Camera): number; gust(pos: { x: number; y: number; z: number }, r: number): void
    pop(pos: { x: number; y: number; z: number }, color: number): void; smoulder(x: number, y: number, z: number, flame: boolean): void }
  /** height of the sea as it stands now */
  sea(): number
  /** `yaw` is the side the picture is seen from once the camera has come to rest */
  rig: { addShake(amount: number): void; punch(amount: number): void; frame(dist: number, pitch: number): void; target(x: number, y: number, z: number): void; readonly yaw: number }
  /** `landed` is the sound of the thing arriving, where the cue itself is it setting off; `hush` stops what a cut-short finisher still has sounding */
  audio: { cue(name: Cue, dist: number, landed?: boolean): void; hush(cut: boolean): void }
}

/** What a finisher is played on. */
export interface FinishAt {
  /** an upright phone, which needs its own framing */
  upright: boolean
  wreck: THREE.Object3D
  /** leaves the wreck squashed; called when the hand lands */
  flat(): void
  /** whether it is a wreck just now: the round's replay stands the tank up again for a while, and what lay on it must not show */
  down(): boolean
}

export interface Finishers {
  /** Start a finisher on a wreck. Returns the seconds it will run. */
  play(kind: FinisherId, at: FinishAt, o: { calm: boolean; low: boolean }): number
  update(dt: number): void
  /**
   * Roll a tumbleweed past a tank, across the picture from left to right, just beyond it: on the near side it would go by
   * behind the aiming and shell panels. Returns the seconds it will take.
   * It goes on by itself and nothing need wait for it.
   */
  tumble(past: { x: number; z: number }, low: boolean): number
  /** jump to the end state and remove everything */
  finish(): void
  /** remove everything, with no end state: the scene it was playing in is gone */
  clear(): void
}

/** how high above the wreck the hand starts, and how far it is lifted away again */
const SKY = 58
/** how far the shadow spreads, and how far the dust is thrown */
const SHADOW_R = 13, DUST_FROM = 6, DUST_TO = 13
/** the palm comes to rest this far above the ground: on what is left of the tank */
const REST = 0.5
const UP = new THREE.Vector3(0, 1, 0), FORE = new THREE.Vector3(1, 0, 0)
/** how high the plane flies above the wreck, and how far either side of it it comes and goes */
const FLY = 27, SPAN = 44
/** the bombs and the sink are on their way down for this long; the sink spends the rest of its beat on its one bounce */
const SINK_FALL = 0.35
/** the anvil and the piano start their fall this far up: from just out of the picture */
const DROP = 32
/** how tall the anvil stands: the piano lands on top of it */
const ANVIL_TOP = 2.95
/** what flies off the piano: white keys, black keys, and splinters of its case */
const BITS = [{ n: 26, size: [1.1, 0.16, 0.26] }, { n: 16, size: [0.75, 0.2, 0.17] }, { n: 16, size: [1.3, 0.1, 0.34] }] as const

/**
 * The hand: a huge gauntlet, palm down. Fingers point along +x, the knuckles run along z, and the underside of the
 * palm is at y = 0, so the group's own position is where it presses. About 9 across with the thumb.
 */
function buildHand(mats: Record<Mat, THREE.Material>): THREE.Group {
  const b = new Builder()
  // palm, in canvas, with a steel plate bolted to its back
  b.add(rbox(5.2, 1.5, 7.4, 0.45), 'canvas', -1, 0.75, 0)
  b.add(rbox(3.4, 0.24, 5.6, 0.1), 'steel', -1.1, 1.56, 0)
  for (const x of [-2.5, 0.3]) for (const z of [-2.4, 2.4]) b.add(rod(0.16, 0.16, 0.14, 'y', 8), 'bright', x, 1.72, z)
  // four fingers of three blocks each, a steel pin through every joint and a plate over every knuckle
  const reach = [3.5, 4.2, 3.9, 3.0]
  reach.forEach((len, i) => {
    const z = -2.85 + i * 1.9
    let x = 1.6
    for (const [k, share] of [0.4, 0.33, 0.27].entries()) {
      const l = len * share
      b.add(rod(0.5, 0.5, 1.72, 'z', 10), 'steel', x + 0.02, 0.66, z)
      b.add(rbox(l - 0.16, 1.3 - k * 0.1, 1.62 - k * 0.08, 0.3), 'canvas', x + l / 2 + 0.06, 0.65 - k * 0.03, z)
      if (k === 0) b.add(rbox(0.9, 0.22, 1.3, 0.08), 'steel', x + 0.55, 1.36, z)
      x += l
    }
  })
  // the thumb, off to one side and a little forward
  b.limb([-2.4, 0.7, -3.3], [-0.2, 0.7, -5.1], 1.4, 1.5, 'canvas')
  b.add(rod(0.52, 0.52, 1.6, 'y', 10), 'steel', -0.05, 0.7, -5.2)
  b.limb([0.15, 0.68, -5.3], [2.0, 0.68, -5.75], 1.25, 1.35, 'canvas')
  // a steel cuff at the wrist, riveted
  b.add(rbox(1.3, 2.1, 6.8, 0.3), 'steel', -4.2, 0.95, 0)
  for (const z of [-2.6, -0.87, 0.87, 2.6]) b.add(rod(0.17, 0.17, 0.14, 'y', 8), 'bright', -4.2, 2.03, z)
  // and the forearm it hangs from, a canvas sleeve with two steel bands, going up and back out of the picture
  const a = new THREE.Vector3(-4.7, 1.05, 0), d = new THREE.Vector3(-0.36, 0.93, 0).normalize(), LEN = 34
  const along = (s: number): [number, number, number] => [a.x + d.x * s, a.y + d.y * s, a.z]
  b.limb(along(0), along(LEN), 3.7, 5.2, 'canvas')
  for (const s of [6, 15]) b.limb(along(s - 0.45), along(s + 0.45), 4.05, 5.55, 'steel')
  const g = b.build(mats)
  // far bigger than anything else that moves, and its far end is a long way from its middle
  g.traverse(o => { o.frustumCulled = false })
  return g
}

/** A slow old propeller plane, nose along +x, about 9 long and 13 across. The propeller turns on its own. */
function buildPlane(mats: Record<Mat, THREE.Material>): { plane: THREE.Group; prop: THREE.Object3D } {
  const b = new Builder()
  b.add(rod(0.72, 0.98, 1.5, 'x', 18), 'steel', 3.3, 0, 0)
  b.add(rod(0.98, 0.95, 3.4, 'x', 18), 'paint', 0.9, 0, 0)
  b.add(rod(0.95, 0.28, 4.4, 'x', 18), 'paint', -3, 0.08, 0)
  b.add(rbox(1.9, 0.8, 1.05, 0.3), 'glass', 0.2, 0.95, 0)
  // the wing, straight across the back of the cabin, with bright tips and struts down to the body
  b.add(rbox(2.1, 0.24, 11, 0.11), 'paint', 1, 1.45, 0)
  for (const z of [-5.9, 5.9]) b.add(rbox(2.1, 0.24, 1.2, 0.11), 'red', 1, 1.45, z)
  for (const z of [-1, 1]) for (const x of [0.3, 1.7]) b.limb([x, 0.1, z * 0.85], [x, 1.4, z * 3.3], 0.13, 0.13, 'steel', false)
  b.add(rbox(1.2, 0.14, 4.6, 0.07), 'paint', -4.6, 0.3, 0)
  b.add(slab([[-5.4, 0.2], [-3.9, 0.2], [-4.6, 1.9], [-5.4, 1.9]], 0.16), 'red')
  // fixed wheels
  for (const z of [-1.15, 1.15]) {
    b.limb([1.7, -0.7, z * 0.6], [1.9, -1.55, z], 0.16, 0.16, 'steel', false)
    b.add(rod(0.48, 0.48, 0.3, 'z', 16), 'rubber', 1.9, -1.6, z)
  }
  for (const z of [-0.95, 0.95]) for (let i = 0; i < 3; i++) b.add(rod(0.09, 0.09, 0.5, 'x', 8), 'rubber', 2.9 - i * 0.35, -0.35, z)
  const plane = b.build(mats)
  const p = new Builder()
  p.add(rod(0.05, 0.36, 0.6, 'x', 14), 'bright', 0.3, 0, 0)
  p.add(box(0.1, 4, 0.3), 'rubber')
  const prop = p.build(mats)
  // too fast to see: a faint disc, with the blades flickering in it
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2, 28).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xcfd3d6, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }))
  prop.add(disc)
  prop.position.set(4.1, 0, 0)
  plane.add(prop)
  return { plane, prop }
}

/** A small fat bomb, nose along +x. */
function buildBomb(mats: Record<Mat, THREE.Material>): THREE.Group {
  const b = new Builder()
  b.add(new THREE.SphereGeometry(0.52, 14, 10), 'red', 0.55, 0, 0)
  b.add(rod(0.52, 0.52, 1.1, 'x', 14), 'paint', 0.02, 0, 0)
  b.add(rod(0.52, 0.12, 0.9, 'x', 14), 'paint', -0.97, 0, 0)
  b.add(box(0.6, 1.1, 0.07), 'steel', -1.25, 0, 0)
  b.add(box(0.6, 0.07, 1.1), 'steel', -1.25, 0, 0)
  return b.build(mats)
}

/** The kitchen sink: a white basin with its tap still on and its waste pipe hanging below. It stands on the pipe at y = 0; the tap is at the back, at -x. */
function buildSink(mats: Record<Mat, THREE.Material>): THREE.Group {
  const b = new Builder(), y = 0.45
  b.add(rbox(2.5, 0.2, 3.8, 0.08), 'paint', 0, y + 0.1, 0)
  for (const x of [-1.2, 1.2]) b.add(rbox(0.22, 1.2, 3.8, 0.09), 'paint', x, y + 0.65, 0)
  for (const z of [-1.8, 1.8]) b.add(rbox(2.5, 1.2, 0.22, 0.09), 'paint', 0, y + 0.65, z)
  // the rim, wider at the back where the tap stands
  b.add(rbox(0.9, 0.2, 4.3, 0.09), 'paint', -1.45, y + 1.25, 0)
  b.add(rbox(0.45, 0.2, 4.3, 0.09), 'paint', 1.25, y + 1.25, 0)
  for (const z of [-1.95, 1.95]) b.add(rbox(3, 0.2, 0.45, 0.09), 'paint', -0.1, y + 1.25, z)
  b.add(rod(0.26, 0.26, 0.05, 'y', 16), 'bright', 0, y + 0.22, 0)
  // a tall swan-neck tap and its two handles
  b.add(rod(0.15, 0.2, 1.5, 'y', 12), 'bright', -1.5, y + 2, 0)
  b.add(torus(0.55, 0.14, 'z', Math.PI), 'bright', -0.95, y + 2.72, 0)
  b.add(rod(0.14, 0.17, 0.45, 'y', 12), 'bright', -0.4, y + 2.52, 0)
  for (const z of [-0.85, 0.85]) {
    b.add(rod(0.1, 0.13, 0.35, 'y', 10), 'bright', -1.5, y + 1.5, z)
    b.add(rod(0.1, 0.1, 0.75, 'x', 8), 'bright', -1.5, y + 1.7, z)
    b.add(rod(0.1, 0.1, 0.75, 'z', 8), 'bright', -1.5, y + 1.7, z)
  }
  b.add(rod(0.2, 0.2, 0.5, 'y', 12), 'bright', 0, 0.25, 0)
  b.add(torus(0.32, 0.15, 'z'), 'bright', 0.32, 0.2, 0)
  return b.build(mats)
}

/** The anvil, standing at y = 0 with its horn along +x. */
function buildAnvil(mats: Record<Mat, THREE.Material>): THREE.Group {
  const b = new Builder()
  b.add(slab([[-1.7, 0], [1.7, 0], [1.7, 0.5], [0.9, 0.9], [0.8, 1.55], [1.75, 2.05], [1.75, 2.85], [-1.95, 2.85], [-1.95, 2.2], [-0.8, 1.55], [-0.9, 0.9], [-1.7, 0.5]], 1.7, 0.09), 'steel')
  b.add(rod(0.08, 0.62, 2, 'x', 18), 'steel', 2.7, 2.3, 0)
  // the working face, worn bright
  b.add(rbox(3.6, 0.1, 1.55, 0.04), 'bright', -0.1, ANVIL_TOP - 0.05, 0)
  return b.build(mats)
}

/**
 * Half of an upright piano: `side` is which way its outer end lies along z. The keyboard faces +x, the foot is at y = 0
 * and the middle of the half at z = 0; the broken face shows the gilded frame and the strings.
 */
function buildPiano(mats: Record<Mat, THREE.Material>, side: number): THREE.Group {
  const b = new Builder(), W = 2.75
  b.add(rbox(1.4, 4.7, W, 0.08), 'paint', -0.45, 2.35, 0)
  b.add(rbox(1.75, 0.2, W + 0.06, 0.06), 'paint', -0.38, 4.78, 0)
  // panels, a shade proud of the case
  b.add(rbox(0.12, 1.5, W * 0.78, 0.05), 'canvas', 0.27, 3.65, 0)
  b.add(rbox(0.12, 1.15, W * 0.78, 0.05), 'canvas', 0.27, 0.95, 0)
  // the keyboard on its shelf
  b.add(rbox(1.35, 0.32, W, 0.06), 'paint', 0.9, 1.85, 0)
  const n = 9, step = (W - 0.2) / n
  for (let i = 0; i < n; i++) {
    const z = -(W - 0.2) / 2 + (i + 0.5) * step
    b.add(box(1, 0.16, step * 0.88), 'glass', 0.93, 2.07, z)
    if (i < n - 1 && i % 7 !== 2 && i % 7 !== 6) b.add(box(0.6, 0.16, step * 0.5), 'rubber', 0.72, 2.2, z + step / 2)
  }
  b.add(rbox(1.35, 0.6, 0.2, 0.06), 'paint', 0.9, 2.1, side * (W / 2 - 0.06))
  b.add(rod(0.16, 0.11, 1.7, 'y', 12), 'paint', 1.35, 0.86, side * (W / 2 - 0.25))
  b.add(rbox(0.5, 0.08, 0.2, 0.03), 'bright', 0.45, 0.2, -side * (W / 2 - 0.35))
  // where it broke in two
  const inner = -side * (W / 2 + 0.02)
  b.add(box(1.15, 4.3, 0.05), 'bright', -0.45, 2.35, inner)
  for (let i = 0; i < 6; i++) b.add(rod(0.03, 0.03, 4, 'y', 5), 'steel', -0.9 + i * 0.18, 2.35, inner - side * 0.05)
  return b.build(mats)
}

/** how big the tumbleweed is, how long it takes, how far it rolls and how far behind the tank it passes */
const WEED_R = 2.2, WEED_SECS = 2.2, WEED_PATH = 34, WEED_BEHIND = 5.5

/** The tumbleweed: a loose ball of dry wire-thin stalks, with nothing in the middle. */
function buildWeed(mat: THREE.Material, low: boolean): THREE.Group {
  const b = new Builder(), n = low ? 24 : 40
  // the same ball every time
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < n; i++) {
    // bowed stalks of every size, none quite round the middle
    const r = WEED_R * (0.5 + 0.5 * rnd()), off = WEED_R - r
    b.add(torus(r, 0.055 + rnd() * 0.045, 'y', Math.PI * (0.9 + rnd() * 1.1)).applyMatrix4(new THREE.Matrix4().makeScale(1, 1, 0.8 + rnd() * 0.2)), 'canvas',
      (rnd() - 0.5) * off, (rnd() - 0.5) * off, (rnd() - 0.5) * off, rnd() * 6.283, rnd() * 6.283, rnd() * 6.283)
  }
  // broken ends sticking out all round, so that it is no neat ball
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, a = rnd() * 6.283, s = Math.sqrt(1 - u * u), d = new THREE.Vector3(s * Math.cos(a), u, s * Math.sin(a))
    const from = d.clone().multiplyScalar(WEED_R * 0.75), to = d.multiplyScalar(WEED_R * (1 + rnd() * 0.22)).add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.9))
    b.limb([from.x, from.y, from.z], [to.x, to.y, to.z], 0.14, 0.07, 'canvas', false)
  }
  const g = b.build({ canvas: mat } as Record<Mat, THREE.Material>)
  // stalks this thin shade one another into nothing
  g.traverse(o => { o.receiveShadow = false })
  return g
}

let dustTex: THREE.Texture | null = null
/** a soft round puff */
function dustTexture(): THREE.Texture {
  if (dustTex) return dustTex
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!, grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.5, 'rgba(255,255,255,.55)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  dustTex = new THREE.CanvasTexture(c)
  return dustTex
}

interface Run {
  steps: FinisherStep[]
  idx: number
  time: number
  end: number
  at: FinishAt
  kind: FinisherId
  low: boolean
  /** where the wreck is */
  pos: THREE.Vector3
  /** the lie of the ground there */
  tilt: THREE.Quaternion
  /** how the hand lies on it: the tilt, turned to suit the camera */
  lie: THREE.Quaternion
  /** how far above the wreck's own spot the palm comes to rest */
  rest: number
  shadow?: { at: number; secs: number }
  fall?: { at: number; secs: number }
  slam?: number
  /** when the dust now in the air was thrown up, and from how far out to how far */
  dusty: { at: number; from: number; to: number }
  lift?: { at: number; secs: number }
  dust: { sprite: THREE.Sprite; ax: number; az: number; size: number; up: number }[]
  /** the side it is all seen from: things face this way, and the plane crosses it */
  face: THREE.Quaternion
  /** the top of the wreck in the middle */
  top: THREE.Vector3
  flight?: { at: number; secs: number; y: number }
  /** things on their way down, and what each does when it gets there */
  falls: Fall[]
  sink?: { at: number; secs: number; obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; rest: THREE.Quaternion; hit: boolean }
  anvil?: { at: number; obj: THREE.Object3D; rest: THREE.Quaternion }
  piano?: { at: number; secs: number; hit?: number; ends: number[] }
  bits: Bit[]
}

interface Fall { obj: THREE.Object3D; at: number; secs: number; from: THREE.Vector3; to: THREE.Vector3; land(): void }
interface Bit { kind: number; idx: number; pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; lain: boolean }
/** something a finisher left lying on a wreck */
interface Left { obj: THREE.Object3D; at: FinishAt }

export function createFinishers(deps: FinisherDeps): Finishers {
  const { scene, camera, ground } = deps
  // made the first time they are wanted and kept: the same hand comes down every time
  let mats: Record<Mat, THREE.Material> | null = null
  let hand: THREE.Group | null = null
  let shadow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null
  let dustMat: THREE.SpriteMaterial | null = null
  let craft: { plane: THREE.Group; prop: THREE.Object3D } | null = null
  let bomb: THREE.Group | null = null, sink: THREE.Group | null = null, anvil: THREE.Group | null = null
  let piano: { whole: THREE.Group; halves: THREE.Group[]; bits: THREE.InstancedMesh[]; mats: THREE.MeshStandardMaterial[] } | null = null
  let run: Run | null = null
  let weed: { obj: THREE.Group; mat: THREE.MeshStandardMaterial } | null = null
  /** the tumbleweed on its way: where it set off, which way it goes, how high it is and how fast it rises */
  let roll: { time: number; from: THREE.Vector3; dir: THREE.Vector3; y: number; vy: number; turn: number } | null = null
  const lefts: Left[] = []
  const v3 = new THREE.Vector3(), q = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1)
  const ray = new THREE.Raycaster()

  function materials(): Record<Mat, THREE.Material> {
    if (mats) return mats
    const canvas = new THREE.MeshStandardMaterial({ color: 0x8b7d5c, roughness: 0.96, metalness: 0 })
    const steel = new THREE.MeshStandardMaterial({ color: 0x4b4f54, roughness: 0.55, metalness: 0.8 })
    const bright = new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.25, metalness: 1 })
    // only these three are used; the rest of the list is there for the builder's sake
    mats = { canvas, steel, bright, paint: canvas, rubber: steel, glass: steel, lamp: bright, beacon: bright, red: canvas, green: canvas, duct: steel }
    return mats
  }

  const matt = (color: number, roughness: number, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
  /** the same materials with some of them in other colours */
  const dressed = (over: Partial<Record<Mat, THREE.Material>>): Record<Mat, THREE.Material> => ({ ...materials(), ...over })

  function planeModel() {
    if (craft) return craft
    const over = dressed({ paint: matt(0x6f7a4c, 0.7), red: matt(0xb8452c, 0.65), rubber: matt(0x17181a, 0.85), glass: matt(0x24343c, 0.15, 0.4) })
    bomb = buildBomb(over)
    return (craft = buildPlane(over))
  }
  const sinkModel = () => (sink ??= buildSink(dressed({ paint: matt(0xeeeeea, 0.22) }))).clone()
  const anvilModel = () => (anvil ??= buildAnvil(dressed({ steel: matt(0x5a5f66, 0.48, 0.7) }))).clone()
  function pianoModel() {
    if (piano) return piano
    const wood = matt(0x5b2a17, 0.3), panel = matt(0x7a3d22, 0.35), ivory = matt(0xf2ead6, 0.4), ebony = matt(0x121212, 0.3), gilt = matt(0xc99a3f, 0.35, 0.85), wire = matt(0xb9bcc0, 0.3, 0.9)
    const mats = [wood, panel, ivory, ebony, gilt, wire]
    // it fades away at the end, all of it together
    for (const m of mats) m.transparent = true
    const over = dressed({ paint: wood, canvas: panel, glass: ivory, rubber: ebony, bright: gilt, steel: wire })
    const halves = [buildPiano(over, -1), buildPiano(over, 1)], whole = new THREE.Group()
    whole.add(...halves)
    const bits = BITS.map((b, i) => {
      const m = new THREE.InstancedMesh(box(b.size[0], b.size[1], b.size[2]), [ivory, ebony, panel][i], b.n)
      m.frustumCulled = false
      m.castShadow = true
      return m
    })
    return (piano = { whole, halves, bits, mats })
  }

  /** Where something dropped on the middle of a wreck comes to rest: on whatever of it is highest there. */
  function topOf(wreck: THREE.Object3D): THREE.Vector3 {
    const at = wreck.getWorldPosition(new THREE.Vector3())
    wreck.updateWorldMatrix(true, true)
    ray.set(v3.set(at.x, at.y + 20, at.z), new THREE.Vector3(0, -1, 0))
    let y = at.y + 0.8
    const look = (o: THREE.Object3D): void => {
      // what another finisher left there does not count
      if (!o.visible || lefts.some(l => l.obj === o)) return
      const m = o as THREE.Mesh
      if (m.isMesh && !(m.material as THREE.Material).transparent) { const hit = ray.intersectObject(m, false)[0]; if (hit) y = Math.max(y, hit.point.y) }
      for (const c of o.children) look(c)
    }
    look(wreck)
    return at.setY(Math.min(y, at.y + 6))
  }
  /** Leaves a thing lying where it is, on the wreck: it goes wherever the wreck does, until the ground is new. */
  function leave(r: Run, obj: THREE.Object3D): void {
    if (lefts.some(l => l.obj === obj)) return
    r.at.wreck.attach(obj)
    lefts.push({ obj, at: r.at })
  }

  /** a dark disc that lies on the ground whatever its shape, soft at the rim */
  function shadowMesh(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    if (shadow) return shadow
    const RINGS = 6, SEG = 28, n = 1 + RINGS * SEG
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), idx: number[] = []
    col[3] = 1
    for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SEG; s++) {
      const i = 1 + (r - 1) * SEG + s, k = r / RINGS
      // dark to three quarters of the way out, then gone by the rim
      col[i * 4 + 3] = 1 - THREE.MathUtils.smoothstep(k, 0.6, 1)
      const j = 1 + (r - 1) * SEG + ((s + 1) % SEG)
      if (r === 1) idx.push(0, j, i)
      else { const pi = i - SEG, pj = j - SEG; idx.push(pi, pj, i, pj, j, i) }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 4))
    g.setIndex(idx)
    g.userData = { RINGS, SEG }
    shadow = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, depthTest: false }))
    // it darkens whatever is there, grass and wreck alike, so it is drawn over them
    shadow.frustumCulled = false
    shadow.renderOrder = 2
    return shadow
  }
  /** lays the disc on the ground round a point, `r` across */
  function layShadow(c: THREE.Vector3, r: number): void {
    const m = shadowMesh(), at = m.geometry.attributes.position, { RINGS, SEG } = m.geometry.userData as { RINGS: number; SEG: number }
    at.setXYZ(0, c.x, ground(c.x, c.z) + 0.22, c.z)
    for (let k = 1; k <= RINGS; k++) for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2, x = c.x + Math.cos(a) * r * (k / RINGS), z = c.z + Math.sin(a) * r * (k / RINGS)
      at.setXYZ(1 + (k - 1) * SEG + s, x, ground(x, z) + 0.22, z)
    }
    at.needsUpdate = true
  }

  /** The tumbleweed bowls along whatever ground it meets, hopping as it goes, and fades in and out at the ends of its path. */
  function rollOn(dt: number): void {
    if (!roll || !weed) return
    const w = roll
    w.time += dt
    if (w.time >= WEED_SECS) return stopRoll()
    const k = w.time / WEED_SECS, { obj, mat } = weed
    const x = w.from.x + w.dir.x * WEED_PATH * k, z = w.from.z + w.dir.z * WEED_PATH * k
    const floor = Math.max(ground(x, z), deps.sea()) + WEED_R * 0.9
    w.vy -= 24 * dt
    w.y += w.vy * dt
    // no two hops quite alike
    if (w.y <= floor) { w.y = floor; w.vy = 5 + 2.5 * Math.sin(w.time * 9) }
    w.turn += (WEED_PATH / WEED_SECS / WEED_R) * dt
    obj.position.set(x, w.y, z)
    obj.quaternion.setFromAxisAngle(v3.set(w.dir.z, 0, -w.dir.x), w.turn)
    mat.opacity = Math.min(1, w.time / 0.2, (WEED_SECS - w.time) / 0.35)
  }
  function stopRoll(): void {
    if (weed) scene.remove(weed.obj)
    roll = null
  }

  function removeAll(): void {
    if (hand) scene.remove(hand)
    if (shadow) scene.remove(shadow)
    if (craft) scene.remove(craft.plane)
    if (piano) { scene.remove(piano.whole); for (const b of piano.bits) scene.remove(b) }
    const r = run
    if (!r) return
    for (const d of r.dust) scene.remove(d.sprite)
    for (const f of r.falls) scene.remove(f.obj)
    for (const o of [r.sink?.obj, r.anvil?.obj]) if (o && o.parent === scene) scene.remove(o)
    r.dust = []
    r.falls = []
  }

  /** What a finisher that was shown leaves on the wreck, put where it ends up whether or not it had got there. */
  function settleAll(r: Run): void {
    if (r.kind === 'strike') {
      const s = r.sink ?? (r.sink = makeSink(r, 0, 0))
      if (s.obj.parent !== scene) return
      s.obj.position.copy(s.to)
      s.obj.quaternion.copy(s.rest)
      leave(r, s.obj)
    } else if (r.kind === 'piano') {
      const a = r.anvil ?? (r.anvil = makeAnvil(r, 0))
      // it has been lying there since it landed
      if (a.obj.parent !== scene) return
      a.obj.position.copy(r.top)
      a.obj.quaternion.copy(a.rest)
      leave(r, a.obj)
    }
  }
  function makeSink(r: Run, at: number, secs: number): NonNullable<Run['sink']> {
    const obj = sinkModel()
    // it comes to rest crooked, open side to whoever is watching
    const rest = r.face.clone().multiply(q.setFromAxisAngle(UP, 0.45)).multiply(q.setFromEuler(new THREE.Euler(0.13, 0, -0.24)))
    scene.add(obj)
    return { at, secs, obj, from: r.top.clone().setY(r.top.y + FLY), to: r.top.clone().setY(r.top.y - 0.15), rest, hit: false }
  }
  function makeAnvil(r: Run, at: number): NonNullable<Run['anvil']> {
    const obj = anvilModel()
    // horn across the picture, leaning a little with the ground
    const rest = new THREE.Quaternion().slerp(r.tilt, 0.5).multiply(r.face).multiply(q.setFromAxisAngle(UP, 1.2)).multiply(q.setFromEuler(new THREE.Euler(0.03, 0, -0.05)))
    scene.add(obj)
    return { at, obj, rest }
  }

  /** where along its path the plane is, 0 to 1 from the start of the beat: it dawdles over the wreck */
  function along(r: Run, k: number, out: THREE.Vector3): THREE.Vector3 {
    const u = Math.min(1, Math.max(0, k)) * 2 - 1
    return out.set(0, 0, SPAN * (u * 0.6 + u ** 3 * 0.4) - 5).applyQuaternion(r.face).add(r.pos).setY(r.flight!.y + Math.sin(k * 9) * 0.5)
  }

  /** a ring of dust thrown outward along the ground, and the picture jolted */
  function thump(r: Run, at: number, size: number, from: number, to: number, punch: number): void {
    const k = deps.fx.shakeFrom(r.pos, size, camera)
    if (k > 0) { deps.rig.addShake(Math.max(size / 12.5, k)); deps.rig.punch(punch) }
    for (const d of r.dust) scene.remove(d.sprite)
    r.dust = []
    r.dusty = { at, from, to }
    dustMat ??= new THREE.SpriteMaterial({ map: dustTexture(), color: 0x8d8170, transparent: true, opacity: 0, depthWrite: false })
    const n = r.low ? 9 : 18
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.25, sprite = new THREE.Sprite(dustMat)
      sprite.renderOrder = 4
      scene.add(sprite)
      r.dust.push({ sprite, ax: Math.cos(a), az: Math.sin(a), size: 1.9 + Math.random() * 1.4, up: 0.4 + Math.random() * 1.2 })
    }
  }

  /**
   * How high the palm stops. A hand this wide does not fit down a crater: it comes to rest on the ground round the
   * wreck, like a lid, or on the wreck itself where the ground is open.
   */
  function restOn(r: Run): number {
    const up = v3.set(0, 1, 0).applyQuaternion(r.tilt).clone(), at = new THREE.Vector3()
    const over: number[] = []
    for (let x = -3; x <= 5; x += 2) for (let z = -4.2; z <= 3.4; z += 1.9) {
      at.set(x, 0, z).applyQuaternion(r.lie).add(r.pos)
      // how far the ground there stands above the hand's own plane through the wreck
      over.push((ground(at.x, at.z) - at.y) * up.y + 0.2)
    }
    // one rock or one lip of earth does not hold it up: it settles until it bears on a few places
    return Math.max(REST, over.sort((a, b) => b - a)[2])
  }

  const heard = (p: THREE.Vector3) => camera.position.distanceTo(p)

  function cue(r: Run, s: FinisherStep): void {
    switch (s.cue) {
      case 'shadow':
        r.shadow = { at: s.at, secs: s.secs ?? 0.7 }
        layShadow(r.pos, SHADOW_R * 0.3)
        scene.add(shadowMesh())
        break
      case 'hand': {
        r.fall = { at: s.at, secs: s.secs ?? 0.35 }
        hand ??= buildHand(materials())
        // the fingers point across the picture and a little toward whoever is watching, and the arm goes up behind them:
        // seen from above, as the camera is for this, nothing of the hand is hidden. The side is the one the camera is
        // coming round to, not where it happens to be looking on its way there
        r.lie.copy(r.tilt).multiply(q.setFromAxisAngle(UP, 0.95 - deps.rig.yaw))
        r.rest = restOn(r)
        hand.quaternion.copy(r.lie)
        hand.position.copy(r.pos).setY(r.pos.y + SKY)
        scene.add(hand)
        break
      }
      case 'slam': {
        r.slam = s.at
        thump(r, s.at, 15, DUST_FROM, DUST_TO, 0.55)
        // the air under it has to go somewhere: the smoke the wreck stood in is blown out from under the hand
        deps.fx.gust(r.pos, 12)
        break
      }
      case 'flat':
        r.at.flat()
        break
      case 'lift':
        r.lift = { at: s.at, secs: s.secs ?? 0.8 }
        break
      case 'plane': {
        const { plane } = planeModel()
        // clear of the hills on its way
        let y = r.pos.y + FLY
        for (let k = -1; k <= 1; k += 0.1) { v3.set(0, 0, SPAN * k - 5).applyQuaternion(r.face).add(r.pos); y = Math.max(y, Math.min(r.pos.y + FLY + 9, ground(v3.x, v3.z) + 8)) }
        r.flight = { at: s.at, secs: s.secs ?? 2.6, y }
        plane.quaternion.copy(r.face).multiply(q.setFromAxisAngle(UP, -Math.PI / 2))
        scene.add(plane)
        break
      }
      case 'bomb': {
        planeModel()
        const obj = bomb!.clone(), a = Math.random() * 6.283, d = Math.random() * 1.1
        const to = r.top.clone().add(v3.set(Math.cos(a) * d, 0, Math.sin(a) * d))
        // where the wreck lies under water it goes off at the surface
        to.y = Math.max(to.y, deps.sea() + 0.3)
        const from = r.flight ? along(r, (s.at - r.flight.at) / r.flight.secs, new THREE.Vector3()).setY(r.flight.y - 1.4) : to.clone().setY(to.y + FLY)
        scene.add(obj)
        r.falls.push({
          obj, at: s.at, secs: s.secs ?? 0.4, from, to,
          land: () => {
            deps.fx.pop(to, 0xffa850)
            for (let i = 0; i < (r.low ? 2 : 4); i++) deps.fx.smoulder(to.x + Math.random() * 2 - 1, to.y - 0.5, to.z + Math.random() * 2 - 1, i % 2 === 0)
            deps.rig.addShake(deps.fx.shakeFrom(to, 4, camera))
            deps.audio.cue('bomb', heard(to), true)
          },
        })
        break
      }
      case 'sink': {
        r.sink = makeSink(r, s.at, s.secs ?? 0.6)
        if (r.flight) r.sink.from.copy(along(r, (s.at - r.flight.at) / r.flight.secs, v3)).setY(r.flight.y - 1.4)
        // the picture goes in after it
        const [up, far, pitch] = finisherView('sink', r.at.upright)
        deps.rig.target(r.top.x, r.top.y + up, r.top.z)
        deps.rig.frame(far, pitch)
        break
      }
      case 'anvil': {
        const a = r.anvil = makeAnvil(r, s.at)
        a.obj.quaternion.copy(a.rest)
        r.falls.push({
          obj: a.obj, at: s.at, secs: s.secs ?? 0.35, from: r.top.clone().setY(r.top.y + DROP), to: r.top.clone(),
          land: () => {
            leave(r, a.obj)
            thump(r, s.at + (s.secs ?? 0.35), 8, 3, 7, 0.3)
            deps.fx.gust(r.pos, 7)
            deps.audio.cue('anvil', heard(r.top), true)
          },
        })
        break
      }
      case 'piano': {
        const p = pianoModel()
        r.piano = { at: s.at, secs: s.secs ?? 0.4, ends: [] }
        for (const m of p.mats) m.opacity = 1
        p.whole.quaternion.copy(r.face)
        scene.add(p.whole)
        break
      }
      case 'keys':
        smash(r, s.at)
        break
    }
    deps.audio.cue(s.cue, heard(r.pos))
  }

  /** the piano has met the anvil: it breaks in two, and its keys go everywhere */
  function smash(r: Run, at: number): void {
    const p = pianoModel(), pi = r.piano ?? (r.piano = { at, secs: 0, ends: [] })
    pi.hit = at
    // each half comes down on its own side, on the ground there or on the wreck
    pi.ends = [-1, 1].map(side => {
      v3.set(0.3, 0, side * 3.6).applyQuaternion(r.face).add(r.pos)
      return Math.min(r.top.y + 0.6, Math.max(ground(v3.x, v3.z), r.top.y - 2.2)) - r.top.y - ANVIL_TOP
    })
    r.bits = []
    BITS.forEach((b, kind) => {
      scene.add(p.bits[kind])
      for (let idx = 0; idx < b.n; idx++) {
        const z = ((idx + 0.5) / b.n - 0.5) * 5.4
        const pos = new THREE.Vector3(0.9, 2.1 + (kind === 2 ? Math.random() * 2 : 0), z).applyQuaternion(r.face).add(r.top)
        pos.y += ANVIL_TOP
        // toward whoever is watching more than away, and up
        const vel = new THREE.Vector3(2 + Math.random() * 8 - (idx % 3 === 0 ? 9 : 0), 7 + Math.random() * 10, z * 1.6 + (Math.random() - 0.5) * 7).applyQuaternion(r.face)
        r.bits.push({ kind, idx, pos, vel, rot: new THREE.Euler(0, -deps.rig.yaw, 0), spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(24), lain: false })
      }
    })
    thump(r, at, 14, 4, 11, 0.5)
    deps.fx.gust(r.pos, 9)
  }

  /** the scattered keys and splinters fly, fall, hop once or twice and lie still */
  function fly(r: Run, dt: number): void {
    if (!piano || !r.bits.length) return
    for (const b of r.bits) {
      if (!b.lain) {
        b.vel.y -= 32 * dt
        b.pos.addScaledVector(b.vel, dt)
        b.rot.x += b.spin.x * dt; b.rot.y += b.spin.y * dt; b.rot.z += b.spin.z * dt
        const floor = Math.max(ground(b.pos.x, b.pos.z), deps.sea()) + 0.12
        if (b.pos.y < floor) {
          b.pos.y = floor
          if (b.vel.y > -6) { b.lain = true; b.rot.set(0, b.rot.y, 0) }
          b.vel.set(b.vel.x * 0.45, -b.vel.y * 0.32, b.vel.z * 0.45)
          b.spin.multiplyScalar(0.5)
        }
      }
      piano.bits[b.kind].setMatrixAt(b.idx, m4.compose(b.pos, q.setFromEuler(b.rot), one))
    }
    for (const m of piano.bits) m.instanceMatrix.needsUpdate = true
  }

  /** puts everything where it is at this moment of the finisher */
  function pose(r: Run): void {
    const t = r.time
    if (r.flight && craft) {
      const k = (t - r.flight.at) / r.flight.secs
      if (k >= 1) scene.remove(craft.plane)
      along(r, k, craft.plane.position)
      craft.plane.quaternion.copy(r.face).multiply(q.setFromAxisAngle(UP, -Math.PI / 2)).multiply(q.setFromAxisAngle(FORE, Math.sin(t * 3.1) * 0.07))
      craft.prop.rotation.x = t * 41
    }
    for (const f of [...r.falls]) {
      const k = Math.min(1, (t - f.at) / f.secs)
      f.obj.position.lerpVectors(f.from, f.to, k).setY(f.from.y + (f.to.y - f.from.y) * k * k)
      if (r.kind === 'strike') f.obj.quaternion.setFromUnitVectors(FORE, v3.subVectors(f.to, f.from).setY((f.to.y - f.from.y) * Math.max(0.15, 2 * k)).normalize())
      if (k < 1) continue
      r.falls.splice(r.falls.indexOf(f), 1)
      if (r.kind === 'strike') scene.remove(f.obj)
      f.land()
    }
    if (r.sink) {
      const s = r.sink, since = t - s.at, k = Math.min(1, since / SINK_FALL)
      s.obj.position.lerpVectors(s.from, s.to, k).setY(s.from.y + (s.to.y - s.from.y) * k * k)
      if (k < 1) s.obj.quaternion.copy(s.rest).multiply(q.setFromEuler(new THREE.Euler(2.6 * (1 - k), 0, -3.4 * (1 - k))))
      else {
        if (!s.hit) {
          s.hit = true
          deps.rig.addShake(deps.fx.shakeFrom(s.to, 4, camera))
          deps.audio.cue('sink', heard(s.to), true)
        }
        // one hop, and it is home
        const hop = Math.min(1, (since - SINK_FALL) / Math.max(0.01, s.secs - SINK_FALL))
        s.obj.position.y += 2.1 * 4 * hop * (1 - hop)
        s.obj.quaternion.copy(s.rest).multiply(q.setFromAxisAngle(FORE, Math.sin(hop * Math.PI) * 0.45))
      }
    }
    if (r.piano && piano) {
      const p = r.piano, { whole, halves, mats } = piano
      const k = Math.min(1, (t - p.at) / Math.max(0.01, p.secs)), since = p.hit === undefined ? 0 : t - p.hit
      whole.position.copy(r.top)
      whole.position.y += ANVIL_TOP + (p.hit === undefined ? DROP * (1 - k * k) : 0)
      // it comes down a little crooked; then the halves topple away from each other and slide off the anvil
      whole.quaternion.copy(r.face).multiply(q.setFromAxisAngle(FORE, p.hit === undefined ? 0.13 : 0.13 * Math.max(0, 1 - since * 8)))
      const fall = Math.min(1, since / 0.42), rock = since > 0.42 ? 0.09 * Math.sin((since - 0.42) * 17) * Math.exp(-(since - 0.42) * 7) : 0
      halves.forEach((h, i) => {
        const side = i ? 1 : -1, e = fall * fall
        h.position.set(0.3 * e, (p.ends[i] ?? 0) * e, side * (1.38 + 1.9 * fall))
        h.rotation.set(side * (1.08 * e - Math.abs(rock)), side * 0.25 * e, 0)
      })
      // the last third of a second: it is gone before the next player's turn
      const gone = Math.min(1, Math.max(0, (t - (r.end - 0.32)) / 0.3))
      for (const m of mats) m.opacity = 1 - gone
    }
    if (r.shadow && shadow) {
      const grow = Math.min(1, (t - r.shadow.at) / r.shadow.secs), gone = r.lift ? Math.min(1, (t - r.lift.at) / 0.45) : 0
      // spreads and darkens as the hand comes nearer; with the hand down it is the hand's own shadow that shows
      if (r.slam === undefined) layShadow(r.pos, SHADOW_R * (0.3 + 0.7 * grow * grow))
      shadow.material.opacity = 0.7 * Math.sqrt(grow) * (1 - gone)
    }
    if (r.fall && hand) {
      const k = Math.min(1, (t - r.fall.at) / r.fall.secs)
      // falling ever faster, then lying on the wreck, then away again slowly at first
      let h = SKY * (1 - k * k), turn = 0
      if (r.slam !== undefined) {
        const since = t - r.slam
        // it grinds a little, to make sure
        turn = 0.075 * Math.sin(since * 13) * Math.exp(-since * 3.2)
        h = 0
      }
      if (r.lift) { const up = Math.min(1, (t - r.lift.at) / r.lift.secs); h = SKY * up * up; turn = 0 }
      hand.position.copy(r.pos).addScaledVector(v3.set(0, 1, 0).applyQuaternion(r.tilt), r.rest)
      hand.position.y += h
      hand.quaternion.copy(r.lie).multiply(q.setFromAxisAngle(UP, turn))
    }
    if (r.dust.length && dustMat) {
      const { at, from, to } = r.dusty, k = Math.min(1, Math.max(0, (t - at) / 0.95)), out = 1 - (1 - k) ** 2.4
      dustMat.opacity = 0.34 * (1 - k) ** 1.3
      for (const d of r.dust) {
        const far = from + (to - from) * out * (0.75 + d.size * 0.06)
        const x = r.pos.x + d.ax * far, z = r.pos.z + d.az * far
        d.sprite.position.set(x, ground(x, z) + 0.6 + d.up * out, z)
        d.sprite.scale.setScalar(d.size * (0.7 + 1.5 * out))
      }
      if (k >= 1) { for (const d of r.dust) scene.remove(d.sprite); r.dust = [] }
    }
  }

  return {
    play(kind, at, o) {
      // one at a time: whatever was playing is taken to its end first
      this.finish()
      const steps = finisherPlan(kind, o), end = planEnd(steps)
      const pos = at.wreck.getWorldPosition(new THREE.Vector3())
      const e = 6, [nx, nz] = leanOf((ground(pos.x - e, pos.z) - ground(pos.x + e, pos.z)) / (e * 2), (ground(pos.x, pos.z - e) - ground(pos.x, pos.z + e)) / (e * 2)), n = new THREE.Vector3(nx, 1, nz).normalize()
      run = {
        steps, idx: 0, time: 0, end, at, kind, low: o.low, pos, falls: [], bits: [], dusty: { at: 0, from: 0, to: 0 },
        face: new THREE.Quaternion().setFromAxisAngle(UP, -deps.rig.yaw), top: kind === 'hand' || !steps.length ? pos.clone() : topOf(at.wreck),
        tilt: new THREE.Quaternion().setFromUnitVectors(UP, n), lie: new THREE.Quaternion(), rest: REST, dust: [],
      }
      this.update(0)
      return end
    },
    tumble(past, low) {
      if (!weed) { const mat = matt(0xc2a26a, 1); mat.transparent = true; mat.emissive.set(0x3d3018); weed = { mat, obj: buildWeed(mat, low) } }
      const yaw = deps.rig.yaw, far = new THREE.Vector3(-Math.cos(yaw), 0, -Math.sin(yaw)), dir = new THREE.Vector3(-far.z, 0, far.x)
      const from = new THREE.Vector3(past.x, 0, past.z).addScaledVector(far, WEED_BEHIND).addScaledVector(dir, -WEED_PATH / 2)
      roll = { time: 0, from, dir, y: Math.max(ground(from.x, from.z), deps.sea()) + WEED_R + 1.5, vy: 0, turn: 0 }
      scene.add(weed.obj)
      rollOn(0)
      return WEED_SECS
    },
    update(dt) {
      rollOn(dt)
      for (const l of lefts) {
        const down = l.at.down()
        // back on after the round's replay: the turret it lay on may be off by now
        if (down && !l.obj.visible) l.obj.position.y += topOf(l.at.wreck).y - l.obj.getWorldPosition(v3).y
        l.obj.visible = down
      }
      const r = run
      if (!r) return
      r.time += dt
      while (r.idx < r.steps.length && r.steps[r.idx].at <= r.time) cue(r, r.steps[r.idx++])
      pose(r)
      fly(r, dt)
      if (r.idx < r.steps.length || r.time < r.end) return
      if (r.steps.length) settleAll(r)
      removeAll()
      deps.audio.hush(false)
      run = null
    },
    finish() {
      stopRoll()
      const r = run
      if (!r) return
      // the end state: whatever the beats still to come would have left behind
      for (const s of r.steps.slice(r.idx)) if (s.cue === 'flat') r.at.flat()
      settleAll(r)
      removeAll()
      deps.audio.hush(true)
      run = null
    },
    clear() {
      stopRoll()
      if (run) deps.audio.hush(true)
      removeAll()
      for (const l of lefts.splice(0)) l.obj.removeFromParent()
      run = null
    },
  }
}
