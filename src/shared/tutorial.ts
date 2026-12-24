/** What the tutorial watches: the aim (degrees, degrees, power) and how many shots the player has fired. */
export interface Snap { heading: number; elevation: number; power: number; fired: number }
export type StepId = 'turn' | 'raise' | 'power' | 'wind' | 'fire' | 'adjust'

/** The first-match walk-through, in order. A manual step is finished by the player saying so. */
export const STEPS: readonly { id: StepId; manual?: boolean }[] = [
  { id: 'turn' }, { id: 'raise' }, { id: 'power' }, { id: 'wind', manual: true }, { id: 'fire' }, { id: 'adjust' },
]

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
  }
}
