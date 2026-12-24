/** The skies a clear round can have, as indexes into MOODS: golden hour, midday, dusk, night, light snow, red dawn. */
const CLEAR = [0, 1, 2, 4, 6, 7]

/** The sky (an index into MOODS) for one round of one room: the weather decides, and clear weather walks through the times of day. */
export function skyFor(code: string, round: number, weather: string): number {
  if (weather === 'fog') return 5
  if (weather !== 'clear') return 3
  const salt = code.length ? code.charCodeAt(0) + code.charCodeAt(code.length - 1) : 0
  return CLEAR[(salt + round) % CLEAR.length]
}
