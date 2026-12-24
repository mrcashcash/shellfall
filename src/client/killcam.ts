import type { Effect, Phase } from '../shared/match'
import type { SimEvent } from '../shared/types'

/** at most this many seconds of the shot before the knock-out are shown */
export const KILLCAM_LEAD = 4
/** seconds of the shot shown after the knock-out */
export const KILLCAM_TAIL = 1
/** the showing never takes longer than this in real time */
export const KILLCAM_MAX_SECS = 4.5
const SLOWEST = 0.6, FASTEST = 1.6

export interface KillCamAsk {
  /** what the server just sent, already played once */
  effect: Effect
  /** the local player's id; empty when nobody is "you" (a replay page) */
  you: string
  /** where the match is now, as far as this client has been told */
  phase: Phase | undefined
  /** the tanks on the field; a watcher's id is not among them */
  tanks: readonly { id: string; decoy?: string }[]
  /** the effect was applied without being shown, to catch up */
  instant?: boolean
  /** the player skipped the shot */
  skipped?: boolean
  /** the page is not on screen */
  hidden?: boolean
  /** the player asked their system for less motion */
  reducedMotion?: boolean
}

export interface KillCamPlan {
  /** who fired: the name in the caption, and the side the shot is seen from */
  shooter: string
  victim: string
  /** when in the shot's own time the tank is knocked out */
  at: number
  /** the stretch of the shot's time that is shown */
  start: number
  end: number
  /** shot seconds per real second */
  speed: number
  /** only what is shown again: flights, blasts and the knock-out itself. Nothing that changes the ground or a tank. */
  events: SimEvent[]
}

/**
 * Decides whether the shot just played should be shown once more to the player it knocked out, and which part of it.
 * Null means no: nobody is shown their own end for a shot they fired, for fire, lightning, a mine or the sea, as a
 * watcher, with reduced motion, or once the match has gone on to the shop or the results.
 */
export function planKillCam(ask: KillCamAsk): KillCamPlan | null {
  const { effect, you } = ask
  if (effect.e !== 'shot' || !you) return null
  if (ask.instant || ask.skipped || ask.hidden || ask.reducedMotion) return null
  if (ask.phase !== 'playing' && ask.phase !== 'resolving') return null
  const shooter = effect.shooter
  if (!shooter || shooter === you) return null
  const own = (id: string) => ask.tanks.some(t => t.id === id && !t.decoy)
  if (!own(you) || !own(shooter)) return null
  const death = effect.events.find(e => e.k === 'death' && e.tank === you)
  if (!death || death.k !== 'death' || death.by !== shooter) return null

  const start = Math.max(0, death.t - KILLCAM_LEAD), end = death.t + KILLCAM_TAIL
  const lands = (e: Extract<SimEvent, { k: 'path' }>) => e.t + (e.pts.length / 3 - 1) * e.dt
  const events = effect.events.filter(e =>
    e.k === 'path' ? e.t <= end && lands(e) > start
    : e.k === 'blast' ? e.t >= start && e.t <= end
    : e === death)
  const speed = Math.min(FASTEST, Math.max(SLOWEST, (end - start) / KILLCAM_MAX_SECS))
  return { shooter, victim: you, at: death.t, start, end, speed, events }
}
