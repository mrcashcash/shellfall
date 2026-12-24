import { BODIES } from '../../shared/weapons'

/** What tells one portrait from another: the body, the colour and the paint. A body there is none of counts as the first. */
export function portraitKey(body: number, color: number, paint = 0): string {
  const b = Number.isInteger(body) && BODIES[body] ? body : 0
  return `${b}-${((Number.isFinite(color) ? color : 0) >>> 0).toString(16)}-${Number.isInteger(paint) && paint > 0 ? paint : 0}`
}
