/** What the tutorial watches: the aim (degrees, degrees, power) and how many shots the player has fired. */
export interface Snap {
  heading: number; elevation: number; power: number; fired: number
  /** how many things the player owns that a shop sells: it rises when they buy */
  bought?: number
  /** the shell chosen to fire next */
  weapon?: string
  /** where the match is: 'shop' between rounds */
  phase?: string
}
export type StepId = 'turn' | 'raise' | 'power' | 'wind' | 'fire' | 'adjust' | 'shop' | 'buy' | 'pick' | 'special'

/** The first-match walk-through, in order. A manual step is finished by the player saying so. */
export const STEPS: readonly { id: StepId; manual?: boolean }[] = [
  { id: 'turn' }, { id: 'raise' }, { id: 'power' }, { id: 'wind', manual: true }, { id: 'fire' }, { id: 'adjust' },
  // then the shop between rounds: get there, buy something, choose it, fire it
  { id: 'shop' }, { id: 'buy' }, { id: 'pick' }, { id: 'special' },
]

/** These steps wait on a shop: in a match that has none (the range, bare knuckle) they are held over for the next one. */
export const needsShop = (id: StepId): boolean => id === 'shop' || id === 'buy' || id === 'pick' || id === 'special'

const order = (s: unknown): number => (s === 'done' ? STEPS.length : STEPS.findIndex(k => k.id === s))

/** Where to take the walk-through up again from what was saved: that step, the end, or the start for anything unknown. */
export function resumeAt(saved: string | null | undefined): StepId | 'done' {
  const i = order(saved)
  return i < 0 ? STEPS[0].id : i >= STEPS.length ? 'done' : STEPS[i].id
}

/** Of two saved places, the one further along: nobody is sent back through steps they have finished on another device. */
export function further(a: string | null | undefined, b: string | null | undefined): StepId | 'done' {
  return order(a) >= order(b) ? resumeAt(a) : resumeAt(b)
}

const turned = (a: number, b: number) => Math.abs(((b - a + 540) % 360) - 180)

/** Has the player done what this step asks, since it began at `from`? */
export function stepDone(id: StepId, from: Snap, now: Snap): boolean {
  const aimMoved = turned(from.heading, now.heading) >= 8 || Math.abs(now.elevation - from.elevation) >= 3 || Math.abs(now.power - from.power) >= 5
  switch (id) {
    case 'turn': return turned(from.heading, now.heading) >= 8
    case 'raise': return Math.abs(now.elevation - from.elevation) >= 3
    case 'power': return Math.abs(now.power - from.power) >= 5
    case 'wind': return false
    case 'fire': return now.fired > from.fired
    case 'adjust': return now.fired > from.fired && aimMoved
    case 'shop': return now.phase === 'shop'
    case 'buy': return (now.bought ?? 0) > (from.bought ?? 0)
    case 'pick': return now.weapon !== undefined && now.weapon !== 'slug'
    // the shell may be spent by the shot and the choice fall back to the plain one, so either side of the shot counts
    case 'special': return now.fired > from.fired && ((from.weapon ?? 'slug') !== 'slug' || (now.weapon ?? 'slug') !== 'slug')
  }
}
