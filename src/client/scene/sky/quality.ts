/** `ultra` is never picked by the reading: it draws more pixels than the screen has, and is for whoever asks for it */
export type Level = 'low' | 'normal' | 'high' | 'ultra'

const isLevel = (v: string | null): v is Level => v === 'low' || v === 'normal' || v === 'high' || v === 'ultra'

/** The level to build the scene with: the player's choice, else low on small screens, else what the last reading said. */
export function startLevel(wish: string | null, read: string | null, small: boolean): Level {
  if (isLevel(wish)) return wish
  if (small) return 'low'
  return isLevel(read) && read !== 'ultra' ? read : 'normal'
}

/** The level a machine should have, given the frames a second it managed at the level it has. */
export function levelFor(now: Level, fps: number): Level {
  if (now === 'ultra') return fps < 40 ? 'high' : 'ultra'
  if (fps < 32) return now === 'high' ? 'normal' : 'low'
  if (now === 'high') return fps < 48 ? 'normal' : 'high'
  if (now === 'normal') return fps >= 57 ? 'high' : 'normal'
  return 'low'
}

/**
 * Feed it the length of every frame; once, after a second and a half of warm-up and two seconds of reading, it answers
 * with the frames a second of the middle frame. A long gap means the page was hidden, and it starts over.
 */
export function frameReader(): (dt: number) => number | null {
  let age = 0, spent = 0, done = false, frames: number[] = []
  return dt => {
    if (done) return null
    if (dt > 0.4) { age = 0; spent = 0; frames = []; return null }
    age += dt
    if (age < 1.5) return null
    frames.push(dt)
    spent += dt
    if (spent < 2) return null
    done = true
    frames.sort((a, b) => a - b)
    return 1 / frames[frames.length >> 1]
  }
}
