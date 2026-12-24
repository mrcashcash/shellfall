import * as THREE from 'three'
import { ELEV_MAX, ELEV_MIN, POWER_MAX, POWER_MIN } from '../shared/constants'

/** A drag shorter than this does nothing, so a tap on the tank cannot knock the aim. */
export const DEAD_ZONE_PX = 10
/** Drag length that gives full power. */
export const POWER_DRAG_PX = 220
/** How far a second finger moves to change the elevation by one degree. */
export const PX_PER_DEGREE = 4
/** How close to the tank (on screen) a touch must start to count as aiming. */
export const TANK_GRAB_PX = 64

/** The camera's flat directions on the ground: where screen-right and screen-up point. */
export interface GroundBasis { rightX: number; rightZ: number; fwdX: number; fwdZ: number }

/**
 * Turns a drag (in CSS pixels, from where the finger went down) into a heading and a power.
 * The gun points the way the finger went. `ground`, when given, is the same drag measured
 * on the ground itself and is used for the heading because it is free of perspective.
 */
export function dragToAim(dx: number, dy: number, cam: GroundBasis, ground?: { x: number; z: number } | null): { heading: number; power: number } | null {
  const len = Math.hypot(dx, dy)
  if (len < DEAD_ZONE_PX) return null
  let x = cam.rightX * dx - cam.fwdX * dy, z = cam.rightZ * dx - cam.fwdZ * dy
  if (ground && Math.hypot(ground.x, ground.z) > 0.05) { x = ground.x; z = ground.z }
  const t = Math.min(1, len / POWER_DRAG_PX)
  return { heading: Math.atan2(z, x), power: POWER_MIN + (POWER_MAX - POWER_MIN) * t }
}

/** New elevation after a second finger has moved `dy` pixels (up the screen is negative). */
export function liftToElevation(elevation: number, dy: number): number {
  return Math.min(ELEV_MAX, Math.max(ELEV_MIN, elevation - dy / PX_PER_DEGREE))
}

/** Whether a touch lands close enough to the tank's place on screen to start aiming. */
export function nearTank(x: number, y: number, tank: { x: number; y: number } | null, radius = TANK_GRAB_PX): boolean {
  return !!tank && Math.hypot(x - tank.x, y - tank.y) <= radius
}

export interface TouchAimDeps {
  camera: THREE.PerspectiveCamera
  /** true while the player may aim (their turn, nothing else being chosen) */
  canAct(): boolean
  /** the player's own tank position in the world, if they have one */
  tank(): { x: number; y: number; z: number } | null
  aim(): { heading: number; elevation: number; power: number }
  setAim(change: { heading?: number; elevation?: number; power?: number }): void
}

/**
 * Touch aiming: drag from your own tank toward the target to set heading and power;
 * a second finger sliding up or down sets the elevation. Touches that start elsewhere
 * are left alone, so they still orbit and pinch the camera. Mouse and pen are ignored.
 *
 * The listeners run in the capture phase and only swallow the *moves* of the fingers
 * used for aiming. The camera still sees those fingers go down and up, which is what
 * keeps it from swinging round while the drag is in progress.
 */
export function attachTouchAim(canvas: HTMLElement, deps: TouchAimDeps): void {
  let aimId: number | null = null
  let start = { x: 0, y: 0 }
  /** second finger: pointer id -> last y */
  let liftId: number | null = null, liftY = 0
  /** fingers whose moves stay hidden from the camera until they lift */
  const mine = new Set<number>()
  const v = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2()

  const tankOnScreen = (): { x: number; y: number } | null => {
    const t = deps.tank()
    if (!t) return null
    v.set(t.x, t.y + 1.5, t.z).project(deps.camera)
    if (v.z < -1 || v.z > 1) return null
    const r = canvas.getBoundingClientRect()
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
  }
  const basis = (): GroundBasis => {
    deps.camera.getWorldDirection(v)
    const n = Math.hypot(v.x, v.z) || 1
    const fx = v.x / n, fz = v.z / n
    return { rightX: -fz, rightZ: fx, fwdX: fx, fwdZ: fz }
  }
  /** Where a screen point meets the flat plane at height y, if it does. */
  const onPlane = (clientX: number, clientY: number, y: number): { x: number; z: number } | null => {
    const r = canvas.getBoundingClientRect()
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, deps.camera)
    const o = ray.ray.origin, d = ray.ray.direction
    if (d.y > -0.03) return null
    const k = (y - o.y) / d.y
    return k > 0 ? { x: o.x + d.x * k, z: o.z + d.z * k } : null
  }
  const stop = () => { aimId = null; liftId = null }

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return
    if (aimId === null) {
      if (mine.size || !deps.canAct() || !nearTank(e.clientX, e.clientY, tankOnScreen())) return
      aimId = e.pointerId
      start = { x: e.clientX, y: e.clientY }
      mine.add(e.pointerId)
    } else if (liftId === null) {
      liftId = e.pointerId
      liftY = e.clientY
      mine.add(e.pointerId)
    } else mine.add(e.pointerId)
  }, { capture: true })

  canvas.addEventListener('pointermove', e => {
    if (!mine.has(e.pointerId)) return
    // keep the camera (and anything else on the canvas) from treating this as a drag
    e.stopImmediatePropagation()
    if (aimId === null) return
    if (!deps.canAct()) return stop()
    if (e.pointerId === aimId) {
      const t = deps.tank()
      const a = t && onPlane(start.x, start.y, t.y), b = t && onPlane(e.clientX, e.clientY, t.y)
      const got = dragToAim(e.clientX - start.x, e.clientY - start.y, basis(), a && b ? { x: b.x - a.x, z: b.z - a.z } : null)
      if (got) deps.setAim(got)
    } else if (e.pointerId === liftId) {
      const next = liftToElevation(deps.aim().elevation, e.clientY - liftY)
      liftY = e.clientY
      if (next !== deps.aim().elevation) deps.setAim({ elevation: next })
    }
  }, { capture: true })

  const up = (e: PointerEvent) => {
    if (!mine.delete(e.pointerId)) return
    if (e.pointerId === liftId) liftId = null
    if (e.pointerId !== aimId) return
    stop()
    // once the camera has let go of the finger, let it settle behind the new heading
    setTimeout(() => { if (deps.canAct()) deps.setAim({ heading: deps.aim().heading }) }, 0)
  }
  canvas.addEventListener('pointerup', up, { capture: true })
  canvas.addEventListener('pointercancel', up, { capture: true })
}
