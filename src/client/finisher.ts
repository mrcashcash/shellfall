// What happens when in each finisher: a list of cues with times, and nothing else.
// The scene acts the cues out (src/client/scene/finishers.ts); this file draws and plays nothing.
import type { FinisherId } from '../shared/finish'

export type Cue = 'shadow' | 'hand' | 'slam' | 'lift' | 'flat' | 'plane' | 'bomb' | 'sink' | 'anvil' | 'piano' | 'keys'

/** One beat of a finisher. `at` is seconds from the finisher's start; `secs` is how long the beat takes, when it takes any. */
export interface FinisherStep { at: number; cue: Cue; secs?: number }

/** the first and last bomb of the air strike leave the plane at these times */
const BOMBS_FROM = 0.7, BOMBS_TO = 2.0

/** `n` bombs spread evenly from the first moment to the last. */
function bombs(n: number): FinisherStep[] {
  const out: FinisherStep[] = []
  for (let i = 0; i < n; i++) {
    const at = n === 1 ? BOMBS_FROM : BOMBS_FROM + (BOMBS_TO - BOMBS_FROM) * i / (n - 1)
    out.push({ at: Math.round(at * 1000) / 1000, cue: 'bomb', secs: 0.4 })
  }
  return out
}

/**
 * The beats of one finisher, in the order they happen.
 * `calm` is reduced motion: no show at all, though a wreck under The Hand is still left flat.
 * `low` is a slow machine: the same story with fewer bombs.
 */
export function finisherPlan(kind: FinisherId, o: { calm: boolean; low: boolean }): FinisherStep[] {
  if (o.calm) return kind === 'hand' ? [{ at: 0, cue: 'flat' }] : []
  let steps: FinisherStep[]
  switch (kind) {
    case 'hand':
      steps = [
        { at: 0, cue: 'shadow', secs: 0.7 },
        // the hand falls for 0.35 s and lands at 0.85
        { at: 0.5, cue: 'hand', secs: 0.35 },
        { at: 0.85, cue: 'slam' },
        { at: 0.85, cue: 'flat' },
        { at: 1.5, cue: 'lift', secs: 0.8 },
      ]
      break
    case 'strike':
      steps = [
        { at: 0, cue: 'plane', secs: 2.9 },
        ...bombs(o.low ? 3 : 7),
        // the kitchen sink leaves last: it falls, hops once and lies still
        { at: 2.25, cue: 'sink', secs: 0.7 },
      ]
      break
    case 'piano':
      steps = [
        // the anvil lands at 0.45; then nothing at all until the piano
        { at: 0.1, cue: 'anvil', secs: 0.35 },
        { at: 1.4, cue: 'piano', secs: 0.4 },
        { at: 1.8, cue: 'keys', secs: 1.15 },
      ]
      break
  }
  // a stable sort: beats at the same moment stay in the order written
  return steps.sort((a, b) => a.at - b.at)
}

/** When the last beat is over, in seconds from the start. 0 for an empty plan. */
export function planEnd(steps: FinisherStep[]): number {
  let end = 0
  for (const s of steps) end = Math.max(end, s.at + (s.secs ?? 0))
  return end
}
