/** How long the bend in the picture from a blast of radius `r` lasts, in seconds. */
export const SHOCK_SECS = (r: number): number => Math.min(1.1, Math.max(0.5, 0.4 + r * 0.03))

/**
 * The pressure wave of a blast, as seen: a ring that runs outward and bends the picture where it passes.
 * Gives its radius in the world and its strength from 0 to 1, or null when there is nothing to draw.
 */
export function ringAt(age: number, r: number): { radius: number; strength: number } | null {
  if (r < 4 || age < 0) return null
  const k = age / SHOCK_SECS(r)
  if (k >= 1) return null
  return { radius: r * (0.5 + 4.5 * (1 - (1 - k) ** 2)), strength: Math.min(1, r / 16) * (1 - k) ** 2 }
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** How much darker the picture is after the flash of a blast, 0 to 0.25: the eye closing down and opening again. */
export function dipAt(age: number, r: number): number {
  if (age <= 0 || age >= 1.5) return 0
  return 0.25 * Math.min(1, r / 14) * smooth(0, 0.2, age) * (1 - smooth(0.2, 1.5, age))
}

/**
 * A point already put through the camera (clip coordinates), and a size in the world there: where that is in the
 * picture (0 to 1 both ways) and how big, in picture heights. Null when it is behind the camera.
 */
export function onScreen(clip: { x: number; y: number; z: number; w: number }, size: number, focal: number): { x: number; y: number; radius: number } | null {
  if (clip.w <= 0.01) return null
  return { x: clip.x / clip.w * 0.5 + 0.5, y: clip.y / clip.w * 0.5 + 0.5, radius: (size * focal) / clip.w / 2 }
}

/** How strongly the picture streaks toward a falling shell, 0 to 1, given the seconds it has left to fly. */
export function rushAt(left: number): number {
  return smooth(0, 1, 1 - Math.max(0, left) / 0.6)
}
