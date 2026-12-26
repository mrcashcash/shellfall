import * as THREE from 'three'
import type { Frame, Take } from './show/takes'

export interface CameraRig {
  yaw: number
  /** Point the rig at a world position (eased). */
  target(x: number, y: number, z: number, snap?: boolean): void
  /** Keep the target glued to an object (a shell in flight) until cleared. */
  follow(o: THREE.Object3D | null): void
  /** Called with the new yaw whenever the player drags the view round. */
  onTurn: ((yaw: number) => void) | null
  /** Ease round to sit behind a heading. */
  behind(heading: number): void
  frame(dist: number, pitch: number): void
  /** how far off and how steeply the player's own view stands, as `frame` takes them */
  readonly framing: readonly [dist: number, pitch: number]
  addShake(amount: number): void
  /** a brief jump of the lens toward what is in view, 0 to 1 */
  punch(amount: number): void
  /** Hands the camera to a take, or with null lets it glide back. The player turning or zooming the view takes it back at once. */
  film(take: Take | null): void
  /** Drops whatever is being filmed at once, for a picture that starts somewhere else. */
  cut(): void
  /** the take running now, if any */
  readonly filming: Take | null
  /** seconds since the player last turned or zoomed the view */
  idle(): number
  /** the direction the picture is seen from, whoever is holding the camera; the same as `yaw` when nothing is being filmed */
  bearing(): number
  /** how far off the thing being looked at is */
  focus(): number
  /** slow idle spin for menus */
  spin: number
  update(dt: number): void
}

const calm = typeof matchMedia === 'undefined' ? { matches: false } : matchMedia('(prefers-reduced-motion: reduce)')
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Orbit camera: drag to turn, wheel or pinch to zoom. Never dips under the ground. */
export function createCameraRig(camera: THREE.PerspectiveCamera, dom: HTMLElement, ground: (x: number, z: number) => number): CameraRig {
  const goal = new THREE.Vector3(0, 20, 0), at = new THREE.Vector3(0, 20, 0)
  let pitch = 0.5, dist = 70, wantDist = 70, wantYaw: number | null = null
  let followed: THREE.Object3D | null = null
  let lastDrag = -10, clock = 0, shake = 0, lift = 0
  const pointers = new Map<number, { x: number; y: number }>()
  let pinch = 0

  // filming: a take holds the picture with this much weight, and the player's own view the rest
  const LENS = camera.fov
  let take: Take | null = null, weight = 0, away = 1, kick = 0, fovNow = LENS
  const shot: Frame = { eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: LENS }
  const own: Frame = { eye: new THREE.Vector3(), look: at.clone(), fov: LENS }
  const view: Frame = { eye: new THREE.Vector3(), look: at.clone(), fov: LENS }
  /** where the picture was when a take that glides in began, if something else was being filmed then */
  let base: Frame | null = null
  const still = (f: Frame): Frame => ({ eye: f.eye.clone(), look: f.look.clone(), fov: f.fov })
  // from wherever the picture is at this moment, back to the player's own view
  const letGo = (seconds: number) => {
    if (!take) return
    take = base = null
    Object.assign(shot, still(view))
    weight = 1
    away = Math.max(0.01, seconds)
  }

  dom.addEventListener('pointerdown', e => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    dom.setPointerCapture(e.pointerId)
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinch = Math.hypot(a.x - b.x, a.y - b.y)
    }
  })
  dom.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    p.x = e.clientX; p.y = e.clientY
    if (pointers.size === 1) {
      rig.yaw = wrap(rig.yaw + dx * 0.006)
      pitch = Math.min(1.45, Math.max(0.08, pitch + dy * 0.005))
      wantYaw = null
      lastDrag = clock
      if (dx || dy) letGo(0.35)
      if (dx) rig.onTurn?.(rig.yaw)
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinch > 0) wantDist = Math.min(320, Math.max(14, wantDist * (pinch / d)))
      pinch = d
      lastDrag = clock
      letGo(0.35)
    }
  })
  const up = (e: PointerEvent) => { pointers.delete(e.pointerId); pinch = 0 }
  dom.addEventListener('pointerup', up)
  dom.addEventListener('pointercancel', up)
  dom.addEventListener('wheel', e => {
    e.preventDefault()
    lastDrag = clock
    letGo(0.35)
    wantDist = Math.min(320, Math.max(14, wantDist * Math.exp(e.deltaY * 0.0012)))
  }, { passive: false })

  const rig: CameraRig = {
    yaw: 0.8,
    spin: 0,
    target: (x, y, z, snap) => { goal.set(x, y, z); if (snap) at.copy(goal) },
    follow: o => { followed = o },
    onTurn: null,
    // while a finger or the mouse is steering, the view is already where the player put it
    behind: heading => { if (pointers.size === 0) wantYaw = wrap(heading + Math.PI) },
    frame: (d, p) => { wantDist = d; pitch = p },
    get framing() { return [wantDist, pitch] as const },
    addShake: amount => { shake = Math.min(3, shake + amount) },
    punch: amount => { if (!calm.matches) kick = Math.min(1, Math.max(kick, amount)) },
    film: t => { if (!t) return letGo(take?.away ?? 1); base = weight > 0 ? still(view) : null; take = t; weight = t.glide <= 0 ? 1 : 0 },
    cut: () => { take = base = null; weight = 0 },
    get filming() { return take },
    idle: () => clock - lastDrag,
    bearing: () => (weight > 0.5 ? Math.atan2(view.eye.z - view.look.z, view.eye.x - view.look.x) : rig.yaw),
    focus: () => view.eye.distanceTo(view.look),
    update: dt => {
      clock += dt
      if (followed) goal.copy(followed.position)
      at.lerp(goal, 1 - Math.exp(-dt * (followed ? 9 : 4)))
      dist += (wantDist - dist) * (1 - Math.exp(-dt * 6))
      if (wantYaw !== null) {
        const d = wrap(wantYaw - rig.yaw)
        rig.yaw = wrap(rig.yaw + d * (1 - Math.exp(-dt * 5)))
        if (Math.abs(d) < 0.002) wantYaw = null
      } else if (rig.spin && pointers.size === 0) rig.yaw = wrap(rig.yaw + rig.spin * dt)
      // if a hill stands between the camera and what it is looking at, rise until the view is clear
      let need = 0
      for (; need < 0.8; need += 0.1) {
        const p = Math.min(1.45, pitch + need), cp = Math.cos(p), sp = Math.sin(p)
        let clear = true
        for (let k = 3; k <= 8 && clear; k++) {
          const f = (k / 8) * dist
          clear = at.y + sp * f > ground(at.x + Math.cos(rig.yaw) * cp * f, at.z + Math.sin(rig.yaw) * cp * f) + 1.5
        }
        if (clear) break
      }
      lift += (need - lift) * (1 - Math.exp(-dt * 4))
      const tilt = Math.min(1.45, pitch + lift)
      const c = Math.cos(tilt)
      const x = at.x + Math.cos(rig.yaw) * c * dist, z = at.z + Math.sin(rig.yaw) * c * dist
      let y = at.y + Math.sin(tilt) * dist
      y = Math.max(y, ground(x, z) + 2.5)
      own.eye.set(x, y, z)
      own.look.copy(at)
      if (take) {
        weight = take.glide > 0 ? Math.min(1, weight + dt / take.glide) : 1
        // a take that runs out has already brought the picture home
        if (take.update(dt, shot, own)) { take = base = null; weight = 0 }
      } else weight = Math.max(0, weight - dt / away)
      const w = weight * weight * (3 - 2 * weight)
      const start = base ?? own
      view.eye.copy(start.eye).lerp(shot.eye, w)
      view.look.copy(start.look).lerp(shot.look, w)
      view.fov = start.fov + (shot.fov - start.fov) * w
      if (w > 0) view.eye.y = Math.max(view.eye.y, ground(view.eye.x, view.eye.z) + 1.7)
      kick *= Math.exp(-dt * 5.5)
      const fov = view.fov - kick * 5
      if (Math.abs(fov - fovNow) > 0.004) { fovNow = camera.fov = fov; camera.updateProjectionMatrix() }
      shake *= Math.exp(-dt * 5)
      // close to the ground the same shake looks far stronger, so it is measured against the distance
      const s = shake * 0.6 * Math.min(1, view.eye.distanceTo(view.look) / 34)
      camera.position.set(view.eye.x + (Math.random() - 0.5) * s, view.eye.y + (Math.random() - 0.5) * s, view.eye.z + (Math.random() - 0.5) * s)
      camera.lookAt(view.look)
    },
  }
  return rig
}
