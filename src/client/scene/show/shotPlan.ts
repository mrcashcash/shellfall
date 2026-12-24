import type { Phase } from '../../../shared/match'
import type { SimEvent } from '../../../shared/types'

/** seconds of the shot, before the hit, that play slowly */
export const SLOW_LEAD = 0.5
/** shot seconds per real second while they do */
export const SLOW_RATE = 0.4
/** seconds the picture normally stays on a shot after its last event */
const TAIL = 1
/** real seconds the server leaves after a shot's last event before it moves on, less a little for safety */
const SLACK = 1.4
/** a landing this close to a tank is worth watching from beside it */
const NEAR = 18
/** hits lighter than this are not made a fuss of */
const GRAZE = 6

/** follow: ride with the shell. side: keep level with it, across its flight. target: wait beside the tank it is coming for. */
export type ShotView = 'follow' | 'side' | 'target'

export interface ShotAsk {
  events: readonly SimEvent[]
  shooter: string
  /** the tanks standing when the gun went off; `hidden` for one this player cannot make out */
  tanks: readonly { id: string; x: number; z: number; hidden: boolean }[]
  /** the player lets the camera choose */
  auto: boolean
  /** the player asked their system for less motion */
  calm: boolean
  fog: boolean
  /** this shot ends the round */
  final: boolean
  /** counts the shots of the match, so that like shots do not all look alike */
  nth: number
}

export interface ShotPlan {
  view: ShotView
  /** the tank the camera waits beside */
  target: string | null
  /** the stretch of the shot's own time that plays slowly */
  slow: { from: number; to: number } | null
  /** seconds to stay after the last event */
  tail: number
}

/** Decides how one shot is filmed. The outcome is already known here, so nothing chosen may give away what this player could not see. */
export function planShot(ask: ShotAsk): ShotPlan {
  const plain: ShotPlan = { view: 'follow', target: null, slow: null, tail: TAIL }
  if (!ask.auto || ask.calm || ask.fog) return plain
  const paths = ask.events.filter(e => e.k === 'path').sort((a, b) => a.t - b.t)
  const lead = paths[0]
  if (!lead || lead.pts.length < 6) return plain
  const lands = (p: (typeof paths)[number]) => p.t + (p.pts.length / 3 - 1) * p.dt
  const seen = (id: string) => ask.tanks.find(t => t.id === id && !t.hidden)

  const hit = ask.events.find(e => e.k === 'hit' && e.dmg >= GRAZE)
  const struck = hit?.k === 'hit' && seen(hit.tank) ? hit : null
  const inAir = struck && paths.some(p => p.t <= struck.t - SLOW_LEAD && lands(p) >= struck.t - 0.15)
  const slow = struck && inAir ? { from: struck.t - SLOW_LEAD, to: struck.t } : null
  const tail = slow && !ask.final ? Math.min(TAIL, SLACK - (SLOW_LEAD / SLOW_RATE - SLOW_LEAD)) : TAIL

  const n = lead.pts.length, end = { x: lead.pts[n - 3], z: lead.pts[n - 1] }
  const secs = lands(lead) - lead.t, range = Math.hypot(end.x - lead.pts[0], end.z - lead.pts[2])
  if (secs < 1.6 || range < 35) return { ...plain, slow, tail }
  if (paths.some(p => p !== lead && p.t >= lands(lead) - 0.1)) return { view: 'side', target: null, slow, tail }

  const near = ask.tanks.filter(t => t.id !== ask.shooter && !t.hidden).map(t => ({ id: t.id, d: Math.hypot(t.x - end.x, t.z - end.z) })).filter(t => t.d < NEAR).sort((a, b) => a.d - b.d)
  const target = struck && struck.tank !== ask.shooter && near.some(t => t.id === struck.tank) ? struck.tank : near[0]?.id
  const kill = ask.events.some(e => e.k === 'death' && e.tank === target)
  const choice: ShotView[] = !target ? ['side', 'follow'] : kill || (ask.final && struck) ? ['target'] : struck ? ['target', 'side'] : ['side', 'target', 'follow']
  const view = choice[ask.nth % choice.length]
  return { view, target: view === 'target' ? target! : null, slow, tail }
}

/** Whose tank the camera settles on when a round or the match is over; null when there is nobody to show. */
export function pickHero(phase: Phase, tanks: readonly { id: string; alive: boolean; decoy?: string; target?: boolean }[], scores: readonly { id: string; score: number }[], lastSurvivor: string | null): string | null {
  if (phase !== 'shop' && phase !== 'over') return null
  const real = tanks.filter(t => !t.decoy && !t.target), standing = real.filter(t => t.alive).map(t => t.id)
  if (phase === 'shop' && lastSurvivor && standing.includes(lastSurvivor)) return lastSurvivor
  const score = (id: string) => scores.find(s => s.id === id)?.score ?? 0
  // the match goes to the best score, and the screen names that player, so it is their tank even as a wreck
  const from = phase === 'over' ? real.map(t => t.id) : standing
  return from.sort((a, b) => score(b) - score(a))[0] ?? null
}
