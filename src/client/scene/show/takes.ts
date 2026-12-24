import * as THREE from 'three'

type V = { x: number; y: number; z: number }
/** Height of whatever stands at a spot: the ground, a treetop, or the roof of a building. */
export type Solid = (x: number, z: number) => number

/** Where a take puts the camera this frame. */
export interface Frame { eye: THREE.Vector3; look: THREE.Vector3; fov: number }

/** One piece of filming: it takes the camera from the player's own view until it is done or is let go. */
export interface Take {
  /** seconds to glide in from the view before it; 0 cuts straight to it */
  glide: number
  /** seconds to glide back to the player's view afterwards */
  away: number
  /** Sets `out` for this frame. `own` is the player's own view, which goes on underneath. Returns true once the take has run out. */
  update(dt: number, out: Frame, own: Frame): boolean
}

/** a take of a shot is told where the shell is, and where things burst */
export interface ShotTake extends Take {
  shell(at: V): void
  burst(at: V): void
}

const ease = (k: number) => k * k * (3 - 2 * k)
const reach = (dt: number, speed: number) => 1 - Math.exp(-dt * speed)

/** How much of the line from `a` to `b` runs through solid things, 0 to 1. */
function blocked(a: V, b: V, solid: Solid, margin: number): number {
  let n = 0
  const steps = 14
  for (let i = 0; i < steps; i++) {
    const k = i / steps
    if (a.y + (b.y - a.y) * k < solid(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) + margin) n++
  }
  return n / steps
}

/**
 * Level with the shell and across its flight, moving along with it. Null when hills hide the flight from both sides.
 * `near` is where the camera is now: of two equally good sides it takes the closer one.
 */
export function sideTake(pts: readonly number[], solid: Solid, near: V): ShotTake | null {
  const n = pts.length / 3, last = (n - 1) * 3
  const dx = pts[last] - pts[0], dz = pts[last + 2] - pts[2], range = Math.hypot(dx, dz)
  if (range < 1) return null
  const fx = dx / range, fz = dz / range
  const far = Math.min(56, Math.max(30, 18 + range * 0.24))
  const eyeFor = (side: number, p: V, out: THREE.Vector3) => {
    out.set(p.x - fz * side * far - fx * 6, 0, p.z + fx * side * far - fz * 6)
    const floor = solid(out.x, out.z)
    // a little above the shell, so the land it crosses is in the picture and not only sky
    out.y = Math.max(floor + 8, p.y + far * 0.2)
    return out
  }
  const e = new THREE.Vector3()
  const score = (side: number) => {
    let sum = 0
    for (let i = 0; i < 10; i++) {
      const j = Math.round((i / 9) * (n - 1)) * 3, p = { x: pts[j], y: pts[j + 1], z: pts[j + 2] }
      sum += blocked(eyeFor(side, p, e), p, solid, i > 0 && i < 9 ? 2 : 0.5)
    }
    const at = eyeFor(side, { x: pts[0], y: pts[1], z: pts[2] }, e)
    return sum / 10 + Math.hypot(at.x - near.x, at.z - near.z) * 0.0004
  }
  const a = score(1), b = score(-1), side = a <= b ? 1 : -1
  if (Math.min(a, b) > 0.22) return null
  const at = new THREE.Vector3(pts[0], pts[1], pts[2]), want = at.clone(), eye = eyeFor(side, at, new THREE.Vector3()), look = at.clone()
  let lead = 7
  return {
    glide: 0.9, away: 1,
    shell: p => { want.set(p.x, p.y, p.z) },
    burst: p => { want.set(p.x, p.y + 1, p.z); lead = 0 },
    update(dt, out) {
      at.lerp(want, reach(dt, 9))
      eye.lerp(eyeFor(side, at, e), reach(dt, 4))
      // look a little ahead of the shell: room to fly into
      look.lerp(e.set(at.x + fx * lead, at.y - 1, at.z + fz * lead), reach(dt, 10))
      out.eye.copy(eye)
      out.look.copy(look)
      out.fov = 46
      return false
    },
  }
}

/**
 * Low, beyond the tank the shell is coming for, looking back along the way it comes. Null when no clear spot is found.
 * With `aside` it stands to one side instead, for a second look at the same hit.
 */
export function targetTake(tank: V, pts: readonly number[], solid: Solid, aside = false): ShotTake | null {
  const last = pts.length - 3, j = Math.max(0, Math.floor((pts.length / 3) * 0.72)) * 3
  const back = { x: pts[j], y: pts[j + 1], z: pts[j + 2] }
  const base = Math.atan2(pts[last + 2] - pts[j + 2], pts[last] - pts[j])
  const top = { x: tank.x, y: tank.y + 2.2, z: tank.z }
  let best: THREE.Vector3 | null = null, least = 0.16
  for (const turn of aside ? [1.5, -1.5, 1.9, -1.9, 1.1, -1.1, 2.4, -2.4] : [0.42, -0.42, 0.8, -0.8, 1.3, -1.3]) for (const d of [21, 17, 13]) {
    const x = tank.x + Math.cos(base + turn) * d, z = tank.z + Math.sin(base + turn) * d
    const p = new THREE.Vector3(x, Math.max(solid(x, z) + 2.6, tank.y + 3), z)
    // a perch far above the tank looks down on it and loses the sky the shell comes out of
    const bad = blocked(p, top, solid, 0.5) + blocked(p, back, solid, 1) * 0.6 + Math.max(0, p.y - tank.y - 6) * 0.1 + (aside ? 0 : Math.abs(turn) * 0.02) + (21 - d) * 0.006
    if (bad < least) { least = bad; best = p }
  }
  if (!best) return null
  const eye = best, shell = new THREE.Vector3(back.x, back.y, back.z), low = new THREE.Vector3(), high = new THREE.Vector3(), dir = new THREE.Vector3(), now = new THREE.Vector3()
  let burst = false, age = 0, fresh = true
  return {
    glide: 0, away: 1.1,
    shell: p => { if (!burst) shell.set(p.x, p.y, p.z) },
    burst: p => { if (Math.hypot(p.x - tank.x, p.z - tank.z) < 40) { burst = true; shell.set(p.x, p.y + 3, p.z) } },
    update(dt, out) {
      age += dt
      low.set(top.x, top.y, top.z).sub(eye).normalize()
      high.copy(shell).sub(eye).normalize()
      // as far toward the shell as the picture allows while the tank stays in the foot of it
      const apart = low.angleTo(high)
      dir.copy(low).lerp(high, apart < 0.01 ? 0 : Math.min(0.5, 0.33 / apart)).normalize()
      if (fresh) { now.copy(dir); fresh = false } else now.lerp(dir, reach(dt, 7)).normalize()
      out.eye.copy(eye)
      out.look.copy(eye).addScaledVector(now, 16)
      // a slow push in while it waits
      out.fov = 50 - 7 * ease(Math.min(1, age / 2.6))
      return false
    },
  }
}

/** The start of a round: in from the sea, round the island and down to where the player's own view waits. */
export function sweepTake(centre: V, from: number, seconds: number): Take {
  let age = 0
  const mid = new THREE.Vector3(centre.x, centre.y, centre.z), eye = new THREE.Vector3()
  return {
    glide: 0, away: 0.5,
    update(dt, out, own) {
      age += dt
      const k = Math.min(1, age / seconds), e = ease(k)
      const a0 = Math.atan2(own.eye.z - mid.z, own.eye.x - mid.x), a = a0 + from * (1 - e)
      const r = 235 - 95 * e
      eye.set(mid.x + Math.cos(a) * r, 78 - 26 * e, mid.z + Math.sin(a) * r)
      // the last part of the way is the glide into the player's own view
      const home = ease(Math.max(0, (k - 0.35) / 0.65))
      out.eye.copy(eye).lerp(own.eye, home)
      out.look.copy(mid).lerp(own.look, home)
      out.fov = 42 + (own.fov - 42) * home
      return k >= 1
    },
  }
}

/** The end: low beside the winner, turning slowly, with whatever is burning behind it. `still` holds the picture steady. */
/** A height that clears the ground around a spot as well as under it, and the grass on it: a lens on a slope otherwise sits in the bank beside it. */
function above(solid: Solid, x: number, z: number): number {
  let high = solid(x, z)
  for (let i = 0; i < 8; i++) high = Math.max(high, solid(x + Math.cos(i * Math.PI / 4) * 2.5, z + Math.sin(i * Math.PI / 4) * 2.5))
  return high + 2.4
}

export function heroTake(tank: V, wreck: V | null, solid: Solid, sun: V, still: boolean): Take {
  const FAR = 20
  const top = { x: tank.x, y: tank.y + 2.4, z: tank.z }
  const behind = wreck ? Math.atan2(tank.z - wreck.z, tank.x - wreck.x) : 0.8
  let start = behind, least = Infinity
  for (const turn of [0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.3, -2.3]) {
    // the light should fall on the side that is seen
    const lit = Math.cos(behind + turn) * sun.x + Math.sin(behind + turn) * sun.z
    let bad = Math.abs(turn) * 0.05 + (1 - lit) * 0.12
    // the whole of the arc it will swing through has to be clear, not only where it starts
    for (const d of [-0.3, 0, 0.3]) {
      const a = behind + turn + d, x = tank.x + Math.cos(a) * FAR, z = tank.z + Math.sin(a) * FAR
      const p = { x, y: Math.max(above(solid, x, z), tank.y + 4), z }
      bad += blocked(p, top, solid, 0.4) + Math.max(0, p.y - tank.y - 5) * 0.15
    }
    if (bad < least) { least = bad; start = behind + turn }
  }
  let age = 0
  return {
    glide: 0, away: 0.8,
    update(dt, out) {
      age += dt
      const a = start + (still ? 0 : Math.sin(age * 0.16) * 0.3)
      const x = tank.x + Math.cos(a) * FAR, z = tank.z + Math.sin(a) * FAR
      out.eye.set(x, Math.max(above(solid, x, z), tank.y + 4), z)
      out.look.set(top.x, top.y + 0.6, top.z)
      out.fov = 40
      return false
    },
  }
}
