import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * audio.ts against a stand-in for the Web Audio API that only writes down what was asked of it.
 * This shows that each sound is made at the right moment and what it is made of; it cannot show
 * what any of it sounds like.
 */

interface FakeOsc { type: string; frequency: { value: number }; started: boolean; stopped: boolean }
const made: FakeOsc[] = []
let noiseBursts = 0

const param = (value = 0) => ({
  value,
  setValueAtTime(v: number) { this.value = v }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  setTargetAtTime() {}, cancelScheduledValues() {},
})
const node = <T extends object>(extra: T) => ({ connect: (to: unknown) => to, disconnect() {}, ...extra })

class FakeContext {
  state = 'running'
  currentTime = 0
  sampleRate = 8000
  destination = node({})
  onstatechange: (() => void) | null = null
  resume() { return Promise.resolve() }
  createGain() { return node({ gain: param(1) }) }
  createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1) }) }
  createDynamicsCompressor() { return node({ threshold: param(), ratio: param(), attack: param(), release: param(), knee: param() }) }
  createConvolver() { return node({ buffer: null }) }
  createBuffer(_ch: number, len: number) { return { getChannelData: () => new Float32Array(len) } }
  createBufferSource() {
    return node({ buffer: null, loop: false, onended: null, start() { noiseBursts++ }, stop() {} })
  }
  createOscillator() {
    const o = node({ type: 'sine', frequency: param(440), detune: param(), onended: null, started: false, stopped: false, start() { o.started = true }, stop() { o.stopped = true } })
    made.push(o)
    return o
  }
}

type Audio = typeof import('../src/client/audio').audio
let audio: Audio

beforeAll(async () => {
  vi.useFakeTimers()
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
  vi.stubGlobal('window', { AudioContext: FakeContext, addEventListener() {}, setTimeout, clearTimeout, setInterval, clearInterval })
  audio = (await import('../src/client/audio')).audio
})

beforeEach(() => {
  vi.advanceTimersByTime(10_000) // let earlier voices and fades finish
  made.length = 0
  noiseBursts = 0
})

const freqs = () => made.map(o => Math.round(o.frequency.value))

describe('event sounds', () => {
  it('plays a jingle for an emote, but not a burst of them', () => {
    audio.emote()
    expect(made.length).toBe(2)
    audio.emote()
    expect(made.length).toBe(2)
  })
  it('plays the medal run and the target bell', () => {
    audio.medal()
    expect(freqs()).toContain(1568)
    made.length = 0
    audio.targetHit(40)
    expect(freqs()).toContain(1319)
  })
  it('warns once for each new lightning mark', () => {
    audio.boltWarning(null)
    expect(made.length).toBe(0)
    audio.boltWarning({ x: 4, z: 8 })
    const once = made.length
    expect(once).toBeGreaterThan(0)
    expect(noiseBursts).toBeGreaterThan(0)
    audio.boltWarning({ x: 4, z: 8 })
    expect(made.length).toBe(once)
    audio.boltWarning(null)
    audio.boltWarning({ x: 4, z: 8 })
    expect(made.length).toBe(once * 2)
  })
  it('sounds when the prize is taken and when it comes home, not when it is dropped', () => {
    audio.prize('R:0', { x: 5, z: 5, holder: null })
    expect(made.length).toBe(0)
    audio.prize('R:0', { x: 5, z: 5, holder: 'a' })
    expect(freqs()).toContain(880)
    made.length = 0
    audio.prize('R:0', { x: 5, z: 5, holder: null }) // dropped
    expect(made.length).toBe(0)
    audio.prize('R:0', { x: 6, z: 5, holder: 'a' })
    made.length = 0
    audio.prize('R:0', { x: -30, z: 22, holder: null }) // home: a fresh one far away
    expect(freqs()).toContain(698)
  })
  it('thumps once when a crate lands, and not for those already there or picked up', () => {
    const near = () => 20
    audio.crates('R:1', [{ id: 1, x: 0, y: 0, z: 0 }], near) // a first look at the round
    expect(made.length + noiseBursts).toBe(0)
    audio.crates('R:1', [{ id: 1, x: 0, y: 0, z: 0 }, { id: 2, x: 9, y: 0, z: 0 }], near)
    const once = [made.length, noiseBursts]
    expect(once[0]).toBeGreaterThan(0)
    expect(once[1]).toBeGreaterThan(0)
    audio.crates('R:1', [{ id: 2, x: 9, y: 0, z: 0 }], near) // the first was picked up
    audio.crates('R:2', [{ id: 7, x: 0, y: 0, z: 0 }], near) // a new round
    expect([made.length, noiseBursts]).toEqual(once)
  })
  it('makes a falling building a long tumble of stone, longer than a plain hit', () => {
    audio.hit(40)
    const hit = noiseBursts
    noiseBursts = 0
    audio.collapse(40)
    expect(noiseBursts).toBeGreaterThan(hit + 6)
    expect(made.length).toBeGreaterThan(0)
  })
  it('sounds when your tournament match is ready and when the draw moves on, per tournament', () => {
    const cup = (yourRoom: string | null, ...winners: ('a' | null)[]) => ({ yourRoom, rounds: [winners.map(winner => ({ winner }))] })
    audio.cup('AAAAA', cup(null, null, null))
    expect(made.length).toBe(0)
    audio.cup('AAAAA', cup(null, 'a', null))
    expect(freqs()).toEqual([660, 990])
    made.length = 0
    audio.cup('AAAAA', cup('ROOMS', 'a', null))
    expect(freqs()).toContain(587)
    made.length = 0
    audio.cup('BBBBB', cup('OTHER', 'a', 'a')) // another tournament: a first look, so nothing
    expect(made.length).toBe(0)
  })
})

describe('music', () => {
  const pads = () => made.filter(o => o.type !== 'sine') // the breathing LFOs are sines
  it('plays the track that goes with the sky, and crosses over when the sky changes', () => {
    audio.music('menu')
    const first = pads()
    expect(first).toHaveLength(8)
    expect(first.every(o => o.type === 'sawtooth' && o.started)).toBe(true)

    made.length = 0
    audio.mood(1) // midday is the same track: nothing is rebuilt
    expect(made.length).toBe(0)

    audio.mood(4) // night
    const second = pads()
    expect(second).toHaveLength(8)
    expect(second.every(o => o.type === 'triangle' && o.started)).toBe(true)
    // the old pad is still sounding while it fades, then it is stopped
    expect(first.some(o => o.stopped)).toBe(false)
    vi.advanceTimersByTime(4000)
    expect(first.every(o => o.stopped)).toBe(true)
    expect(second.some(o => o.stopped)).toBe(false)
  })
  it('does not start a track while the music is switched off, and picks the right one when it comes back', () => {
    audio.setMusicOn(false)
    vi.advanceTimersByTime(10_000)
    made.length = 0
    audio.mood(3) // storm
    expect(made.length).toBe(0)
    audio.setMusicOn(true)
    expect(pads()).toHaveLength(8)
    expect(pads().every(o => o.type === 'sawtooth')).toBe(true)
    expect([82, 87, 73, 55, 65, 62]).toContain(Math.round(pads()[0]!.frequency.value)) // an ember chord's root
    audio.music('off')
  })
})

describe('finisher sounds', () => {
  it.each([['plane', false], ['bomb', false], ['bomb', true], ['sink', false], ['sink', true], ['anvil', false], ['anvil', true], ['piano', false], ['keys', false]] as const)('%s sounds (landed: %s)', (cue, landed) => {
    audio.cue(cue, 40, landed)
    expect(made.length).toBeGreaterThan(0)
    // nothing is left running with no end to it
    expect(made.every(o => o.started && o.stopped)).toBe(true)
  })
  it('gives the piano three notes that clash', () => {
    audio.cue('keys', 0)
    for (const hz of [131, 185, 196]) expect(freqs()).toContain(hz)
  })
  it("silences the hand's own sounds too when it is cut short", () => {
    const closed: number[] = []
    const real = FakeContext.prototype.createGain
    FakeContext.prototype.createGain = function (this: FakeContext) { const n = real.call(this); n.gain.setTargetAtTime = (v?: number) => { closed.push(v ?? -1) }; return n } as typeof real
    try {
      audio.hush(true)
      closed.length = 0
      for (const c of ['shadow', 'hand', 'slam', 'lift'] as const) audio.cue(c, 40)
      audio.hush(true)
      expect(closed).toEqual([0, 0, 0, 0])
    } finally { FakeContext.prototype.createGain = real }
  })
  it('silences everything when a finisher is cut short, and only the engine when it ends by itself', () => {
    const closed: number[] = []
    const real = FakeContext.prototype.createGain
    FakeContext.prototype.createGain = function (this: FakeContext) { const n = real.call(this); n.gain.setTargetAtTime = (v?: number) => { closed.push(v ?? -1) }; return n } as typeof real
    try {
      audio.hush(true)
      closed.length = 0
      audio.cue('plane', 40); audio.cue('bomb', 40); audio.cue('sink', 40, true)
      audio.hush(false)
      expect(closed).toEqual([0])
      audio.hush(true)
      expect(closed).toEqual([0, 0, 0])
      audio.hush(true)
      expect(closed.length).toBe(3)
    } finally { FakeContext.prototype.createGain = real }
  })
})

describe('shame sounds', () => {
  it('plays four falling notes on the trombone, and the last of them ends', () => {
    audio.trombone()
    const notes = made.filter(o => o.type === 'sawtooth').map(o => o.frequency.value)
    expect(notes).toHaveLength(4)
    expect([...notes].sort((a, b) => b - a)).toEqual(notes)
    expect(new Set(notes).size).toBe(4)
    expect(made.every(o => o.started && o.stopped)).toBe(true)
  })
  it('chirps like a cricket, high up, and stops', () => {
    audio.cricket(30)
    expect(made.length).toBeGreaterThan(3)
    expect(made.every(o => o.started && o.stopped && o.frequency.value > 3000)).toBe(true)
  })
})
