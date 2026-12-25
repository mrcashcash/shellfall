// Finishers in the scene: the models, and the runner that acts out a finisher's beats on a wreck.
// What happens when is decided in ../finisher.ts; this file only shows and sounds it. Nothing here touches the
// ground, the tanks' state or the match: every mesh it adds it takes away again.
import * as THREE from 'three'
import type { FinisherId } from '../../shared/finish'
import { finisherPlan, planEnd, type Cue, type FinisherStep } from '../finisher'
import { Builder, rbox, rod, type Mat } from './build'

export interface FinisherDeps {
  scene: THREE.Scene
  camera: THREE.Camera
  /** height of the land */
  ground(x: number, z: number): number
  /** how hard a thump at a place shakes this viewer's picture; nothing under reduced motion */
  fx: { shakeFrom(pos: { x: number; y: number; z: number }, r: number, camera: THREE.Camera): number; gust(pos: { x: number; y: number; z: number }, r: number): void }
  /** `yaw` is the side the picture is seen from once the camera has come to rest */
  rig: { addShake(amount: number): void; punch(amount: number): void; readonly yaw: number }
  audio: { cue(name: Cue, dist: number): void }
}

export interface Finishers {
  /** Start a finisher on a wreck. `flat` leaves the wreck squashed; it is called when the hand lands. Returns the seconds it will run. */
  play(kind: FinisherId, at: { wreck: THREE.Object3D; flat(): void }, o: { calm: boolean; low: boolean }): number
  update(dt: number): void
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
const UP = new THREE.Vector3(0, 1, 0)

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
  at: { wreck: THREE.Object3D; flat(): void }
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
  lift?: { at: number; secs: number }
  dust: { sprite: THREE.Sprite; ax: number; az: number; size: number; up: number }[]
}

export function createFinishers(deps: FinisherDeps): Finishers {
  const { scene, camera, ground } = deps
  // made the first time they are wanted and kept: the same hand comes down every time
  let mats: Record<Mat, THREE.Material> | null = null
  let hand: THREE.Group | null = null
  let shadow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null
  let dustMat: THREE.SpriteMaterial | null = null
  let run: Run | null = null
  const v3 = new THREE.Vector3(), q = new THREE.Quaternion()

  function materials(): Record<Mat, THREE.Material> {
    if (mats) return mats
    const canvas = new THREE.MeshStandardMaterial({ color: 0x8b7d5c, roughness: 0.96, metalness: 0 })
    const steel = new THREE.MeshStandardMaterial({ color: 0x4b4f54, roughness: 0.55, metalness: 0.8 })
    const bright = new THREE.MeshStandardMaterial({ color: 0xc4c8cc, roughness: 0.25, metalness: 1 })
    // only these three are used; the rest of the list is there for the builder's sake
    mats = { canvas, steel, bright, paint: canvas, rubber: steel, glass: steel, lamp: bright, beacon: bright, red: canvas, green: canvas, duct: steel }
    return mats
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

  function removeAll(): void {
    if (hand) scene.remove(hand)
    if (shadow) scene.remove(shadow)
    for (const d of run?.dust ?? []) scene.remove(d.sprite)
    if (run) run.dust = []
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
        const k = deps.fx.shakeFrom(r.pos, 15, camera)
        if (k > 0) { deps.rig.addShake(Math.max(1.2, k)); deps.rig.punch(0.55) }
        // the air under it has to go somewhere: the smoke the wreck stood in is blown out from under the hand
        deps.fx.gust(r.pos, 12)
        dustMat ??= new THREE.SpriteMaterial({ map: dustTexture(), color: 0x8d8170, transparent: true, opacity: 0, depthWrite: false })
        const n = r.low ? 9 : 18
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + Math.random() * 0.25, sprite = new THREE.Sprite(dustMat)
          sprite.renderOrder = 4
          scene.add(sprite)
          r.dust.push({ sprite, ax: Math.cos(a), az: Math.sin(a), size: 1.9 + Math.random() * 1.4, up: 0.4 + Math.random() * 1.2 })
        }
        break
      }
      case 'flat':
        r.at.flat()
        break
      case 'lift':
        r.lift = { at: s.at, secs: s.secs ?? 0.8 }
        break
      // the beats of the other finishers are not acted out yet
    }
    deps.audio.cue(s.cue, heard(r.pos))
  }

  /** puts everything where it is at this moment of the finisher */
  function pose(r: Run): void {
    const t = r.time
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
    if (r.slam !== undefined && r.dust.length && dustMat) {
      const k = Math.min(1, (t - r.slam) / 0.95), out = 1 - (1 - k) ** 2.4
      dustMat.opacity = 0.34 * (1 - k) ** 1.3
      for (const d of r.dust) {
        const far = DUST_FROM + (DUST_TO - DUST_FROM) * out * (0.75 + d.size * 0.06)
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
      const e = 6, n = new THREE.Vector3(ground(pos.x - e, pos.z) - ground(pos.x + e, pos.z), e * 2, ground(pos.x, pos.z - e) - ground(pos.x, pos.z + e)).normalize()
      run = { steps, idx: 0, time: 0, end, at, low: o.low, pos, tilt: new THREE.Quaternion().setFromUnitVectors(UP, n), lie: new THREE.Quaternion(), rest: REST, dust: [] }
      this.update(0)
      return end
    },
    update(dt) {
      const r = run
      if (!r) return
      r.time += dt
      while (r.idx < r.steps.length && r.steps[r.idx].at <= r.time) cue(r, r.steps[r.idx++])
      if (r.idx >= r.steps.length && r.time >= r.end) { removeAll(); run = null; return }
      pose(r)
    },
    finish() {
      const r = run
      if (!r) return
      // the end state: whatever the beats still to come would have left behind
      for (const s of r.steps.slice(r.idx)) if (s.cue === 'flat') r.at.flat()
      removeAll()
      run = null
    },
    clear() {
      removeAll()
      run = null
    },
  }
}
