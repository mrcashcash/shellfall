import { clearSky } from '../src/shared/sky'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// every call the room makes to the rules is written down here, so the proof below needs nothing from the room itself
const calls = vi.hoisted(() => ({ list: [] as { by: string; action: unknown; now: number; rejected: boolean }[] }))
vi.mock('../src/shared/match', async original => {
  const real = await original<typeof import('../src/shared/match')>()
  return {
    ...real,
    apply: (m: Parameters<typeof real.apply>[0], by: string, action: Parameters<typeof real.apply>[2], now: number) => {
      const copy = structuredClone(action)
      const fx = real.apply(m, by, action, now)
      calls.list.push({ by, action: copy, now, rejected: fx.some(e => e.e === 'reject') })
      return fx
    },
  }
})

import { createMatch, currentPlayerId, type Action, type Effect, type Match } from '../src/shared/match'
import type { Finish, FinisherId } from '../src/shared/finish'
import type { ServerMsg } from '../src/shared/protocol'
import { MAX_MATCH_REPLAYS, MAX_MATCH_REPLAY_CHARS, RULES_VERSION, admitReplay, matchFingerprint, packMatchReplay, record, runMatchReplay, type MatchReplay, type Recording } from '../src/shared/replay'
import { encodeMap } from '../src/shared/custommap'
import { GRID } from '../src/shared/constants'
import { RoomCore, type Saved } from '../src/server/core'

let core: RoomCore
let now: number
let alarm: number | null
let saved: Saved | null | undefined
/** every shot the room sent out to its players */
let shots: Extract<Effect, { e: 'shot' }>[]

function room(seed = 4242): void {
  now = 1_700_000_000_000; alarm = null; calls.list = []; shots = []
  core = new RoomCore({
    send: (_to: string, _msg: ServerMsg) => {}, broadcast: msg => { if (msg.t === 'fx' && msg.effect.e === 'shot') shots.push(msg.effect) },
    setAlarm: at => { alarm = at }, save: s => { saved = s },
  }, { match: createMatch('ABCDE', seed), emptySince: now })
}
const say = (id: string, action: Action) => core.receive(id, JSON.stringify({ t: 'act', action }), now)

/** Ann watches three hard bots play; her own turns lapse on the clock. */
function botMatch(rounds = 3): void {
  core.hello(ANN_IN_BOT_MATCH, 'Ann', now)
  say(ANN_IN_BOT_MATCH, { a: 'config', config: { rounds, turnSecs: 15 } })
  for (let i = 0; i < 3; i++) say(ANN_IN_BOT_MATCH, { a: 'addBot', skill: 3 })
  say(ANN_IN_BOT_MATCH, { a: 'start' })
  for (let guard = 0; guard < 4000 && core.match.phase !== 'over'; guard++) {
    if (core.match.phase === 'shop') { now += 700; say(ANN_IN_BOT_MATCH, { a: 'buy', item: 'heavy' }); say(ANN_IN_BOT_MATCH, { a: 'ready' }) }
    else { now = alarm!; core.alarm(now) }
  }
  expect(core.match.phase).toBe('over')
}

const ANN_IN_BOT_MATCH = 'a1b2c3d4e5f60718'
const text = (m: Match) => JSON.stringify(m)
// the rules themselves, not the note-taking copy above
const { apply } = await vi.importActual<typeof import('../src/shared/match')>('../src/shared/match')

beforeEach(() => room())

const ANN = 'a1b2c3d4e5f60718', BOB = '0f1e2d3c4b5a6978'

/** The live match as the stored replay must reproduce it: the room's code and the players' ids are stand-ins there, and the
 * four fields named here are left out because they are about the room and its watchers, not about how the match plays. */
// the same fields in the same order whatever order they were set in: a rematch sets some of them early
const sorted = (_k: string, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)
function publicForm(m: Match, ids: string[]): string {
  let s = JSON.stringify({ ...m, code: '', held: undefined, allow: undefined, picks: undefined, watchers: undefined }, sorted)
  ids.forEach((id, i) => { s = s.replaceAll(id, `p${i + 1}`) })
  return s
}
const replayed = (r: MatchReplay): string => {
  const run = runMatchReplay(r)
  if (!run.ok) throw new Error(`replay refused: ${run.why}`)
  return JSON.stringify({ ...run.match, code: '', held: undefined, allow: undefined, picks: undefined, watchers: undefined }, sorted)
}
function keep(id: string): MatchReplay {
  const got = core.matchReplayText(id)
  if (!('text' in got)) throw new Error(JSON.stringify(got))
  return JSON.parse(got.text) as MatchReplay
}

/** Two people play it out: they aim, drive, shop, use gear, and one of them drops for a moment. */
function humanMatch(opts: { rounds?: number; junk?: boolean; /** Ann has an account, so the match opens in the supply stop */ member?: boolean; /** what both have armed beside Fire */ finish?: FinisherId } = {}): void {
  core.hello(ANN, 'Ann', now, opts.member ? 0 : undefined)
  core.hello(BOB, 'Bob', now)
  say(ANN, { a: 'config', config: { rounds: opts.rounds ?? 2, turnSecs: 30, cash: 4000 } })
  say(ANN, { a: 'start' })
  if (opts.member) {
    // before the first round each picks another tank, and Ann thinks better of a purchase
    expect([core.match.phase, core.match.round, core.match.world]).toEqual(['shop', 0, null])
    say(ANN, { a: 'setup', body: 1, paint: 0 })
    say(BOB, { a: 'setup', body: 2 })
    say(ANN, { a: 'buy', item: 'armour' })
    say(ANN, { a: 'buy', item: 'heavy' })
    say(ANN, { a: 'undo' })
  }
  let turns = 0, dropped = false
  for (let guard = 0; guard < 3000 && core.match.phase !== 'over'; guard++) {
    const m = core.match
    now += 400
    if (m.phase === 'shop') {
      for (const id of [ANN, BOB]) { for (const item of ['fuel', 'teleport', 'decoy', 'mine', 'heavy'] as const) say(id, { a: 'buy', item }); now += 300; say(id, { a: 'ready' }) }
    } else if (m.phase === 'resolving') { now = alarm!; core.alarm(now) }
    else {
      const me = currentPlayerId(m)!, tank = m.world!.tanks.find(t => t.id === me)!, foe = m.world!.tanks.find(t => t.id !== me && t.alive && !t.decoy)!
      const heading = Math.atan2(foe.pos.z - tank.pos.z, foe.pos.x - tank.pos.x), n = turns++
      const p = m.players.find(k => k.id === me)!
      // three previews, of which only the last matters
      for (const power of [20, 35, 30 + ((n * 17) % 60)]) { now += 120; say(me, { a: 'aim', aim: { heading, elevation: 45, power, weapon: 'slug' } }) }
      if (opts.junk) core.receive(me, JSON.stringify({ t: 'act', action: { a: 'drive', dx: 0.4, dz: 0.3, note: 'KILROY WAS HERE' } }), now)
      say(me, { a: 'drive', dx: Math.cos(heading), dz: Math.sin(heading) })
      if (p.items.mine > 0) say(me, { a: 'use', item: 'mine' })
      if (p.items.decoy > 0) say(me, { a: 'use', item: 'decoy', x: tank.pos.x + 9, z: tank.pos.z + 4 })
      if (p.items.teleport > 0 && n % 3 === 0) say(me, { a: 'use', item: 'teleport', x: (n * 7) % 40 - 20, z: (n * 11) % 40 - 20 })
      if (n === 5 && !dropped) { dropped = true; core.close(me, now); now += 3000; core.hello(me, 'Back', now) }
      // something that is refused, and so must leave no trace
      say(me === ANN ? BOB : ANN, { a: 'fire', aim: { heading, elevation: 45, power: 50, weapon: 'slug' } })
      const mine = n % 9 === 8
      now += 500
      if (currentPlayerId(core.match) === me && core.match.phase === 'playing') {
        if (n % 7 === 6) { now = alarm!; core.alarm(now) } // lets the clock run out
        else say(me, { a: 'fire', aim: mine ? { heading, elevation: 89, power: 8, weapon: 'slug' } : { heading, elevation: 45, power: 30 + ((n * 17) % 60), weapon: n % 4 === 1 && p.ammo.heavy > 0 ? 'heavy' : 'slug' }, ...(opts.finish ? { finish: opts.finish } : {}) })
      }
    }
  }
  expect(core.match.phase).toBe('over')
}

describe('the rules are deterministic', () => {
  it('a whole bot match, applied again to a fresh match with the same seed, ends in exactly the same state', () => {
    botMatch()
    const log = [...calls.list], again = createMatch('ABCDE', 4242)
    expect(log.length).toBeGreaterThan(40)
    for (const c of log) if (!c.rejected) expect(apply(again, c.by, c.action as Action, c.now).some(e => e.e === 'reject')).toBe(false)
    // every field of the match, with nothing left out
    expect(text(again)).toBe(text(core.match))
  })
  it('a different seed gives a different match, so the comparison means something', () => {
    botMatch()
    const log = [...calls.list], other = createMatch('ABCDE', 4243)
    for (const c of log) if (!c.rejected) apply(other, c.by, c.action as Action, c.now)
    expect(text(other)).not.toBe(text(core.match))
  })
  it('the same holds for a match two people play, with driving, gear, a drop and refused actions in it', () => {
    humanMatch()
    const log = [...calls.list], again = createMatch('ABCDE', 4242)
    expect(log.some(c => c.rejected)).toBe(true)
    for (const kind of ['drive', 'use', 'buy', 'connected', 'timeout', 'fire', 'aim']) expect(log.some(c => !c.rejected && (c.action as Action).a === kind), kind).toBe(true)
    for (const c of log) if (!c.rejected) apply(again, c.by, c.action as Action, c.now)
    expect(text(again)).toBe(text(core.match))
  })
  // A tripwire for anyone who changes the rules: recorded matches made before the change would no longer play out the same.
  it('plays a fixed script to a known end; if this fails the rules have changed: raise RULES_VERSION and note the new number here', () => {
    // up to 7 the mark took no account of what the players held; from 8 it does, so the older numbers are kept only as a
    // record of when the rules moved and cannot be made again by this script
    const KNOWN: Record<number, number> = { 1: 2803106081, 2: 2803106081, 3: 2803106081, 4: 3479710741, 5: 4194088278, 6: 4194088278, 7: 3479710741, 8: 1315878256, 9: 1315878256, 10: 1315878256, 11: 1315878256, 12: 1315878256, 13: 1315878256, 14: 3844288075 }
    const m = createMatch('GOLDN', 20261224)
    let at = 1_000_000
    apply(m, '@room', { a: 'join', id: 'x', name: 'X' }, at)
    apply(m, '@room', { a: 'join', id: 'y', name: 'Y' }, at)
    apply(m, 'x', { a: 'addBot', skill: 2 }, at)
    apply(m, 'x', { a: 'config', config: { rounds: 2, map: 'islands' } }, at)
    apply(m, 'x', { a: 'start' }, at)
    for (let n = 0; n < 400 && m.phase !== 'over'; n++) {
      at += 1000
      if (m.phase === 'shop') { for (const id of ['x', 'y']) { apply(m, id, { a: 'buy', item: 'scatter' }, at); apply(m, id, { a: 'ready' }, at) } }
      else if (m.phase === 'resolving') apply(m, '@room', { a: 'timeout' }, at)
      else {
        const me = m.order[m.turn], weapon = n % 5 === 2 && m.players.find(p => p.id === me)!.ammo.scatter > 0 ? 'scatter' : n % 5 === 4 && m.players.find(p => p.id === me)!.ammo.heavy > 0 ? 'heavy' : 'slug'
        apply(m, me, { a: 'fire', aim: n % 6 === 5 ? { heading: 0, elevation: 89, power: 8, weapon: 'slug' } : { heading: (n * 0.7) % 6.28, elevation: 30 + (n % 40), power: 25 + ((n * 13) % 70), weapon } }, at)
      }
    }
    expect(m.phase).toBe('over')
    expect(matchFingerprint(m)).toBe(KNOWN[RULES_VERSION])
  })
})

describe('a whole match kept as a replay', () => {
  it('is the lobby as it stood at the start and the actions since; run again it gives the same match', () => {
    botMatch()
    const r = keep(ANN_IN_BOT_MATCH)
    expect(r.kind).toBe('match')
    expect(r.rules).toBe(RULES_VERSION)
    expect(r.setup.phase).toBe('lobby')
    expect(r.setup.world).toBeNull()
    expect(r.steps[0][1]).toEqual({ a: 'start' })
    expect(replayed(r)).toBe(publicForm(core.match, [ANN_IN_BOT_MATCH]))
  })
  it('does the same for a match two people played', () => {
    humanMatch()
    const r = keep(BOB)
    expect(replayed(r)).toBe(publicForm(core.match, [ANN, BOB]))
    // an aim preview is kept only where it was the last word before something else: never before another, never before the shot
    const kinds = r.steps.map(s => s[1].a)
    expect(kinds.includes('aim')).toBe(true)
    expect(kinds.some((k, i) => k === 'aim' && (kinds[i + 1] === 'aim' || kinds[i + 1] === 'fire') && r.steps[i][0] === r.steps[i + 1][0])).toBe(false)
    expect(calls.list.filter(c => (c.action as Action).a === 'aim').length).toBeGreaterThan(kinds.filter(k => k === 'aim').length * 2)
  })
  it('does the same for a match that opened in the supply stop before its first round', () => {
    humanMatch({ member: true })
    const r = keep(BOB)
    expect(replayed(r)).toBe(publicForm(core.match, [ANN, BOB]).replace('"bank":0,', '').replace('"stake":4000,', ''))
    // what Ann's account holds is not in the record; that she has one is, or her buying could not be run again
    expect(r.setup.players.map(p => [p.bank, p.member])).toEqual([[undefined, true], [undefined, undefined]])
    const kinds = r.steps.map(s => s[1].a)
    // the tanks chosen and the buying done before the first round are part of the record, and the round begins after them
    expect(kinds.slice(0, 6)).toEqual(['start', 'setup', 'setup', 'buy', 'buy', 'undo'])
    const run = runMatchReplay(r)
    expect(run.ok && run.rounds[0]).toBeGreaterThan(5)
    expect(core.match.players.map(p => p.body)).toEqual([1, 2])
    expect(core.match.players[0].upgrades?.armour).toBe(1)
  })
  it('names nobody: no room code, no real ids, and nothing a browser slipped into an action', () => {
    core.hello(ANN, 'Ann', now)
    core.hello(BOB, 'fuckface', now)
    say(ANN, { a: 'config', config: { rounds: 1 } })
    say(ANN, { a: 'start' })
    const me = currentPlayerId(core.match)!
    core.receive(me, JSON.stringify({ t: 'act', action: { a: 'drive', dx: 0.4, dz: 0.3, note: 'KILROY WAS HERE' } }), now)
    core.receive(me, JSON.stringify({ t: 'act', action: { a: 'fire', aim: { heading: 0, elevation: 89, power: 8, weapon: 'slug', memo: 'KILROY' }, extra: 'KILROY' } }), now)
    for (let i = 0; i < 400 && core.match.phase !== 'over'; i++) {
      if (core.match.phase === 'playing') { now += 500; say(currentPlayerId(core.match)!, { a: 'fire', aim: { heading: 1, elevation: 89, power: 8, weapon: 'slug' } }) }
      else { now = alarm!; core.alarm(now) }
    }
    expect(core.match.phase).toBe('over')
    core.close(ANN, now)
    const got = core.matchReplayText(BOB)
    const packed = 'text' in got ? got.text : ''
    expect(packed.length).toBeGreaterThan(100)
    for (const secret of ['ABCDE', ANN, BOB, 'KILROY', 'fuckface']) expect(packed.includes(secret), secret).toBe(false)
    expect((JSON.parse(packed) as MatchReplay).setup.players.map(p => [p.id, p.name])).toEqual([['p1', 'Ann'], ['p2', 'A player']])
    // the sky seen in the room is the sky seen in the replay
    const code = (JSON.parse(packed) as MatchReplay).setup.code
    for (const round of [0, 1, 5]) expect(clearSky(code, round)).toBe(clearSky('ABCDE', round))
  })
  it('re-runs a match with an armed knock-out to the same fingerprint, finisher included', () => {
    humanMatch({ finish: 'hand' })
    const live = shots.flatMap(s => (s.finish ? [s.finish] : []))
    expect(live.length).toBeGreaterThan(0)
    const r = keep(BOB)
    expect(r.steps.filter(s => s[1].a === 'fire').every(s => (s[1] as Extract<Action, { a: 'fire' }>).finish === 'hand')).toBe(true)
    expect(replayed(r)).toBe(publicForm(core.match, [ANN, BOB]))
    // run again by hand, every shot earns the finisher it earned in the room, on the same tank at the same moment
    const again = structuredClone(r.setup), seen: Finish[] = []
    for (const [by, action, at] of r.steps) for (const e of apply(again, by, action, r.at + at)) if (e.e === 'shot' && e.finish) seen.push(e.finish)
    const standIn = (id: string) => id.replaceAll(ANN, 'p1').replaceAll(BOB, 'p2')
    expect(seen).toEqual(live.map(f => ({ ...f, tank: standIn(f.tank) })))
    expect(matchFingerprint(again)).toBe(r.check)
  })
  it('writes down a fire with junk for a finisher as a plain fire, and the match stays keepable', () => {
    const aim = { heading: 0, elevation: 45, power: 50, weapon: 'slug' } as const
    for (const junk of [7, {}, null, 'none', 'x'.repeat(5000)]) {
      const rec: Recording = { setup: createMatch('AA', 1), at: 0, steps: [], chars: 0 }
      record(rec, 'a', { a: 'fire', aim, finish: junk } as never, 10)
      expect(rec.full).toBeFalsy()
      expect(rec.steps).toEqual([['a', { a: 'fire', aim }, 10]])
      expect('finish' in rec.steps[0][1]).toBe(false)
    }
    const rec: Recording = { setup: createMatch('AA', 1), at: 0, steps: [], chars: 0 }
    record(rec, 'a', { a: 'fire', aim, finish: 'strike' }, 10)
    expect(rec.steps).toEqual([['a', { a: 'fire', aim, finish: 'strike' }, 10]])
    // an aim preview has no finisher to carry
    record(rec, 'b', { a: 'aim', aim, finish: 'strike' } as never, 20)
    expect(rec.steps[1]).toEqual(['b', { a: 'aim', aim }, 20])
    // and in a room: the shot is fired, and the finished match can still be kept and run again
    core.hello(ANN, 'Ann', now)
    core.hello(BOB, 'Bob', now)
    say(ANN, { a: 'config', config: { rounds: 1 } })
    say(ANN, { a: 'start' })
    for (let i = 0; i < 400 && core.match.phase !== 'over'; i++) {
      if (core.match.phase === 'playing') { now += 500; core.receive(currentPlayerId(core.match)!, JSON.stringify({ t: 'act', action: { a: 'fire', aim: { heading: 1, elevation: 89, power: 8, weapon: 'slug' }, finish: i % 2 ? 7 : { kind: 'hand' } } }), now) }
      else { now = alarm!; core.alarm(now) }
    }
    expect(core.match.phase).toBe('over')
    const r = keep(BOB)
    expect(r.steps.some(s => s[1].a === 'fire')).toBe(true)
    expect(r.steps.some(s => 'finish' in s[1])).toBe(false)
    expect(shots.some(s => s.finish)).toBe(false)
    expect(runMatchReplay(r).ok).toBe(true)
  })
  it('still accepts or cleanly refuses a match saved before finishers', () => {
    // what was written down before there were finishers: the same match, with no fire naming one
    humanMatch({ finish: 'piano' })
    const now_ = keep(BOB)
    const old: MatchReplay = { ...now_, steps: now_.steps.map(([by, action, at]) => { const { finish: _f, ...rest } = action as Action & { finish?: unknown }; return [by, rest as Action, at] }) }
    expect(old.steps.some(s => 'finish' in s[1])).toBe(false)
    const run = runMatchReplay(old)
    expect(run.ok || run.why === 'version').toBe(true)
    // nothing a finisher touches is in the mark of how a match ended
    if (run.ok) expect(matchFingerprint(run.match)).toBe(old.check)
  })
  it('leaves out what those watching guessed, and still gives the same match', () => {
    core.hello(ANN, 'Ann', now)
    say(ANN, { a: 'addBot', skill: 2 })
    say(ANN, { a: 'config', config: { rounds: 1 } })
    say(ANN, { a: 'start' })
    core.hello('feedfacefeedface', 'Wendy', now)
    say('feedfacefeedface', { a: 'pick', target: ANN, name: 'Wendy' })
    expect(core.match.picks).toEqual({ feedfacefeedface: ANN })
    for (let i = 0; i < 400 && core.match.phase !== 'over'; i++) { now = alarm!; core.alarm(now) }
    const got = core.matchReplayText(ANN)
    const packed = 'text' in got ? got.text : ''
    expect(packed.includes('feedface') || packed.includes('Wendy')).toBe(false)
    expect(replayed(JSON.parse(packed))).toBe(publicForm(core.match, [ANN]))
  })
  it('keeps a second match in the same room on its own, from where that one began', () => {
    humanMatch({ rounds: 1 })
    const first = keep(ANN)
    say(core.match.hostId, { a: 'rematch' })
    expect(core.matchReplayText(ANN)).toEqual({ error: 'the match is not over' })
    say(core.match.hostId, { a: 'start' })
    for (let i = 0; i < 2000 && core.match.phase !== 'over'; i++) {
      if (core.match.phase === 'playing') { now += 500; say(currentPlayerId(core.match)!, { a: 'fire', aim: { heading: 1, elevation: 89, power: 8, weapon: 'slug' } }) }
      else { now = alarm!; core.alarm(now) }
    }
    const second = keep(ANN)
    expect(second.steps.length).not.toBe(first.steps.length)
    expect(replayed(second)).toBe(publicForm(core.match, [ANN, BOB]))
  })
  it('carries a drawn map with it', () => {
    core.hello(ANN, 'Ann', now)
    core.hello(BOB, 'Bob', now)
    const heights = new Float32Array(GRID * GRID).map((_, i) => 12 + 6 * Math.sin(i / 700))
    say(ANN, { a: 'map', data: encodeMap(heights) })
    expect(core.match.config.custom).toBe(true)
    say(ANN, { a: 'config', config: { rounds: 1 } })
    say(ANN, { a: 'start' })
    for (let i = 0; i < 400 && core.match.phase !== 'over'; i++) {
      if (core.match.phase === 'playing') { now += 500; say(currentPlayerId(core.match)!, { a: 'fire', aim: { heading: 1, elevation: 89, power: 8, weapon: 'slug' } }) }
      else { now = alarm!; core.alarm(now) }
    }
    const r = keep(ANN)
    expect(r.setup.customMap).toBe(core.match.customMap)
    expect(replayed(r)).toBe(publicForm(core.match, [ANN, BOB]))
    expect(packMatchReplay(r)!.length).toBeLessThan(MAX_MATCH_REPLAY_CHARS)
  })
  it('survives the room going to sleep in the middle', () => {
    core.hello(ANN, 'Ann', now)
    say(ANN, { a: 'addBot', skill: 2 })
    say(ANN, { a: 'config', config: { rounds: 1 } })
    say(ANN, { a: 'start' })
    for (let i = 0; i < 6; i++) { now = alarm!; core.alarm(now) }
    // what was saved is all a woken room has
    const io = { send: () => {}, broadcast: () => {}, setAlarm: (at: number | null) => { alarm = at }, save: (s: Saved | null) => { saved = s } }
    core = new RoomCore(io, structuredClone(saved!))
    for (let i = 0; i < 400 && core.match.phase !== 'over'; i++) { now = alarm!; core.alarm(now) }
    expect(replayed(keep(ANN))).toBe(publicForm(core.match, [ANN]))
  })
})

describe('what may be kept, and by whom', () => {
  it('only a finished match, and only for someone who played in it', () => {
    core.hello(ANN, 'Ann', now)
    say(ANN, { a: 'addBot', skill: 2 })
    say(ANN, { a: 'config', config: { rounds: 1 } })
    expect(core.matchReplayText(ANN)).toEqual({ error: 'the match is not over' })
    say(ANN, { a: 'start' })
    expect(core.matchReplayText(ANN)).toEqual({ error: 'the match is not over' })
    for (let i = 0; i < 400 && core.match.phase !== 'over'; i++) { now = alarm!; core.alarm(now) }
    expect(core.matchReplayText('feedfacefeedface')).toEqual({ error: 'only for players in the match' })
    expect(core.matchReplayText('bot1')).toEqual({ error: 'only for players in the match' })
    expect('text' in core.matchReplayText(ANN)).toBe(true)
  })
  it('gives the same code to everyone who asks after it has been kept', () => {
    humanMatch({ rounds: 1 })
    expect('text' in core.matchReplayText(ANN)).toBe(true)
    core.matchKept('ABCD2345')
    expect(core.matchReplayText(BOB)).toEqual({ code: 'ABCD2345' })
    expect(saved!.kept).toBe('ABCD2345')
    say(core.match.hostId, { a: 'rematch' })
    expect(saved!.kept ?? null).toBeNull()
  })
  it.each([
    ['a campaign level', { campaign: 0 }],
    ['the target range', { mode: 'range' as const }],
  ])('not %s', (_what, config) => {
    core.hello(ANN, 'Ann', now)
    if (!('mode' in config)) say(ANN, { a: 'addBot', skill: 1 })
    say(ANN, { a: 'config', config: { rounds: 1, ...config } })
    say(ANN, { a: 'start' })
    for (let i = 0; i < 600 && core.match.phase !== 'over'; i++) {
      if (core.match.phase === 'playing' && currentPlayerId(core.match) === ANN) { now += 500; say(ANN, { a: 'fire', aim: { heading: 1, elevation: 89, power: 8, weapon: 'slug' } }) }
      else { now = alarm!; core.alarm(now) }
    }
    expect(core.match.phase).toBe('over')
    expect(core.matchReplayText(ANN)).toEqual({ error: 'this match cannot be kept' })
  })
  it('not a daily challenge or a tournament duel', () => {
    humanMatch({ rounds: 1 })
    core.match.config.daily = '2026-12-24'
    expect(core.matchReplayText(ANN)).toEqual({ error: 'this match cannot be kept' })
    core.match.config.daily = null
    core.match.config.tournament = { code: 'CUPPY', round: 0, slot: 0 }
    expect(core.matchReplayText(ANN)).toEqual({ error: 'this match cannot be kept' })
  })
  it('not a match whose record does not give the match back', () => {
    humanMatch({ rounds: 1 })
    core.match.players[0].score += 5 // as if something had changed the match behind the record's back
    expect(core.matchReplayText(ANN)).toEqual({ error: 'this match cannot be kept' })
  })
  it('not one that grew past the size limit: the record stops there and the match is not offered', () => {
    const rec: Recording = { setup: createMatch('ABCDE', 1), at: 0, steps: [], chars: 0 }
    for (let i = 0; i < 5000 && !rec.full; i++) record(rec, 'p', { a: 'drive', dx: 0.123456789 + i, dz: 0.987654321 }, i)
    expect(rec.full).toBe(true)
    expect(rec.steps).toHaveLength(0)
    record(rec, 'p', { a: 'ready' }, 1)
    expect(rec.steps).toHaveLength(0)
    const big = { v: 2, kind: 'match', rules: RULES_VERSION, at: 0, setup: createMatch('AA', 1), steps: [], check: 0, note: 'x'.repeat(MAX_MATCH_REPLAY_CHARS) } as unknown as MatchReplay
    expect(packMatchReplay(big)).toBeNull()
  })
  it('a typical match is a small fraction of the limit', () => {
    botMatch()
    const size = packMatchReplay(keep(ANN_IN_BOT_MATCH))!.length
    expect(size).toBeLessThan(MAX_MATCH_REPLAY_CHARS / 4)
  })
  it('keeps the newest 200, in a list of their own', () => {
    let order: string[] = []
    for (let i = 0; i < MAX_MATCH_REPLAYS + 5; i++) order = admitReplay(order, `C${i}`, MAX_MATCH_REPLAYS).order
    expect(MAX_MATCH_REPLAYS).toBe(200)
    expect(order).toHaveLength(200)
    expect(order[0]).toBe('C5')
  })
})

describe('playing a kept match back', () => {
  it('is refused when it was made under other rules, and nothing of it is run', () => {
    botMatch()
    const r = keep(ANN_IN_BOT_MATCH)
    const before = calls.list.length
    expect(runMatchReplay({ ...r, rules: RULES_VERSION + 1 })).toEqual({ ok: false, why: 'version' })
    expect(runMatchReplay({ ...r, rules: RULES_VERSION - 1 })).toEqual({ ok: false, why: 'version' })
    expect(calls.list.length).toBe(before)
  })
  it('is refused when it is not a match replay at all, or has been cut short or altered', () => {
    botMatch()
    const r = keep(ANN_IN_BOT_MATCH)
    expect(runMatchReplay(null as unknown as MatchReplay)).toEqual({ ok: false, why: 'damaged' })
    expect(runMatchReplay({ ...r, steps: 'x' } as unknown as MatchReplay)).toEqual({ ok: false, why: 'damaged' })
    expect(runMatchReplay({ ...r, steps: r.steps.slice(0, -3) })).toEqual({ ok: false, why: 'differs' })
    const meddled = structuredClone(r)
    const shot = meddled.steps.find(s => s[1].a === 'fire')!
    if (shot[1].a === 'fire') shot[1].aim.power = shot[1].aim.power > 50 ? 11 : 97
    expect(runMatchReplay(meddled).ok).toBe(false)
    expect(runMatchReplay({ ...r, steps: [...r.steps.slice(0, 5), ['bot1', { a: 'buy', item: 'heavy' }, 1], ...r.steps.slice(5)] })).toEqual({ ok: false, why: 'differs' })
  })
  it('says where each round begins, and can be run up to any step', () => {
    botMatch()
    const r = keep(ANN_IN_BOT_MATCH)
    const run = runMatchReplay(r)
    if (!run.ok) throw new Error(run.why)
    expect(run.rounds).toHaveLength(3)
    expect(run.rounds[0]).toBe(0)
    run.rounds.forEach((at, round) => {
      const part = runMatchReplay(r, at + 1)
      if (!part.ok) throw new Error(part.why)
      expect(part.match.round).toBe(round)
      expect(part.match.phase).toBe('playing')
      expect(part.match.turnsThisRound).toBeLessThanOrEqual(1)
    })
  })
})
