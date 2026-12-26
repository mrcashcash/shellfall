/**
 * Sound for the whole game. Every sound is synthesised on the spot with the Web Audio API;
 * there are no audio files.
 *
 * Signal flow:
 *   one-shot voices ─┬─────────────────────────► master ─► compressor ─► speakers
 *   loops (wind,     └─► reverbIn ─► convolver ─► wet ─┘
 *   fire, music) ────────────────────────────────┘
 */

import type { Cue } from './finisher'
import { crateCue, type Crates, CUES, TRACKS, boltCue, cupCue, prizeCue, trackForMood, type CueId, type CupState, type Note, type PrizeState, type TrackId } from './soundPlan'

// ───────────────────────────────────────── settings ─────────────────────────────────────────

const KEY_MUTED = 'shellfall.muted'
const KEY_MUSIC = 'shellfall.music'
const KEY_VOLUME = 'shellfall.volume'

/** localStorage can throw (private mode, blocked storage); sound must never break the game. */
function load(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function save(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* not persisted, nothing else to do */ }
}
function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo
}

let muted = load(KEY_MUTED) === '1'
let musicOn = load(KEY_MUSIC) !== '0'
let volume = ((): number => {
  const raw = load(KEY_VOLUME)
  return raw === null || raw === '' ? 0.6 : clamp(Number(raw), 0, 1)
})()

// ─────────────────────────────────────────── bus ────────────────────────────────────────────

let ctx: AudioContext | null = null
let master: GainNode | null = null
let reverbIn: GainNode | null = null
let noise: AudioBuffer | null = null
let broken = false // AudioContext could not be created; stop trying

const REVERB_SECONDS = 2.8
const REVERB_WET = 0.22
const MAX_VOICES = 16 // above this, new low and normal priority sounds are dropped
const HARD_MAX_VOICES = 24 // above this, everything is dropped
let voices = 0

/** Stereo decaying noise: a cheap valley echo. */
function impulse(c: AudioContext): AudioBuffer {
  const len = Math.floor(c.sampleRate * REVERB_SECONDS)
  const buf = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5)
  }
  return buf
}

function build(): void {
  const Ctor = window.AudioContext
    ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) throw new Error('no AudioContext')
  const c = new Ctor()

  const comp = c.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.ratio.value = 6
  comp.attack.value = 0.003
  comp.release.value = 0.25
  comp.knee.value = 10
  comp.connect(c.destination)

  const m = c.createGain()
  m.gain.value = muted ? 0 : volume
  m.connect(comp)

  const conv = c.createConvolver()
  conv.buffer = impulse(c)
  const wet = c.createGain()
  wet.gain.value = REVERB_WET
  const send = c.createGain()
  send.connect(conv).connect(wet).connect(m)

  const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
  const d = n.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

  // the loops (wind, fire, music) can only start once the context runs
  c.onstatechange = () => { if (c.state === 'running') sync() }

  ctx = c
  master = m
  reverbIn = send
  noise = n
}

/** The running context, or null when nothing should play right now. */
function live(): AudioContext | null {
  if (muted || broken) return null
  try {
    if (!ctx) build()
    if (!ctx) return null
    // a context that has not been unlocked by a tap has a frozen clock: anything scheduled now
    // would all play at once later, so stay silent until it runs
    if (ctx.state !== 'running') { void ctx.resume().catch(() => { /* still locked */ }); return null }
    return ctx
  } catch {
    if (!ctx) broken = true
    return null
  }
}

/** What the finisher being watched still has sounding, so that it can be stopped with it. `long` is a drone that has no end of its own to ring out to. */
let gagSounds: { out: GainNode; until: number; long: boolean }[] = []
/** The same voice through a gate of its own that `hush` can close. */
function gated(v: Voice | null, dur: number, long = false): Voice | null {
  if (!v) return null
  const out = v.c.createGain()
  out.connect(v.bus)
  gagSounds = gagSounds.filter(g => g.until > v.c.currentTime)
  gagSounds.push({ out, until: v.t + dur, long })
  return { ...v, bus: out, wet: out }
}

/** Run a sound recipe; a failing node must never take the game down with it. */
function safe(fn: () => void): void {
  try { fn() } catch { /* silence is an acceptable failure */ }
}

// ────────────────────────────────────── one-shot voices ─────────────────────────────────────

/** One sound event: its own little bus with distance filtering, freed when it has finished. */
interface Voice {
  c: AudioContext
  /** start time, already including the speed-of-sound delay */
  t: number
  /** connect sources here */
  bus: AudioNode
  /** connect here for extra reverb (rumbling tails) */
  wet: AudioNode
}

const LOW = 0, NORMAL = 1, HIGH = 2

function distance(dist: number): number {
  return Number.isFinite(dist) && dist > 0 ? dist : 0
}

/**
 * Open a voice lasting `dur` seconds, heard from `dist` world units away: sound arrives late,
 * quieter, duller and with more echo the further off it is. Returns null when it should not play.
 */
function voice(priority: number, dur: number, dist = 0, send = 0.12): Voice | null {
  const c = live()
  if (!c || !master || !reverbIn) return null
  if (voices >= HARD_MAX_VOICES || (voices >= MAX_VOICES && priority < HIGH)) return null

  const d = distance(dist)
  const delay = Math.min(1.2, d / 340)
  const gain = Math.max(0.15, 1 / (1 + (d / 70) ** 2))
  const cutoff = Math.max(700, 12000 * Math.exp(-d / 120))

  const out = c.createGain()
  out.gain.value = gain
  out.connect(master)
  const nodes: AudioNode[] = [out]

  let bus: AudioNode = out
  if (d > 0) {
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = cutoff
    lp.Q.value = 0.5
    lp.connect(out)
    nodes.push(lp)
    bus = lp
  }

  const echo = Math.min(0.6, send + d / 500)
  if (echo > 0) {
    const s = c.createGain()
    s.gain.value = echo
    out.connect(s).connect(reverbIn)
    nodes.push(s)
  }

  const wet = c.createGain()
  wet.gain.value = gain
  wet.connect(reverbIn)
  nodes.push(wet)

  voices++
  window.setTimeout(() => {
    voices--
    for (const n of nodes) safe(() => n.disconnect())
  }, (delay + dur + 0.3) * 1000)

  return { c, t: c.currentTime + delay + 0.005, bus, wet }
}

/** A gain with a click-free envelope: quick ramp up, exponential fall, ending at t + dur. */
function envelope(c: AudioContext, t: number, dur: number, vol: number, attack: number): GainNode {
  const g = c.createGain()
  const a = Math.min(attack, dur * 0.5)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(Math.max(0.0001, vol), t + a)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  return g
}

/** Stop a source at `end` and unhook its private chain once it has. */
function finish(src: AudioScheduledSourceNode, end: number, chain: AudioNode[]): void {
  src.onended = () => { for (const n of chain) safe(() => n.disconnect()) }
  src.stop(end)
}

/** Oscillator sweeping f0 -> f1, `at` seconds into the voice. */
function osc(
  v: Voice, type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number,
  attack = 0.004, dest: AudioNode = v.bus,
): GainNode {
  const t = v.t + at
  const o = v.c.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(Math.max(1, f0), t)
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
  const g = envelope(v.c, t, dur, vol, attack)
  o.connect(g).connect(dest)
  o.start(t)
  finish(o, t + dur + 0.03, [o, g])
  return g
}

/** Filtered noise burst, filter sweeping f0 -> f1, `at` seconds into the voice. */
function hiss(
  v: Voice, type: BiquadFilterType, f0: number, f1: number, at: number, dur: number, vol: number,
  q = 0.7, attack = 0.003, dest: AudioNode = v.bus,
): GainNode {
  const t = v.t + at
  const src = v.c.createBufferSource()
  src.buffer = noise
  src.loop = true
  const f = v.c.createBiquadFilter()
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(Math.max(20, f0), t)
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
  const g = envelope(v.c, t, dur, vol, attack)
  src.connect(f).connect(g).connect(dest)
  src.start(t, Math.random() * 1.5)
  finish(src, t + dur + 0.03, [src, f, g])
  return g
}

/** Interface sounds and jingles: a few plain notes, right at the listener. */
function notes(list: Note[], priority = NORMAL, send = 0.04, attack = 0.004): void {
  safe(() => {
    let total = 0
    for (const n of list) total = Math.max(total, n[3] + n[4])
    const v = voice(priority, total, 0, send)
    if (!v) return
    for (const [type, f0, f1, at, dur, vol] of list) osc(v, type, f0, f1, at, dur, vol, attack)
  })
}

// ────────────────────────────────────────── loops ───────────────────────────────────────────

/** A sustained sound: one shared set of nodes, faded in and out through `out`. */
interface Loop {
  out: GainNode
  sources: AudioScheduledSourceNode[]
  nodes: AudioNode[]
  /** pending teardown after a fade-out, 0 when alive */
  dying: number
}

function noiseLoop(c: AudioContext): AudioBufferSourceNode {
  const src = c.createBufferSource()
  src.buffer = noise
  src.loop = true
  src.start(c.currentTime, Math.random() * 1.5)
  return src
}

function lfo(c: AudioContext, hz: number, depth: number, target: AudioParam): [OscillatorNode, GainNode] {
  const o = c.createOscillator()
  o.frequency.value = hz
  const g = c.createGain()
  g.gain.value = depth
  o.connect(g).connect(target)
  o.start()
  return [o, g]
}

/** Fade a loop out, then stop and unhook everything. `gone` clears the owner's reference. */
function fade(l: Loop, tc: number, gone: () => void): void {
  if (l.dying) return
  const t = ctx ? ctx.currentTime : 0
  safe(() => {
    l.out.gain.cancelScheduledValues(t)
    l.out.gain.setTargetAtTime(0, t, tc)
  })
  l.dying = window.setTimeout(() => {
    for (const s of l.sources) safe(() => s.stop())
    for (const n of [...l.sources, ...l.nodes, l.out]) safe(() => n.disconnect())
    gone()
  }, tc * 6000)
}

/** A loop that was fading out is wanted again. */
function revive(l: Loop): void {
  if (!l.dying) return
  window.clearTimeout(l.dying)
  l.dying = 0
}

// wind ───────────────────────────────────────────────────────────────────────────────────────

interface Wind extends Loop { bp: BiquadFilterNode; swell: GainNode }
let wind: Wind | null = null
let windForce = -1 // wanted force, below 0 = no wind bed

function applyWind(): void {
  const c = windForce >= 0 ? live() : null
  if (!c || !master) {
    if (wind) {
      const w = wind
      safe(() => w.swell.gain.setTargetAtTime(0, ctx ? ctx.currentTime : 0, 0.3))
      fade(w, 0.4, () => { if (wind === w) wind = null })
    }
    return
  }
  safe(() => {
    if (!wind) {
      const src = noiseLoop(c)
      const bp = c.createBiquadFilter()
      bp.type = 'bandpass'
      bp.Q.value = 0.8
      bp.frequency.value = 350 + windForce * 60
      const out = c.createGain()
      out.gain.value = 0
      src.connect(bp).connect(out).connect(master!)
      const [gustOsc, swell] = lfo(c, 0.13, 0, out.gain) // slow swell of loudness
      const [toneOsc, toneDepth] = lfo(c, 0.31, 120, bp.frequency) // and of pitch
      wind = { out, bp, swell, sources: [src, gustOsc, toneOsc], nodes: [bp, swell, toneDepth], dying: 0 }
    }
    revive(wind)
    const t = c.currentTime
    const level = 0.02 + 0.05 * windForce / 8
    wind.out.gain.setTargetAtTime(level, t, 0.8)
    wind.swell.gain.setTargetAtTime(level * 0.4, t, 0.8)
    wind.bp.frequency.setTargetAtTime(350 + windForce * 60, t, 0.8)
  })
}

// ground fire ────────────────────────────────────────────────────────────────────────────────

let fire: Loop | null = null
let fireOn = false
let fireTimer = 0

/** One crackle: a 15 ms highpassed tick into the shared fire bus. */
function crackle(): void {
  fireTimer = 0
  if (!fireOn || muted || !fire || fire.dying) return
  const c = ctx
  const bus = fire.out
  if (c && c.state === 'running') {
    safe(() => {
      const t = c.currentTime + 0.005
      const src = c.createBufferSource()
      src.buffer = noise
      const hp = c.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 2200 + Math.random() * 4000
      const g = envelope(c, t, 0.015, 0.03 + Math.random() * Math.random() * 0.14, 0.001)
      src.connect(hp).connect(g).connect(bus)
      src.start(t, Math.random() * 1.9)
      finish(src, t + 0.03, [src, hp, g])
    })
  }
  fireTimer = window.setTimeout(crackle, 40 + Math.random() * 120)
}

function applyFire(): void {
  const c = fireOn ? live() : null
  if (!c || !master) {
    if (fireTimer) { window.clearTimeout(fireTimer); fireTimer = 0 }
    if (fire) {
      const f = fire
      fade(f, 0.25, () => { if (fire === f) fire = null })
    }
    return
  }
  safe(() => {
    if (!fire) {
      // a soft low roar under the crackles
      const src = noiseLoop(c)
      const lp = c.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 320
      const bed = c.createGain()
      bed.gain.value = 0.035
      const out = c.createGain()
      out.gain.value = 0
      src.connect(lp).connect(bed).connect(out).connect(master!)
      fire = { out, sources: [src], nodes: [lp, bed], dying: 0 }
    }
    revive(fire)
    fire.out.gain.setTargetAtTime(1, c.currentTime, 0.3)
    if (!fireTimer) fireTimer = window.setTimeout(crackle, 60)
  })
}

// music ──────────────────────────────────────────────────────────────────────────────────────

type MusicMode = 'menu' | 'battle' | 'off'

/** how fast the old track leaves and the new one arrives when the sky changes (time constants, seconds) */
const CROSSFADE_OUT = 0.5
const CROSSFADE_IN = 0.8

interface Music extends Loop { track: TrackId; pairs: OscillatorNode[][]; chord: number; stepper: number }
let pad: Music | null = null
let musicMode: MusicMode = 'off'
/** the wanted track (the chords and colour are in soundPlan.ts) */
let track: TrackId = 'valley'

function applyMusic(): void {
  const c = musicOn && musicMode !== 'off' ? live() : null
  if (!c || !master || !reverbIn) {
    if (pad) {
      const p = pad
      if (p.stepper) { window.clearInterval(p.stepper); p.stepper = 0 }
      fade(p, 0.6, () => { if (pad === p) pad = null })
    }
    return
  }
  safe(() => {
    // a different track is wanted: the old pad fades out on its own while the new one comes in over it
    let crossing = false
    if (pad && pad.track !== track) {
      const old = pad
      if (old.stepper) { window.clearInterval(old.stepper); old.stepper = 0 }
      fade(old, CROSSFADE_OUT, () => { /* nothing refers to it any more */ })
      pad = null
      crossing = true
    }
    if (!pad) {
      const tr = TRACKS[track]
      const out = c.createGain()
      out.gain.value = 0
      out.connect(master!)
      const echo = c.createGain()
      echo.gain.value = 0.5
      out.connect(echo).connect(reverbIn!)
      const sources: AudioScheduledSourceNode[] = []
      const nodes: AudioNode[] = [echo]
      const pairs: OscillatorNode[][] = []
      const chord = Math.floor(Math.random() * tr.chords.length)
      tr.chords[chord]!.forEach((freq, i) => {
        const lp = c.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.value = tr.cutoff
        lp.Q.value = 0.7
        const g = c.createGain()
        g.gain.value = tr.level
        lp.connect(g).connect(out)
        // two oscillators a few cents apart: the slow beating is what makes it a pad
        const pair = [-tr.detune, tr.detune].map(cents => {
          const o = c.createOscillator()
          o.type = tr.wave
          o.frequency.value = freq
          o.detune.value = cents
          o.connect(lp)
          o.start()
          return o
        })
        // each voice breathes at a slightly different rate so they drift apart
        const [breath, depth] = lfo(c, 0.05 + i * 0.007, tr.breath, lp.frequency)
        pairs.push(pair)
        sources.push(...pair, breath)
        nodes.push(lp, g, depth)
      })
      pad = { out, sources, nodes, pairs, chord, stepper: 0, dying: 0, track }
    }
    revive(pad)
    if (!pad.stepper) pad.stepper = window.setInterval(nextChord, TRACKS[pad.track].chordSeconds * 1000)
    pad.out.gain.setTargetAtTime(musicMode === 'battle' ? 0.3 : 1, c.currentTime, crossing ? CROSSFADE_IN : pad.out.gain.value < 0.01 ? 1.5 : 0.8)
  })
}

/** Glide every voice to the next chord. */
function nextChord(): void {
  const p = pad
  if (!p || p.dying || !ctx || ctx.state !== 'running') return
  // step to a neighbouring chord, never the same one twice
  const chords = TRACKS[p.track].chords
  p.chord = (p.chord + 1 + Math.floor(Math.random() * 2)) % chords.length
  const t = ctx.currentTime
  const chord = chords[p.chord]!
  safe(() => {
    p.pairs.forEach((pair, i) => {
      for (const o of pair) o.frequency.setTargetAtTime(chord[i]!, t, 2)
    })
  })
}

/** Bring every loop in line with what is wanted (after unlock, mute changes, resume). */
function sync(): void {
  applyWind()
  applyFire()
  applyMusic()
}

// ───────────────────────────────────────── the API ──────────────────────────────────────────

let lastServo = 0
let lastEngine = 0
let lastEmote = 0
// what was last seen of the things that are watched for a change
let lastBolt: { x: number; z: number } | null = null
let lastPrize: PrizeState | null = null
let lastCrates: Crates<{ id: number; x: number; y: number; z: number }> | null = null
let lastCup: { code: string; state: CupState } | null = null

/** Play one of the jingles written out in soundPlan.ts. */
function cue(id: CueId, priority = NORMAL, send = 0.12): void {
  notes(CUES[id], priority, send)
}

export const audio = {
  // weapons ──────────────────────────────────────────────────────────────────────────────────

  /** A tank fires. `kind` is the weapon id, `dist` the distance from the camera. */
  fire(kind?: string, dist = 0): void {
    safe(() => {
      if (kind === 'lance') {
        const v = voice(HIGH, 0.35, dist, 0.2)
        if (!v) return
        osc(v, 'sawtooth', 1800, 200, 0, 0.25, 0.28, 0.003)
        osc(v, 'square', 3600, 400, 0, 0.12, 0.06, 0.002)
        hiss(v, 'bandpass', 4000, 900, 0, 0.3, 0.12, 1.5)
        return
      }
      const v = voice(HIGH, 0.4, dist, 0.2)
      if (!v) return
      osc(v, 'sine', 140, 40, 0, 0.25, 0.9, 0.003) // thump
      hiss(v, 'bandpass', 900, 700, 0, 0.18, 0.7, 1) // muzzle blast
      hiss(v, 'highpass', 2800, 2800, 0, 0.04, 0.45, 0.7, 0.001) // crack
      hiss(v, 'lowpass', 500, 120, 0.02, 0.35, 0.25, 0.7, 0.01) // air settling
    })
  },

  /** An explosion. `size` is the blast radius (about 4..40). */
  blast(size: number, dist = 0, kind?: string): void {
    safe(() => {
      const d = distance(dist)

      if (kind === 'mud') {
        // wet thud: no crack, no debris, just weight and a squelch
        const v = voice(HIGH, 1, d, 0.1)
        if (!v) return
        hiss(v, 'lowpass', 700, 70, 0, 0.35, 0.7, 0.7, 0.006)
        osc(v, 'sine', 95, 38, 0, 0.3, 0.7, 0.006)
        hiss(v, 'bandpass', 380, 170, 0.03, 0.24, 0.45, 3, 0.02)
        for (let i = 0; i < 5; i++) {
          hiss(v, 'bandpass', 500 + Math.random() * 700, 300, 0.08 + Math.random() * 0.45, 0.03,
            0.06 + Math.random() * 0.1, 2.5, 0.004)
        }
        return
      }

      const sun = kind === 'sunfall'
      const k = sun ? 1 : clamp((size - 4) / 36, 0, 1)
      const stretch = sun ? 2.6 : 1
      const loud = 0.55 + 0.45 * k
      const bodyDur = (0.45 + k * 1.2) * stretch
      const subDur = (0.5 + k * 1.0) * stretch
      const tailDur = sun ? 6 : 1.5 + 1.5 * k
      const debrisSpan = sun ? 3 : 1

      const v = voice(HIGH, Math.max(tailDur, bodyDur, 0.2 + debrisSpan) + 0.1, d, 0.18)
      if (!v) return

      // crack: the sharp front only carries a short way
      if (d < 120) hiss(v, 'highpass', 3000, 3000, 0, 0.04, 0.75, 0.7, 0.001)
      // body: noise sweeping down, bigger blasts start darker and last longer
      hiss(v, 'lowpass', sun ? 1100 : 2400 - k * 1100, 70, 0, bodyDur, loud, 0.7, 0.004)
      // sub: the punch in the chest
      osc(v, 'sine', sun ? 55 : 70, sun ? 20 : 28, 0, subDur, 0.95, 0.005)
      if (sun) {
        hiss(v, 'lowpass', 600, 50, 0.3, 3.2, 0.7, 0.7, 0.4) // second bloom
        osc(v, 'sine', 36, 18, 0.1, 4.5, 0.7, 0.3)
      }
      // tail: low rumble rolling round the valley, mostly through the reverb
      const tail = hiss(v, 'lowpass', 400, 400, 0.03, tailDur, 0.22 + 0.2 * k, 0.7, 0.06)
      tail.connect(v.wet)
      // debris: earth and stones coming back down
      const bits = (sun ? 12 : 8) + Math.floor(Math.random() * 7)
      for (let i = 0; i < bits; i++) {
        hiss(v, 'bandpass', 2000 + Math.random() * 3000, 1800, 0.2 + Math.random() * debrisSpan, 0.015,
          (0.07 + Math.random() * 0.15) * loud, 2, 0.001)
      }
    })
  },

  /** A falling shell: call when it starts down, with the seconds left until it lands. */
  whistle(dur: number, dist = 0): void {
    safe(() => {
      const len = clamp(dur, 0.15, 6)
      const v = voice(NORMAL, len + 0.1, dist, 0.1)
      if (!v) return
      const { c, t } = v
      const end = t + len

      // rises in loudness as it comes in, then cuts as it lands
      const g = c.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.12, end)
      g.gain.linearRampToValueAtTime(0, end + 0.06)
      g.connect(v.bus)

      const o = c.createOscillator()
      o.type = 'sine'
      o.frequency.setValueAtTime(1500, t)
      o.frequency.exponentialRampToValueAtTime(700, end)
      const vib = c.createOscillator()
      vib.frequency.value = 6
      const vibDepth = c.createGain()
      vibDepth.gain.value = 15
      vib.connect(vibDepth).connect(o.frequency)
      o.connect(g)

      // breath of air around the tone, following its pitch
      const src = c.createBufferSource()
      src.buffer = noise
      src.loop = true
      const bp = c.createBiquadFilter()
      bp.type = 'bandpass'
      bp.Q.value = 8
      bp.frequency.setValueAtTime(1500, t)
      bp.frequency.exponentialRampToValueAtTime(700, end)
      const air = c.createGain()
      air.gain.value = 1.6
      src.connect(bp).connect(air).connect(g)

      o.start(t)
      vib.start(t)
      src.start(t, Math.random() * 1.5)
      finish(o, end + 0.08, [o, g])
      finish(vib, end + 0.08, [vib, vibDepth])
      finish(src, end + 0.08, [src, bp, air])
    })
  },

  /** A tank is hit: clang on bare hull, ringing fizz on a shield. */
  hit(dist = 0, shielded = false): void {
    safe(() => {
      if (shielded) {
        const v = voice(NORMAL, 0.4, dist, 0.2)
        if (!v) return
        osc(v, 'sine', 880, 870, 0, 0.32, 0.2, 0.003)
        osc(v, 'sine', 1320, 1300, 0, 0.26, 0.14, 0.003)
        hiss(v, 'bandpass', 3000, 3400, 0, 0.25, 0.16, 4, 0.004)
        return
      }
      const v = voice(NORMAL, 0.25, dist, 0.15)
      if (!v) return
      // inharmonic partials read as struck metal
      osc(v, 'triangle', 311, 305, 0, 0.18, 0.3, 0.002)
      osc(v, 'sine', 523, 517, 0, 0.16, 0.2, 0.002)
      osc(v, 'sine', 787, 779, 0, 0.12, 0.14, 0.002)
      hiss(v, 'bandpass', 2400, 1500, 0, 0.035, 0.3, 1.2, 0.001) // the impact itself
      osc(v, 'sine', 110, 60, 0, 0.09, 0.35, 0.002)
    })
  },

  /** A shell lands in water. */
  splash(dist = 0): void {
    safe(() => {
      const v = voice(NORMAL, 0.6, dist, 0.2)
      if (!v) return
      osc(v, 'sine', 130, 55, 0, 0.12, 0.4, 0.003) // plunge
      hiss(v, 'bandpass', 2600, 1100, 0, 0.5, 0.45, 0.8, 0.008) // spray
      hiss(v, 'highpass', 5000, 6500, 0.02, 0.28, 0.14, 0.7, 0.02) // droplets
    })
  },

  /** A building comes down: a crack, a groan of weight, and blocks tumbling over each other until they lie still. */
  collapse(dist = 0): void {
    safe(() => {
      const v = voice(HIGH, 2.6, dist, 0.2)
      if (!v) return
      hiss(v, 'bandpass', 1500, 600, 0, 0.07, 0.6, 1, 0.001) // the crack that starts it
      osc(v, 'sine', 62, 27, 0.05, 1.3, 0.8, 0.05) // weight
      hiss(v, 'lowpass', 900, 90, 0.05, 1.7, 0.6, 0.7, 0.12) // the roar of it
      // blocks: thick and fast at first, then one by one
      for (let i = 0; i < 12; i++) {
        const at = 0.15 + (i / 12) ** 1.6 * 1.7 + Math.random() * 0.06, soft = 1 - i / 16, pitch = 240 + Math.random() * 420
        hiss(v, 'bandpass', pitch * 2, pitch, at, 0.09, 0.42 * soft, 2.2, 0.002)
        if (i % 3 === 0) osc(v, 'sine', 120, 55, at, 0.12, 0.35 * soft, 0.003)
      }
      hiss(v, 'highpass', 3500, 2200, 0.5, 1.9, 0.08, 0.7, 0.5) // dust and grit settling
    })
  },

  /** A tank drops as the ground under it gives way. */
  fall(): void {
    safe(() => {
      const v = voice(NORMAL, 0.5, 0, 0.1)
      if (!v) return
      osc(v, 'triangle', 300, 90, 0, 0.4, 0.22, 0.006)
      hiss(v, 'lowpass', 900, 150, 0.3, 0.18, 0.25, 0.7, 0.01) // landing
    })
  },

  /**
   * One beat of a finisher, heard from `dist` away. Each is short and starts when its beat does, so a finisher that
   * is cut short has nothing still waiting to sound. Beats with no sound of their own are silent.
   * `landed` is the thing the beat dropped arriving, for those that fall: a bomb, the sink, the anvil.
   */
  cue(name: Cue, dist = 0, landed = false): void {
    safe(() => {
      if (name === 'plane') {
        // two cylinders' worth of tired engine, louder as it comes over and lower as it goes
        const v = gated(voice(HIGH, 3, dist, 0.12), 3, true)
        if (!v) return
        const f = v.c.createBiquadFilter()
        f.type = 'lowpass'
        f.frequency.value = 620
        const g = v.c.createGain()
        g.gain.setValueAtTime(0.1, v.t)
        g.gain.linearRampToValueAtTime(1, v.t + 1.3)
        g.gain.linearRampToValueAtTime(0.75, v.t + 2)
        g.gain.linearRampToValueAtTime(0.02, v.t + 2.9)
        // the chop of the propeller
        const [chop, depth] = lfo(v.c, 21, 0.32, g.gain)
        f.connect(g).connect(v.bus)
        const parts: [OscillatorType, number, number][] = [['sawtooth', 84, 0.3], ['sawtooth', 87.5, 0.26], ['square', 42, 0.2]]
        parts.forEach(([type, hz, vol], i) => {
          const o = v.c.createOscillator(), mix = v.c.createGain()
          o.type = type
          mix.gain.value = vol
          o.frequency.setValueAtTime(hz * 1.07, v.t)
          o.frequency.linearRampToValueAtTime(hz * 1.05, v.t + 1.1)
          o.frequency.linearRampToValueAtTime(hz * 0.9, v.t + 2.2)
          o.connect(mix).connect(f)
          o.start(v.t)
          finish(o, v.t + 2.95, i ? [o, mix] : [o, mix, f, g, depth])
        })
        chop.stop(v.t + 2.95)
      } else if (name === 'bomb' && !landed) {
        const v = gated(voice(NORMAL, 0.45, dist, 0.08), 0.45)
        if (!v) return
        const hz = 1500 + Math.random() * 500
        osc(v, 'sine', hz, hz * 0.42, 0, 0.4, 0.11, 0.05)
        osc(v, 'triangle', hz * 1.5, hz * 0.63, 0, 0.4, 0.03, 0.05)
      } else if (name === 'bomb') {
        // a small one, dry and close: there are seven of them
        const v = gated(voice(HIGH, 0.5, dist, 0.16), 0.5)
        if (!v) return
        const k = 0.9 + Math.random() * 0.25
        hiss(v, 'lowpass', 2600 * k, 140, 0, 0.3, 0.6, 0.7, 0.002)
        osc(v, 'sine', 125 * k, 40, 0, 0.28, 0.65, 0.003)
        hiss(v, 'bandpass', 2100, 900, 0.02, 0.1, 0.2, 2, 0.002) // plate
      } else if (name === 'sink' && !landed) {
        // it whistles too, but it tumbles as it goes
        const v = gated(voice(HIGH, 0.4, dist, 0.08), 0.4)
        if (!v) return
        for (let i = 0; i < 4; i++) osc(v, 'sine', 1250 - i * 190, 1050 - i * 190, i * 0.085, 0.08, 0.17, 0.015)
      } else if (name === 'sink') {
        // the clank, and a smaller one as it comes down from its hop
        const v = gated(voice(HIGH, 1.1, dist, 0.2), 1.1)
        if (!v) return
        for (const [at, vol] of [[0, 1], [0.35, 0.45]] as const) {
          hiss(v, 'bandpass', 3200, 1700, at, 0.05, 0.6 * vol, 1.5, 0.001)
          osc(v, 'triangle', 512, 498, at, 0.32, 0.4 * vol, 0.001)
          osc(v, 'sine', 1187, 1180, at, 0.42, 0.25 * vol, 0.001)
          osc(v, 'sine', 2290, 2280, at, 0.25, 0.13 * vol, 0.001)
          osc(v, 'sine', 170, 90, at, 0.12, 0.5 * vol, 0.002)
        }
      } else if (name === 'anvil' && !landed) {
        const v = gated(voice(HIGH, 0.4, dist, 0.08), 0.4)
        if (!v) return
        osc(v, 'sine', 1700, 480, 0, 0.36, 0.2, 0.05)
        hiss(v, 'bandpass', 2200, 700, 0, 0.36, 0.2, 5, 0.12)
      } else if (name === 'anvil') {
        // the clang: a struck bar's own uneven overtones. It is gone well before the piano, so that there is a silence
        const v = gated(voice(HIGH, 0.65, dist, 0.1), 0.65)
        if (!v) return
        for (const [hz, dur, vol] of [[622, 0.5, 0.42], [1715, 0.42, 0.34], [3360, 0.26, 0.2], [5550, 0.14, 0.1]] as const) osc(v, 'sine', hz, hz * 0.996, 0, dur, vol, 0.001)
        osc(v, 'sine', 110, 42, 0, 0.3, 0.9, 0.002)
        hiss(v, 'highpass', 4000, 4000, 0, 0.03, 0.5, 0.7, 0.001)
      } else if (name === 'piano') {
        // lower than the anvil's whistle: this is a bigger thing
        const v = gated(voice(HIGH, 0.45, dist, 0.1), 0.45)
        if (!v) return
        osc(v, 'sine', 1050, 260, 0, 0.41, 0.24, 0.06)
        hiss(v, 'bandpass', 1500, 400, 0, 0.41, 0.35, 4, 0.14)
      } else if (name === 'keys') {
        // the case goes, and the strings all speak at once: three notes that do not belong together
        const v = gated(voice(HIGH, 1.6, dist, 0.3), 1.6)
        if (!v) return
        for (const hz of [130.8, 185, 196]) {
          osc(v, 'triangle', hz, hz, 0, 1.5, 0.34, 0.003)
          osc(v, 'sine', hz * 2.003, hz * 2.003, 0, 1.1, 0.16, 0.003)
          osc(v, 'sawtooth', hz * 1.004, hz * 1.004, 0, 0.45, 0.07, 0.003)
        }
        osc(v, 'sine', 95, 34, 0, 0.4, 0.8, 0.003)
        hiss(v, 'lowpass', 1900, 160, 0, 0.35, 0.65, 0.7, 0.002)
        for (let i = 0; i < 4; i++) hiss(v, 'bandpass', 900 + Math.random() * 900, 500, 0.01 + Math.random() * 0.22, 0.05, 0.4, 2.5, 0.001) // boards
        for (let i = 0; i < 11; i++) { const hz = 1300 + Math.random() * 1500; osc(v, 'triangle', hz, hz * 0.9, 0.35 + Math.random() * 0.6, 0.035, 0.1, 0.001) } // keys on the ground
      } else if (name === 'shadow') {
        // something very large is on its way: a low swell of air
        const v = gated(voice(NORMAL, 0.8, dist, 0.2), 0.8)
        if (!v) return
        hiss(v, 'lowpass', 140, 420, 0, 0.75, 0.3, 0.8, 0.5)
        osc(v, 'sine', 70, 48, 0.1, 0.6, 0.18, 0.3)
      } else if (name === 'hand') {
        // the falling whistle: it drops a long way in pitch in the third of a second it has
        const v = gated(voice(HIGH, 0.45, dist, 0.1), 0.45)
        if (!v) return
        osc(v, 'sine', 1900, 420, 0, 0.36, 0.2, 0.05)
        osc(v, 'triangle', 2850, 640, 0, 0.36, 0.05, 0.05)
        hiss(v, 'bandpass', 2600, 700, 0, 0.36, 0.32, 5, 0.12)
      } else if (name === 'slam') {
        // the thud, with the wreck giving way under it
        const v = gated(voice(HIGH, 1.1, dist, 0.3), 1.1)
        if (!v) return
        osc(v, 'sine', 120, 30, 0, 0.5, 1, 0.002)
        osc(v, 'triangle', 62, 24, 0, 0.8, 0.6, 0.004, v.wet)
        hiss(v, 'lowpass', 1400, 90, 0, 0.45, 0.8, 0.7, 0.002)
        hiss(v, 'bandpass', 2300, 500, 0.01, 0.14, 0.45, 1.4, 0.002) // plate folding
        osc(v, 'triangle', 233, 140, 0.03, 0.2, 0.22, 0.002)
        osc(v, 'sine', 371, 250, 0.03, 0.16, 0.14, 0.002)
      } else if (name === 'lift') {
        // the hand comes away from what it flattened with a small squeak
        const v = gated(voice(NORMAL, 0.5, dist, 0.08), 0.5)
        if (!v) return
        osc(v, 'sine', 780, 1650, 0, 0.11, 0.16, 0.01)
        osc(v, 'triangle', 1560, 3300, 0, 0.11, 0.04, 0.01)
        osc(v, 'sine', 1250, 2100, 0.16, 0.07, 0.1, 0.008)
        hiss(v, 'lowpass', 500, 160, 0.05, 0.4, 0.12, 0.7, 0.15)
      }
    })
  },

  /** Own goal: four notes going down on a muted trombone, the last one long and unsteady. */
  trombone(): void {
    safe(() => {
      const v = gated(voice(HIGH, 1.9, 0, 0.18), 1.9)
      if (!v) return
      // the hand over the bell: each note opens a little and closes again
      const mute = v.c.createBiquadFilter()
      mute.type = 'lowpass'
      mute.Q.value = 3
      mute.connect(v.bus)
      const line: [number, number, number][] = [[233.1, 0, 0.28], [220, 0.3, 0.28], [207.7, 0.6, 0.28], [185, 0.9, 0.95]]
      line.forEach(([hz, at, dur], i) => {
        const t = v.t + at, last = i === line.length - 1
        mute.frequency.setValueAtTime(420, t)
        mute.frequency.linearRampToValueAtTime(1250, t + 0.09)
        mute.frequency.linearRampToValueAtTime(480, t + dur)
        const o = v.c.createOscillator(), g = v.c.createGain()
        o.type = 'sawtooth'
        o.frequency.setValueAtTime(hz, t)
        // held, unlike a struck note, and let go at the end
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(0.34, t + 0.04)
        g.gain.linearRampToValueAtTime(0.26, t + dur * 0.7)
        g.gain.linearRampToValueAtTime(0, t + dur)
        if (last) for (let k = 1; k <= 10; k++) o.frequency.linearRampToValueAtTime(hz * (1 - 0.006 * k) * (k % 2 ? 1.022 : 0.985), t + 0.15 + k * 0.08)
        o.connect(g).connect(mute)
        o.start(t)
        finish(o, t + dur + 0.03, last ? [o, g, mute] : [o, g])
      })
    })
  },

  /** Miles off: one cricket, in the quiet. Three chirps of a few quick pulses. */
  cricket(dist = 0): void {
    safe(() => {
      const v = gated(voice(HIGH, 1.7, Math.min(40, distance(dist)), 0.1), 1.7)
      if (!v) return
      for (const at of [0.05, 0.6, 1.15]) for (let i = 0; i < 4; i++) {
        osc(v, 'sine', 4350, 4250, at + i * 0.055, 0.045, 0.3, 0.008)
        osc(v, 'sine', 4720, 4660, at + i * 0.055, 0.04, 0.09, 0.008)
      }
    })
  },

  /** The finisher is over. `cut` stops everything it still has sounding; otherwise only its drone goes and the rest rings out. */
  hush(cut: boolean): void {
    safe(() => {
      const t = ctx ? ctx.currentTime : 0
      for (const g of gagSounds) if (cut || g.long) g.out.gain.setTargetAtTime(0, t, cut ? 0.02 : 0.08)
      gagSounds = cut ? [] : gagSounds.filter(g => !g.long)
    })
  },

  // tank ─────────────────────────────────────────────────────────────────────────────────────

  /** One engine burst; call once per drive step. */
  engine(): void {
    safe(() => {
      const now = performance.now()
      if (now - lastEngine < 120) return
      const v = voice(LOW, 0.4, 0, 0.05)
      if (!v) return
      lastEngine = now
      const { c, t } = v
      const lp = c.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 300
      const g = c.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.2, t + 0.05)
      g.gain.setValueAtTime(0.2, t + 0.2)
      g.gain.linearRampToValueAtTime(0, t + 0.35)
      lp.connect(g).connect(v.bus)
      const parts: [OscillatorType, number, number][] = [['sawtooth', 48, 1], ['square', 96, 0.4]]
      parts.forEach(([type, freq, level], i) => {
        const o = c.createOscillator()
        o.type = type
        // revs up a touch, then settles
        o.frequency.setValueAtTime(freq * 0.92, t)
        o.frequency.linearRampToValueAtTime(freq * 1.12, t + 0.12)
        o.frequency.linearRampToValueAtTime(freq, t + 0.35)
        const mix = c.createGain()
        mix.gain.value = level
        o.connect(mix).connect(lp)
        o.start(t)
        finish(o, t + 0.38, i === 0 ? [o, mix, lp, g] : [o, mix])
      })
    })
  },

  /** Turret servo tick for aim changes; safe to call every frame. */
  servo(): void {
    safe(() => {
      const now = performance.now()
      if (now - lastServo < 70) return
      const v = voice(LOW, 0.08, 0, 0)
      if (!v) return
      lastServo = now
      const bp = v.c.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 900
      bp.Q.value = 1.2
      bp.connect(v.bus)
      const g = osc(v, 'sawtooth', 160, 150, 0, 0.06, 0.03, 0.008, bp)
      window.setTimeout(() => { safe(() => g.disconnect()); safe(() => bp.disconnect()) }, 300)
    })
  },

  // ambience ─────────────────────────────────────────────────────────────────────────────────

  /** Wind bed for the current wind force (0..8). Any negative force stops it. */
  setWind(force: number): void {
    windForce = Number.isFinite(force) && force >= 0 ? Math.min(8, force) : -1
    applyWind()
  },

  /** Crackling while ground fires burn. */
  setFire(on: boolean): void {
    fireOn = on
    applyFire()
  },

  /** Stop the wind and fire beds (music is separate: see `music('off')`). */
  stopAmbient(): void {
    windForce = -1
    fireOn = false
    applyWind()
    applyFire()
  },

  // interface ────────────────────────────────────────────────────────────────────────────────

  click(): void { notes([['sine', 1200, 900, 0, 0.03, 0.08]], LOW, 0, 0.002) },
  error(): void { notes([['square', 180, 170, 0, 0.12, 0.1], ['square', 135, 128, 0.06, 0.1, 0.08]], NORMAL, 0) },
  /** A player is ready / the match is about to start. */
  ready(): void { notes([['sine', 784, 784, 0, 0.35, 0.16], ['sine', 1175, 1175, 0.09, 0.5, 0.14], ['sine', 2350, 2350, 0.09, 0.3, 0.03]], NORMAL, 0.15) },
  buy(): void { notes([['triangle', 660, 990, 0, 0.09, 0.22], ['triangle', 990, 1320, 0.08, 0.12, 0.18], ['sine', 2640, 2640, 0.08, 0.18, 0.04]]) },
  /** Countdown tick in the last seconds of a turn. */
  tick(): void { notes([['square', 880, 880, 0, 0.04, 0.07], ['sine', 1760, 1760, 0, 0.03, 0.04]], NORMAL, 0, 0.002) },
  /** Your turn. */
  turn(): void { notes([['triangle', 440, 440, 0, 0.12, 0.22], ['triangle', 660, 660, 0.11, 0.22, 0.22], ['sine', 1320, 1320, 0.11, 0.3, 0.05]], NORMAL, 0.12) },
  /** Rising fanfare. */
  win(): void {
    const list: Note[] = []
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      list.push(['triangle', f, f, i * 0.13, 0.26, 0.22], ['sine', f * 2, f * 2, i * 0.13, 0.2, 0.05])
    })
    // and the whole chord held at the top
    for (const f of [523.25, 659.25, 783.99, 1046.5]) list.push(['triangle', f, f, 0.56, 1.1, 0.13])
    list.push(['sine', 130.81, 130.81, 0.56, 1.1, 0.2])
    notes(list, HIGH, 0.3, 0.008)
  },
  /** Short falling minor phrase. */
  lose(): void {
    const list: Note[] = []
    ;[659.25, 523.25, 440, 329.63].forEach((f, i) => {
      const last = i === 3
      list.push(['triangle', f, last ? f * 0.97 : f, i * 0.2, last ? 0.9 : 0.3, 0.2])
    })
    list.push(['sine', 110, 104, 0.6, 0.9, 0.2], ['sine', 392, 380, 0.6, 0.9, 0.07])
    notes(list, HIGH, 0.3, 0.01)
  },

  // events ───────────────────────────────────────────────────────────────────────────────────

  /** An emote bubble pops up over a tank. */
  emote(): void {
    const now = performance.now()
    if (now - lastEmote < 250) return
    lastEmote = now
    cue('emote', LOW, 0.05)
  },
  /** A medal is announced. */
  medal(): void { cue('medal', NORMAL, 0.2) },
  /** A target on the range is hit. */
  targetHit(dist = 0): void {
    safe(() => {
      const v = voice(NORMAL, 0.5, dist, 0.2)
      if (!v) return
      for (const [type, f0, f1, at, dur, vol] of CUES.targetHit) osc(v, type, f0, f1, at, dur, vol, 0.002)
    })
  },
  /**
   * Lightning warning. Call with the marked strike (or none) whenever the match is seen again;
   * it sounds once when a new mark appears: two short pips and a rising crackle of static.
   */
  boltWarning(mark: { x: number; z: number } | null | undefined): void {
    const fresh = boltCue(lastBolt, mark)
    lastBolt = mark ? { x: mark.x, z: mark.z } : null
    if (!fresh) return
    safe(() => {
      const v = voice(NORMAL, 0.8, 0, 0.15)
      if (!v) return
      osc(v, 'square', 740, 740, 0, 0.08, 0.06, 0.003)
      osc(v, 'square', 740, 740, 0.14, 0.08, 0.06, 0.003)
      hiss(v, 'highpass', 2500, 6000, 0.24, 0.5, 0.07, 0.7, 0.2) // static building
      osc(v, 'sawtooth', 90, 180, 0.24, 0.5, 0.05, 0.2) // and a hum rising under it
      for (let i = 0; i < 4; i++) hiss(v, 'highpass', 4000, 4000, 0.3 + Math.random() * 0.4, 0.012, 0.1, 0.7, 0.001)
    })
  },
  /**
   * Supply crates. Call with a name for the round and the crates lying about whenever the match is
   * seen again; each new one lands with a wooden thump. `far` tells how far away a spot is heard.
   */
  crates(round: string, list: readonly { id: number; x: number; y: number; z: number }[], far: (x: number, y: number, z: number) => number): void {
    const now = { round, list: list.map(c => ({ id: c.id, x: c.x, y: c.y, z: c.z })) }
    const fresh = crateCue(lastCrates, now)
    lastCrates = now
    for (const c of fresh.slice(0, 2)) {
      safe(() => {
        const v = voice(NORMAL, 0.7, far(c.x, c.y, c.z), 0.15)
        if (!v) return
        osc(v, 'sine', 150, 62, 0, 0.16, 0.5, 0.002) // the box hits
        hiss(v, 'bandpass', 900, 420, 0, 0.07, 0.4, 2, 0.001) // planks
        osc(v, 'triangle', 210, 120, 0.17, 0.08, 0.2, 0.002) // it rocks once
        hiss(v, 'bandpass', 700, 380, 0.17, 0.05, 0.2, 2, 0.001)
        for (let i = 0; i < 3; i++) osc(v, 'square', 1900 + i * 340, 1700 + i * 300, 0.03 + i * 0.045, 0.03, 0.025, 0.001) // the load rattles
      })
    }
  },
  /**
   * Capture the crate. Call with a name for the round and the prize (or none) whenever the match
   * is seen again; it sounds when somebody picks the prize up, and when one is brought home.
   */
  prize(round: string, prize: { x: number; z: number; holder: string | null } | null | undefined): void {
    const now = prize ? { round, x: prize.x, z: prize.z, holder: prize.holder } : null
    const what = prizeCue(lastPrize, now)
    lastPrize = now
    if (what === 'taken') cue('prizeTaken')
    else if (what === 'home') cue('prizeHome', HIGH, 0.25)
  },
  /**
   * A tournament's draw, each time it is fetched: sounds when your match is ready, and more
   * quietly when the draw moves on.
   */
  cup(code: string, state: CupState): void {
    const what = cupCue(lastCup && lastCup.code === code ? lastCup.state : null, state)
    lastCup = { code, state }
    if (what === 'ready') cue('cupReady', HIGH, 0.2)
    else if (what === 'advance') cue('cupAdvance', NORMAL, 0.08)
  },

  // music ────────────────────────────────────────────────────────────────────────────────────

  /** Ambient pad: full in the menu, ducked under a battle, or faded out. */
  music(mode: MusicMode): void {
    musicMode = mode
    applyMusic()
  },
  /** The sky changed (an index into MOODS): cross over to the track that goes with it. */
  mood(index: number): void {
    const next = trackForMood(index)
    if (next === track) return
    track = next
    applyMusic()
  },
  isMusicOn: (): boolean => musicOn,
  setMusicOn(on: boolean): void {
    musicOn = on
    save(KEY_MUSIC, on ? '1' : '0')
    applyMusic()
  },

  // settings ─────────────────────────────────────────────────────────────────────────────────

  isMuted: (): boolean => muted,
  setMuted(m: boolean): void {
    muted = m
    save(KEY_MUTED, m ? '1' : '0')
    safe(() => { if (ctx && master) master.gain.setTargetAtTime(m ? 0 : volume, ctx.currentTime, 0.02) })
    sync()
  },
  getVolume: (): number => volume,
  /** Master volume, 0..1. */
  setVolume(v: number): void {
    volume = clamp(v, 0, 1)
    save(KEY_VOLUME, String(volume))
    safe(() => { if (ctx && master && !muted) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.02) })
  },
}

// browsers only let sound start after a tap or key press; take the first one
// (the loops start by themselves once the context reports that it runs)
for (const type of ['pointerdown', 'keydown'] as const) {
  window.addEventListener(type, () => { if (live()) sync() }, { once: true })
}
