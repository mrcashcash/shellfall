// Shame moments: the two jokes a shot can earn by itself, worked out from the shot's own events
// so that every screen and every replay shows the same one. Pictures and sound only.
import type { Finish } from '../shared/finish'
import { UNAIMED } from '../shared/shooting'
import type { Aim, SimEvent, Vec3 } from '../shared/types'

/** A blast further than this from every other tank, along the ground, landed miles off: three times the camera's "near" distance of 18. */
export const MILES_OFF = 54

/**
 * The shame a shot earned: `'own'` for hurting your own tank, `'miles'` for landing nowhere near anyone, or `null`.
 * `tanks` is every tank on the field, decoys and range targets included; `fun` is false in Serious mode.
 * Never on a shot that earned a finisher, on a Spotting Round, or with a shell that is not meant to hit.
 * In `fog` a shell that came down is never called miles off: that would tell the shooter whether a tank they cannot see is near.
 */
export function shameOf(
  shot: { shooter: string; aim: Aim; events: readonly SimEvent[]; finish?: Finish; spot?: unknown },
  tanks: readonly { id: string; pos: Vec3; alive: boolean; decoy?: string; target?: boolean }[],
  fun: boolean,
  fog = false,
): 'own' | 'miles' | null {
  if (!fun || shot.finish) return null
  // a stored shot may have lost its `spot` mark; its shell still says what it was
  if (shot.spot || shot.events.some(e => e.k === 'spot' || (e.k === 'path' && e.kind === 'spotting'))) return null
  if (UNAIMED.has(shot.aim.weapon)) return null

  const me = shot.shooter
  let own = false, hurtOther = false, missed = false
  const blasts: Vec3[] = []
  for (const e of shot.events) {
    if (e.k === 'hit' && e.dmg > 0) {
      if (e.tank === me && e.by === me) own = true
      else if (e.tank !== me) hurtOther = true
    } else if (e.k === 'miss') missed = true
    else if (e.k === 'blast') blasts.push(e.pos)
  }
  if (own) return 'own'
  // a shell that hurt somebody was not miles off, even when they are a wreck by the time anyone looks
  if (hurtOther) return null

  const others = tanks.filter(t => t.alive && t.id !== me)
  if (!others.length) return null
  if (missed) return 'miles'
  if (fog || !blasts.length) return null
  const near = blasts.some(b => others.some(t => Math.hypot(b.x - t.pos.x, b.z - t.pos.z) <= MILES_OFF))
  return near ? null : 'miles'
}
