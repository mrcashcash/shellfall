/**
 * The parts of the sound that can be reasoned about without a speaker: which music goes with
 * which sky, the notes of the short jingles, and when a change in the game is worth a sound.
 * Nothing here touches the Web Audio API; `audio.ts` plays what this file decides.
 */

// ────────────────────────────────────────── music ───────────────────────────────────────────

export type TrackId = 'valley' | 'ember' | 'still'

/** One generated pad: slow chords, each voice two detuned oscillators behind a breathing lowpass. */
export interface Track {
  /** four notes per chord, low to high */
  chords: readonly (readonly number[])[]
  chordSeconds: number
  wave: 'sawtooth' | 'triangle'
  /** spread of each oscillator pair, in cents either side */
  detune: number
  /** lowpass centre, and how far the slow breathing moves it */
  cutoff: number
  breath: number
  /** gain of one voice */
  level: number
}

export const TRACKS: Record<TrackId, Track> = {
  /** Slow D minor wander: the first track, for the menu and for bright skies. */
  valley: {
    chords: [
      [73.42, 110.0, 146.83, 174.61], // Dm
      [58.27, 87.31, 146.83, 220.0], // Bb maj7
      [49.0, 98.0, 146.83, 233.08], // Gm
      [55.0, 82.41, 130.81, 164.81], // Am
      [87.31, 130.81, 174.61, 220.0], // F
      [65.41, 98.0, 164.81, 196.0], // C
    ],
    chordSeconds: 12, wave: 'sawtooth', detune: 6, cutoff: 600, breath: 220, level: 0.03,
  },
  /** E Phrygian, darker and closer: dusk and storm. The flat second (F) is what keeps it uneasy. */
  ember: {
    chords: [
      [82.41, 123.47, 164.81, 196.0], // Em
      [87.31, 130.81, 164.81, 220.0], // F maj7
      [73.42, 110.0, 146.83, 174.61], // Dm
      [55.0, 110.0, 164.81, 261.63], // Am
      [65.41, 98.0, 164.81, 196.0], // C
      [61.74, 123.47, 164.81, 196.0], // Em over B
    ],
    chordSeconds: 10, wave: 'sawtooth', detune: 9, cutoff: 480, breath: 180, level: 0.03,
  },
  /** Open, unresolved chords on soft triangles, moving very slowly: night and fog. */
  still: {
    chords: [
      [55.0, 110.0, 123.47, 164.81], // A sus2
      [43.65, 87.31, 130.81, 164.81], // F maj7
      [65.41, 98.0, 146.83, 164.81], // C add9
      [82.41, 123.47, 146.83, 196.0], // Em7
      [73.42, 110.0, 164.81, 220.0], // D sus2
      [49.0, 98.0, 146.83, 164.81], // G6
    ],
    // a triangle keeps nearly all of its energy under the filter, so it is set lower than the saws
    chordSeconds: 16, wave: 'triangle', detune: 4, cutoff: 900, breath: 300, level: 0.026,
  },
}

/** Sky by sky (see MOODS in scene/stage.ts): golden hour, midday, dusk, storm, night, fog, snow, red dawn. */
const MOOD_TRACKS: readonly TrackId[] = ['valley', 'valley', 'ember', 'ember', 'still', 'still', 'still', 'ember']

/** The music for a sky. Anything that is not one of the moods gets the first track. */
export function trackForMood(mood: number): TrackId {
  return MOOD_TRACKS[mood] ?? 'valley'
}

// ───────────────────────────────────────── jingles ──────────────────────────────────────────

export type Note = [type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number]

export type CueId = 'emote' | 'medal' | 'prizeTaken' | 'prizeHome' | 'cupReady' | 'cupAdvance' | 'targetHit'

export const CUES: Record<CueId, Note[]> = {
  /** a soft two-part pop, quiet enough to hear many times in a match */
  emote: [['sine', 520, 780, 0, 0.07, 0.1], ['sine', 1040, 1560, 0.05, 0.08, 0.05]],
  /** bright run up a G major chord, the top note left ringing */
  medal: [
    ['triangle', 783.99, 783.99, 0, 0.2, 0.15], ['triangle', 987.77, 987.77, 0.09, 0.2, 0.15],
    ['triangle', 1174.66, 1174.66, 0.18, 0.2, 0.15], ['triangle', 1567.98, 1567.98, 0.27, 0.7, 0.14],
    ['sine', 3135.96, 3135.96, 0.27, 0.5, 0.03], ['sine', 392, 392, 0.27, 0.7, 0.08],
  ],
  /** somebody has the prize: two quick notes a fifth apart */
  prizeTaken: [['triangle', 587.33, 587.33, 0, 0.09, 0.18], ['triangle', 880, 880, 0.08, 0.22, 0.18], ['sine', 1760, 1760, 0.08, 0.26, 0.04]],
  /** the prize is home: three steps up F major and the chord held, shorter than the win fanfare */
  prizeHome: [
    ['triangle', 349.23, 349.23, 0, 0.16, 0.18], ['triangle', 440, 440, 0.1, 0.16, 0.18], ['triangle', 523.25, 523.25, 0.2, 0.16, 0.18],
    ['triangle', 698.46, 698.46, 0.3, 0.7, 0.13], ['triangle', 523.25, 523.25, 0.3, 0.7, 0.1], ['triangle', 440, 440, 0.3, 0.7, 0.1],
    ['sine', 174.61, 174.61, 0.3, 0.7, 0.15],
  ],
  /** your match is ready: a horn call, two short notes and a long one a fifth up */
  cupReady: [
    ['triangle', 392, 392, 0, 0.14, 0.2], ['triangle', 392, 392, 0.17, 0.1, 0.2], ['triangle', 587.33, 587.33, 0.29, 0.5, 0.2],
    ['sine', 1174.66, 1174.66, 0.29, 0.4, 0.04], ['sine', 196, 196, 0.29, 0.5, 0.1],
  ],
  /** the draw moved on without you: a small step up */
  cupAdvance: [['sine', 660, 660, 0, 0.1, 0.1], ['sine', 990, 990, 0.09, 0.26, 0.1]],
  /** a range target is hit: a small bell, with one partial out of tune as struck metal has */
  targetHit: [['sine', 1318.51, 1318.51, 0, 0.5, 0.16], ['sine', 3639, 3620, 0, 0.22, 0.04], ['triangle', 659.26, 659.26, 0, 0.14, 0.08]],
}

// ─────────────────────────────── when a change is worth a sound ─────────────────────────────

type Spot = { x: number; z: number }

/** Lightning warning: true when a strike has just been marked, or marked somewhere new. */
export function boltCue(prev: Spot | null | undefined, next: Spot | null | undefined): boolean {
  return !!next && (!prev || prev.x !== next.x || prev.z !== next.z)
}

/** `round` is anything that names the round: a number, or a room code and a number */
export interface PrizeState { round: number | string; x: number; z: number; holder: string | null }

/** a prize that is dropped stays about where its carrier stood; one brought home is set down far from every tank */
const PRIZE_JUMP = 8

/**
 * Capture the crate. 'taken' when somebody picks the prize up; 'home' when a carried prize is
 * replaced by a fresh one elsewhere, which only happens when it was brought home.
 */
export function prizeCue(prev: PrizeState | null, next: PrizeState | null): 'taken' | 'home' | null {
  if (!prev || !next || prev.round !== next.round) return null
  if (prev.holder === null) return next.holder !== null ? 'taken' : null
  if (next.holder !== null) return null
  return Math.hypot(next.x - prev.x, next.z - prev.z) > PRIZE_JUMP ? 'home' : null
}

export interface Crates<C extends { id: number }> { round: string; list: readonly C[] }

/** Crates that have come down since the last look. Those lying there when a round is first seen are not news. */
export function crateCue<C extends { id: number }>(prev: Crates<C> | null, next: Crates<C>): C[] {
  if (!prev || prev.round !== next.round) return []
  const had = new Set(prev.list.map(c => c.id))
  return next.list.filter(c => !had.has(c.id))
}

export interface CupState { yourRoom: string | null; rounds: { winner: unknown }[][] }

/** A tournament seen again a little later: 'ready' when a room has opened for you, 'advance' when another duel is decided. */
export function cupCue(prev: CupState | null, next: CupState): 'ready' | 'advance' | null {
  if (!prev) return null
  if (next.yourRoom && next.yourRoom !== prev.yourRoom) return 'ready'
  const decided = (c: CupState) => c.rounds.flat().filter(d => d.winner !== null).length
  return decided(next) > decided(prev) ? 'advance' : null
}
