import * as THREE from 'three'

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
  addShake(amount: number): void
  /** slow idle spin for menus */
  spin: number
  update(dt: number): void
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Orbit camera: drag to turn, wheel or pinch to zoom. Never dips under the ground. */
export function createCameraRig(camera: THREE.PerspectiveCamera, dom: HTMLElement, ground: (x: number, z: number) => number): CameraRig {
  const goal = new THREE.Vector3(0, 20, 0), at = new THREE.Vector3(0, 20, 0)
  let pitch = 0.5, dist = 70, wantDist = 70, wantYaw: number | null = null
  let followed: THREE.Object3D | null = null
  let lastDrag = -10, clock = 0, shake = 0, lift = 0
  const pointers = new Map<number, { x: number; y: number }>()
  let pinch = 0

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
      if (dx) rig.onTurn?.(rig.yaw)
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (pinch > 0) wantDist = Math.min(320, Math.max(14, wantDist * (pinch / d)))
      pinch = d
      lastDrag = clock
    }
  })
  const up = (e: PointerEvent) => { pointers.delete(e.pointerId); pinch = 0 }
  dom.addEventListener('pointerup', up)
  dom.addEventListener('pointercancel', up)
  dom.addEventListener('wheel', e => {
    e.preventDefault()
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
    addShake: amount => { shake = Math.min(3, shake + amount) },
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
      shake *= Math.exp(-dt * 5)
      const s = shake * 0.6
      camera.position.set(x + (Math.random() - 0.5) * s, y + (Math.random() - 0.5) * s, z + (Math.random() - 0.5) * s)
      camera.lookAt(at)
    },
  }
  return rig
}
