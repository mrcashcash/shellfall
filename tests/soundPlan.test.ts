import { describe, expect, it } from 'vitest'
import { CUES, TRACKS, boltCue, cupCue, prizeCue, trackForMood } from '../src/client/soundPlan'

describe('trackForMood', () => {
  it('gives bright skies the valley track, dark and wet ones the ember track, night and fog the still track', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(trackForMood)).toEqual(['valley', 'valley', 'ember', 'ember', 'still', 'still', 'still', 'ember'])
  })
  it('falls back to the valley track for anything that is not a mood', () => {
    for (const odd of [-1, 8, 2.5, NaN, Infinity]) expect(trackForMood(odd)).toBe('valley')
  })
})

describe('TRACKS', () => {
  it('has three tracks, each a set of four-note chords from low to high', () => {
    expect(Object.keys(TRACKS).sort()).toEqual(['ember', 'still', 'valley'])
    for (const tr of Object.values(TRACKS)) {
      expect(tr.chords.length).toBeGreaterThanOrEqual(4)
      for (const chord of tr.chords) {
        expect(chord).toHaveLength(4)
        for (const f of chord) { expect(f).toBeGreaterThanOrEqual(40); expect(f).toBeLessThanOrEqual(300) }
        expect([...chord].sort((a, b) => a - b)).toEqual([...chord])
      }
      expect(new Set(tr.chords.map(c => c.join())).size).toBe(tr.chords.length)
    }
  })
  it('keeps the new tracks no louder than the first one, and their filters open', () => {
    for (const tr of Object.values(TRACKS)) {
      expect(tr.level).toBeGreaterThan(0)
      expect(tr.level).toBeLessThanOrEqual(TRACKS.valley.level)
      expect(tr.cutoff - tr.breath).toBeGreaterThanOrEqual(100)
      expect(tr.chordSeconds).toBeGreaterThanOrEqual(8)
    }
  })
})

describe('CUES', () => {
  /** the loudest moment of a jingle: the sum of every note sounding at once */
  const peak = (list: (typeof CUES)[keyof typeof CUES]) => {
    let top = 0
    for (const n of list) top = Math.max(top, list.filter(k => k[3] <= n[3] && k[3] + k[4] > n[3]).reduce((s, k) => s + k[5], 0))
    return top
  }
  it('has a jingle for each new event', () => {
    expect(Object.keys(CUES).sort()).toEqual(['cupAdvance', 'cupReady', 'emote', 'medal', 'prizeHome', 'prizeTaken', 'targetHit'])
  })
  it('keeps every jingle short and well under an explosion', () => {
    for (const list of Object.values(CUES)) {
      expect(list.length).toBeGreaterThan(0)
      for (const [, f0, f1, at, dur, vol] of list) {
        expect(Math.min(f0, f1)).toBeGreaterThanOrEqual(60)
        expect(Math.max(f0, f1)).toBeLessThanOrEqual(5000)
        expect(at).toBeGreaterThanOrEqual(0)
        expect(at + dur).toBeLessThanOrEqual(1.6)
        expect(vol).toBeLessThanOrEqual(0.22) // the loudest note of the older interface sounds
      }
      expect(peak(list)).toBeLessThan(0.9) // an explosion's sub alone is 0.95
    }
  })
})

describe('boltCue', () => {
  it('sounds when a strike is first marked, or marked somewhere new', () => {
    expect(boltCue(null, { x: 4, z: 8 })).toBe(true)
    expect(boltCue({ x: 4, z: 8 }, { x: 12, z: 8 })).toBe(true)
  })
  it('stays quiet while the same mark stands, and when it goes', () => {
    expect(boltCue({ x: 4, z: 8 }, { x: 4, z: 8 })).toBe(false)
    expect(boltCue({ x: 4, z: 8 }, null)).toBe(false)
    expect(boltCue(null, null)).toBe(false)
    expect(boltCue(null, undefined)).toBe(false)
  })
})

describe('prizeCue', () => {
  const at = (round: number, x: number, z: number, holder: string | null) => ({ round, x, z, holder })
  it('is "taken" when somebody picks the prize up', () => {
    expect(prizeCue(at(0, 5, 5, null), at(0, 5, 5, 'a'))).toBe('taken')
  })
  it('is "home" when a carried prize is set down afresh somewhere else', () => {
    expect(prizeCue(at(0, -30, 10, 'a'), at(0, 18, -22, null))).toBe('home')
  })
  it('is nothing when the carrier is hit and drops it where they stand', () => {
    expect(prizeCue(at(0, -30, 10, 'a'), at(0, -30, 10, null))).toBeNull()
    expect(prizeCue(at(0, -30, 10, 'a'), at(0, -31.5, 11, null))).toBeNull()
  })
  it('is nothing while it is carried about, lies still, or a new round sets one down', () => {
    expect(prizeCue(at(0, 1, 1, 'a'), at(0, 9, 1, 'a'))).toBeNull()
    expect(prizeCue(at(0, 1, 1, null), at(0, 1, 1, null))).toBeNull()
    expect(prizeCue(at(0, -30, 10, 'a'), at(1, 18, -22, null))).toBeNull()
    expect(prizeCue(null, at(0, 1, 1, null))).toBeNull()
    expect(prizeCue(null, at(0, 1, 1, 'a'))).toBeNull()
    expect(prizeCue(at(0, 1, 1, 'a'), null)).toBeNull()
  })
})

describe('cupCue', () => {
  const duel = (winner: 'a' | 'b' | null) => ({ winner })
  const cup = (yourRoom: string | null, ...winners: ('a' | 'b' | null)[]) => ({ yourRoom, rounds: [winners.map(duel)] })
  it('is "ready" when a room opens for you, or a new one does', () => {
    expect(cupCue(cup(null, null, null), cup('ABCDE', null, null))).toBe('ready')
    expect(cupCue(cup('ABCDE', null, null), cup('FGHIJ', 'a', null))).toBe('ready')
  })
  it('is "advance" when another duel has been decided', () => {
    expect(cupCue(cup(null, null, null), cup(null, 'b', null))).toBe('advance')
    expect(cupCue(cup('ABCDE', null, null), cup('ABCDE', null, 'a'))).toBe('advance')
  })
  it('is nothing on the first look, or when nothing has moved', () => {
    expect(cupCue(null, cup('ABCDE', 'a', null))).toBeNull()
    expect(cupCue(cup('ABCDE', 'a', null), cup('ABCDE', 'a', null))).toBeNull()
    expect(cupCue(cup('ABCDE', 'a', null), cup(null, 'a', null))).toBeNull()
  })
})
