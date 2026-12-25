/** How worn a tank looks for a damage level of 0 (fresh) to 1 (nearly gone): 1 scorched, 2 smoking, 3 sparking and listing. */
export const damageStage = (level: number): number => (level >= 0.75 ? 3 : level >= 0.5 ? 2 : level >= 0.25 ? 1 : 0)

/** How far a building has come apart for the share of its strength left: 0 whole, 1 chipped, 2 breached, 3 about to fall. */
export const structStage = (left: number): number => (left > 0.8 ? 0 : left > 0.55 ? 1 : left > 0.28 ? 2 : 3)

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Moves an angle a share (0..1) of the short way toward another. */
export const easeAngle = (from: number, to: number, share: number): number => from + wrap(to - from) * share

/** Which way the nose points when moving along `travel`: forward, or backing up if that is the smaller turn. */
export const reverseOrForward = (nose: number, travel: number): number => (Math.abs(wrap(travel - nose)) > Math.PI / 2 ? travel + Math.PI : travel)

/**
 * Which way the mark a tank leaves on the ground points. Tracks, wheels and a hover's streak look the same both ways and
 * lie along the way travelled; feet (drive 3) point where the hull's nose points, so one that backs up leaves prints
 * that face forward.
 */
export const printHeading = (drive: number, nose: number, travel: number): number => (drive === 3 ? reverseOrForward(nose, travel) : travel)

const FLIGHT = 1.3, HOP = 0.42
/**
 * A turret blown off its hull, `t` seconds after the blast: how far along it is (0..1) and how high, from
 * height `from` up and down to `to`, with one small bounce.
 */
export function tossPath(t: number, from: number, to: number): { along: number; y: number; done: boolean } {
  if (t < FLIGHT) {
    const k = t / FLIGHT
    return { along: k * 0.86, y: from + (to - from) * k + 4 * 8.5 * k * (1 - k), done: false }
  }
  const k = (t - FLIGHT) / HOP
  if (k < 1) return { along: 0.86 + 0.14 * k, y: to + 4 * 0.8 * k * (1 - k), done: false }
  return { along: 1, y: to, done: true }
}
