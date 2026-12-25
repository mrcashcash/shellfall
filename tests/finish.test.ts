import { beforeEach, describe, expect, it } from 'vitest'
import { ELEV_MAX, GRAVITY, MAX_SPEED, POWER_MIN } from '../src/shared/constants'
import { FINISHERS, FINISH_LEAD, FINISH_SECS, isFinisher } from '../src/shared/finish'
import { SYSTEM, apply, botFinisher, createMatch, finishFor, funOn, type Effect, type Match } from '../src/shared/match'
import { muzzle } from '../src/shared/sim'
import { flatTerrain } from '../src/shared/terrain'
import type { Aim, SimEvent, Tank } from '../src/shared/types'
import { tank } from './helpers'

const T0 = 1_000_000

/** A lobby with a host `a` and a guest `b`. */
function lobby(...ids: string[]): Match {
  const m = createMatch('ABCDE', 123)
  for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  return m
}

describe('finishers and the funny moments setting', () => {
  let m: Match
  beforeEach(() => { m = lobby('a', 'b') })

  it('knows its three finishers and nothing else', () => {
    expect(FINISHERS).toEqual(['hand', 'strike', 'piano'])
    for (const junk of [undefined, null, 7, {}, 'none', 'HAND', 'x'.repeat(5000)]) expect(isFinisher(junk)).toBe(false)
    expect(isFinisher('piano')).toBe(true)
  })
  it('gives a finisher three seconds, starting a moment after the knock-out', () => {
    expect(FINISH_SECS).toBe(3)
    expect(FINISH_LEAD).toBe(0.4)
  })
  it('has funny moments on unless the host turned them off', () => {
    expect(funOn(m.config)).toBe(true)
    apply(m, 'a', { a: 'config', config: { fun: false } }, 0)
    expect(funOn(m.config)).toBe(false)
    apply(m, 'a', { a: 'config', config: { fun: 'yes' as never } }, 0)   // not a yes/no: ignored
    expect(funOn(m.config)).toBe(false)
  })
  it('lets only the host change it, and only in the lobby', () => {
    apply(m, 'b', { a: 'config', config: { fun: false } }, 0)
    expect(funOn(m.config)).toBe(true)
    apply(m, 'a', { a: 'start' }, T0)
    apply(m, 'a', { a: 'config', config: { fun: false } }, T0)
    expect(funOn(m.config)).toBe(true)
  })
})

type ShotFx = Extract<Effect, { e: 'shot' }>
type Death = Extract<SimEvent, { k: 'death' }>
/** A Slug from `a` at half power, which lands `landing()` along x. */
const atB: Aim = { weapon: 'slug', power: 50, elevation: 45, heading: 0 }
const tk = (m: Match, id: string): Tank => m.world!.tanks.find(t => t.id === id)!
const place = (m: Match, id: string, x: number, z = 0) => { tk(m, id).pos = { x, y: 10, z } }
/** where the Slug comes down on the flat ground, with `a` at the middle */
function landing(m: Match): number {
  const a = tk(m, 'a')
  a.heading = 0; a.elevation = 45
  const mz = muzzle(a), v = 0.5 * MAX_SPEED * Math.SQRT1_2
  return mz.x + v * ((v + Math.sqrt(v * v + 2 * GRAVITY * (mz.y - 10))) / GRAVITY)
}
/**
 * Three players on flat calm ground, `a` to fire: `b` stands with one point of hull where the Slug lands, and `c` is far
 * away, so knocking `b` out does not end the round.
 */
function matchA(): Match {
  const m = createMatch('ABCDE', 123)
  for (const id of ['a', 'b', 'c']) apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase() }, T0)
  for (const p of m.players) p.body = 0
  apply(m, 'a', { a: 'start' }, T0)
  const w = m.world!
  w.terrain = flatTerrain(10); w.structs = []; w.wind = { x: 0, y: 0, z: 0 }
  m.nextWind = undefined; m.fires = []; m.crates = []
  for (const t of w.tanks) { t.chutes = 0; t.shield = 0 }
  place(m, 'a', 0); place(m, 'b', landing(m)); place(m, 'c', -150, 150)
  tk(m, 'b').hp = 1
  m.turn = m.order.indexOf('a')
  return m
}
const fire = (m: Match, extra: object = {}, now = 1000): Effect[] => apply(m, 'a', { a: 'fire', aim: atB, ...extra } as never, now)
const shotIn = (fx: Effect[]): ShotFx => fx.find(e => e.e === 'shot') as ShotFx
const shotOf = (extra: object, m = matchA()): ShotFx => shotIn(fire(m, extra))
const deaths = (events: readonly SimEvent[]): Death[] => events.filter(e => e.k === 'death') as Death[]
const deathTime = (events: readonly SimEvent[], id: string): number => deaths(events).find(e => e.tank === id)!.t
const death = (tankId: string, by: string, t: number): SimEvent => ({ k: 'death', t, tank: tankId, by })
/** everything a finisher must leave alone */
const pick = (m: Match) => ({
  rng: m.rngState, phase: m.phase, round: m.round, turn: m.turn,
  players: m.players.map(p => [p.id, p.money, p.score, p.kills, p.stats, p.outBy]),
  tanks: m.world!.tanks.map(t => [t.id, t.hp, t.alive, t.pos, t.shield]),
  terrain: Array.from(m.world!.terrain.h as ArrayLike<number>).reduce((s, v) => s + v, 0),
})

describe('a shot that earns a finisher', () => {
  it('gives the armed finisher to a shot that knocks out an enemy', () => {
    const m = matchA()
    const shot = shotIn(fire(m, { finish: 'hand' }))
    expect(deaths(shot.events).map(e => e.tank)).toEqual(['b'])
    expect(shot.finish).toEqual({ kind: 'hand', tank: 'b', t: deathTime(shot.events, 'b') })
  })
  it('adds three seconds to that shot and to nothing else', () => {
    const plain = shotOf({}).duration
    const m2 = matchA()
    const armed = shotIn(fire(m2, { finish: 'hand' })).duration
    expect(armed - plain).toBeCloseTo(3, 3)
    expect(m2.turnEndsAt).toBe(1000 + Math.round(armed * 1000))
    // armed, but the shot knocks nobody out: the clock is the plain one
    const miss = matchA(), missArmed = matchA()
    place(miss, 'b', 150, 150); place(missArmed, 'b', 150, 150)
    expect(shotIn(fire(missArmed, { finish: 'hand' })).duration).toBe(shotIn(fire(miss)).duration)
  })
  it('adds the three seconds on top of the room a round-ending shot is given', () => {
    const end = (extra: object) => { const m = matchA(); tk(m, 'c').alive = false; return shotIn(fire(m, extra)) }
    const plain = end({}), armed = end({ finish: 'piano' })
    expect(plain.final).toBe(true)
    expect(armed.final).toBe(true)
    expect(armed.finish?.tank).toBe('b')
    expect(armed.duration - plain.duration).toBeCloseTo(3, 3)
  })
  it.each([
    ['nothing armed', { finish: undefined }],
    ['a number armed', { finish: 7 }], ['an object armed', { finish: {} }], ['a very long name armed', { finish: 'x'.repeat(5000) }],
    ['null armed', { finish: null }], ['the word none armed', { finish: 'none' }],
  ])('gives none with %s, and fires the shot all the same', (_n, extra) => {
    const plain = shotOf({}), shot = shotOf(extra)
    expect(shot.finish).toBeUndefined()
    expect('finish' in shot).toBe(false)
    expect(shot.duration).toBe(plain.duration)
    expect(deaths(shot.events).map(e => e.tank)).toEqual(['b'])
  })
  it('gives none when the knocked-out tank is a team-mate', () => {
    const m = matchA()
    m.config.teams = true
    const side: Record<string, 0 | 1> = { a: 0, b: 0, c: 1 }
    for (const p of m.players) p.team = side[p.id]
    const shot = shotIn(fire(m, { finish: 'hand' }))
    expect(deaths(shot.events).map(e => e.tank)).toEqual(['b'])
    expect(shot.finish).toBeUndefined()
  })
  it('gives none when the knocked-out tank is a decoy', () => {
    const m = matchA()
    m.world!.tanks.push({ ...tank('decoy:c', tk(m, 'b').pos.x, 0), decoy: 'c', hp: 1 })
    place(m, 'b', 150, 150)
    const shot = shotIn(fire(m, { finish: 'hand' }))
    expect(deaths(shot.events).map(e => e.tank)).toEqual(['decoy:c'])
    expect(shot.finish).toBeUndefined()
  })
  it('gives none when the knocked-out tank is a range target', () => {
    const m = matchA()
    m.world!.tanks.push({ ...tank('target:1', tk(m, 'b').pos.x, 0), target: true, hp: 1 })
    place(m, 'b', 150, 150)
    const shot = shotIn(fire(m, { finish: 'hand' }))
    expect(deaths(shot.events).map(e => e.tank)).toEqual(['target:1'])
    expect(shot.finish).toBeUndefined()
  })
  it('gives none when the knocked-out tank is the shooter', () => {
    const m = matchA()
    place(m, 'b', 150, 150)
    tk(m, 'a').hp = 1
    const shot = shotIn(apply(m, 'a', { a: 'fire', aim: { weapon: 'slug', power: POWER_MIN, elevation: ELEV_MAX, heading: 0 }, finish: 'hand' }, 1000))
    expect(deaths(shot.events).map(e => [e.tank, e.by])).toEqual([['a', 'a']])
    expect(shot.finish).toBeUndefined()
  })
  it('gives none when the room is in Serious mode', () => {
    const m = matchA()
    m.config.fun = false
    const shot = shotIn(fire(m, { finish: 'hand' }))
    expect(deaths(shot.events).map(e => e.tank)).toEqual(['b'])
    expect(shot.finish).toBeUndefined()
    expect(shot.duration).toBe(shotOf({}).duration)
  })
  it('plays on the last enemy to die when a shot knocks out two', () => {
    const m = matchA()
    place(m, 'c', tk(m, 'b').pos.x + 3, 0)
    tk(m, 'c').hp = 1
    const shot = shotIn(fire(m, { finish: 'strike' }))
    const out = deaths(shot.events)
    expect(out.map(e => e.tank).sort()).toEqual(['b', 'c'])
    const last = out[out.length - 1]
    expect(shot.finish).toEqual({ kind: 'strike', tank: last.tank, t: last.t })
    // and by the rule itself, whatever order a real shell would give
    expect(finishFor(m, 'a', [death('c', 'a', 1.2), death('b', 'a', 2.6)], 'strike')).toEqual({ kind: 'strike', tank: 'b', t: 2.6 })
    expect(finishFor(m, 'a', [death('b', 'a', 1.2), death('c', 'a', 2.6)], 'strike')).toEqual({ kind: 'strike', tank: 'c', t: 2.6 })
  })
  it('still plays on the enemy when the same shot also knocks out the shooter', () => {
    const m = matchA()
    expect(finishFor(m, 'a', [death('b', 'a', 1.2), death('a', 'a', 1.9)], 'piano')).toEqual({ kind: 'piano', tank: 'b', t: 1.2 })
    expect(finishFor(m, 'a', [death('a', 'a', 0.4), death('b', 'a', 1.2)], 'piano')).toEqual({ kind: 'piano', tank: 'b', t: 1.2 })
    // and with a real shell: `a` fires straight up beside `b`, both on their last point of hull
    const near = matchA()
    place(near, 'b', 4)
    tk(near, 'a').hp = 1
    const shot = shotIn(apply(near, 'a', { a: 'fire', aim: { weapon: 'slug', power: POWER_MIN, elevation: ELEV_MAX, heading: 0 }, finish: 'piano' }, 1000))
    expect(deaths(shot.events).map(e => [e.tank, e.by]).sort()).toEqual([['a', 'a'], ['b', 'a']])
    expect(shot.finish).toEqual({ kind: 'piano', tank: 'b', t: deathTime(shot.events, 'b') })
  })
  it('gives none for a knock-out by a mine or by fire', () => {
    // somebody else's doing inside this shot's events is not the shooter's knock-out
    const m = matchA()
    expect(finishFor(m, 'a', [death('b', 'c', 1.2)], 'hand')).toBeUndefined()
    expect(finishFor(m, 'a', [], 'hand')).toBeUndefined()
    // a mine of the shooter's own that goes off when the turn changes: its effect carries no finisher
    const m2 = matchA()
    place(m2, 'b', 150, 150)
    m2.mines = [{ id: 1, x: 150, z: 150, by: 'a' }]
    const fx = [...fire(m2, { finish: 'hand' }), ...apply(m2, SYSTEM, { a: 'resolved' }, 9000)]
    const burn = fx.find(e => e.e === 'burn') as Extract<Effect, { e: 'burn' }>
    expect(deaths(burn.events).map(e => e.tank)).toEqual(['b'])
    expect(fx.some(e => 'finish' in e)).toBe(false)
  })
  it('leaves the dice, money and scores exactly as an unarmed shot would', () => {
    const a = matchA(), b = matchA()
    fire(a); fire(b, { finish: 'strike' })
    expect(pick(b)).toEqual(pick(a))
    apply(a, SYSTEM, { a: 'resolved' }, 9000); apply(b, SYSTEM, { a: 'resolved' }, 9000)
    expect(pick(b)).toEqual(pick(a))
  })
})

describe('the finisher a bot arms', () => {
  it('is a different one each shot, all three over three shots, and reads no dice', () => {
    const m = matchA()
    const dice = m.rngState
    const picked: string[] = []
    for (let shots = 0; shots < 6; shots++) {
      tk(m, 'a').shots = shots
      const whole = JSON.stringify(m)
      picked.push(botFinisher(m, 'a'))
      // asking changes nothing in the match
      expect(JSON.stringify(m)).toBe(whole)
    }
    expect([...picked.slice(0, 3)].sort()).toEqual([...FINISHERS].sort())
    expect(picked.slice(3)).toEqual(picked.slice(0, 3))
    for (let i = 1; i < picked.length; i++) expect(picked[i]).not.toBe(picked[i - 1])
    expect(m.rngState).toBe(dice)
  })
  it('follows the shots as the rules count them, and starts somewhere else each round', () => {
    const m = matchA()
    place(m, 'b', 150, 150)
    const first = botFinisher(m, 'a')
    fire(m)
    expect(tk(m, 'a').shots).toBe(1)
    expect(botFinisher(m, 'a')).not.toBe(first)
    const next = matchA()
    next.round = 1
    expect(botFinisher(next, 'a')).not.toBe(first)
    for (const k of [first, botFinisher(next, 'a')]) expect(isFinisher(k)).toBe(true)
    // a bot with no tank still names one
    expect(isFinisher(botFinisher(m, 'nobody'))).toBe(true)
  })
})
