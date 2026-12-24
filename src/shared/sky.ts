/** How many skies a clear round can have: golden hour, midday, dusk, night, light snow, red dawn. */
export const CLEAR_SKIES = 6

/** Which of the clear-weather skies (0 to CLEAR_SKIES - 1) one round of one room is played under. */
export function clearSky(code: string, round: number): number {
  const salt = code.length ? code.charCodeAt(0) + code.charCodeAt(code.length - 1) : 0
  return (salt + round) % CLEAR_SKIES
}
