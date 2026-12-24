import { beforeEach, describe, expect, it } from 'vitest'
import { apply, createMatch, currentPlayerId, type Effect } from '../src/shared/match'
import type { ServerMsg } from '../src/shared/protocol'
import { MAX_REPLAY_CHARS, REPLAY_CODE, admitReplay, packReplay, randomReplayCode, type ReplayData } from '../src/shared/replay'
import type { Aim } from '../src/shared/types'
import { RoomCore, type Saved } from '../src/server/core'
import { flatWorld } from './helpers'

let sent: { to: string; msg: ServerMsg }[]
let kept: ReplayData[]
let core: RoomCore
let now: number

const shotMsgs = () => sent.filter(s => s.to === '*' && s.msg.t === 'fx' && s.msg.effect.e === 'shot').map(s => s.msg as Extract<ServerMsg, { t: 'fx' }>)

beforeEach(() => {
  sent = []; kept = []; now = 1_000_000
  core = new RoomCore({
    send: (to, msg) => { sent.push({ to, msg }) },
    broadcast: msg => { sent.push({ to: '*', msg }) },
    setAlarm: () => {},
    save: (_s: Saved | null) => {},
    keepReplay: data => { kept.push(structuredClone(data)); return 'TESTCODE' },
  }, { match: createMatch('ABCDE', 42), emptySince: now })
  core.hello('a', 'Ann', now)
  core.hello('b', 'fuckface', now)
  core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), now)
  sent = []
})

/** Flat calm ground with the two tanks 40 apart, the one not to move on its last point of hull. Returns an aim that finishes it. */
function setUpKill(): { shooter: string; victim: string; aim: Aim } {
  const m = core.match
  const shooter = currentPlayerId(m)!, victim = shooter === 'a' ? 'b' : 'a'
  m.world = flatWorld([shooter, 0, 0], [victim, 40, 0])
  m.world.tanks[1].hp = 1
  for (let power = 10; power <= 100; power++) {
    const aim: Aim = { weapon: 'slug', power, elevation: 45, heading: 0 }
    const trial = structuredClone(m)
    const fx = apply(trial, shooter, { a: 'fire', aim }, now)
    const shot = fx.find(e => e.e === 'shot') as Extract<Effect, { e: 'shot' }> | undefined
    if (shot?.final && trial.world!.tanks[0].alive) return { shooter, victim, aim }
  }
  throw new Error('no aim ends the round')
}

describe('replays', () => {
  it('keeps the shot that ends a round, with the tanks as they were before it', () => {
    const { shooter, victim, aim } = setUpKill()
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim } }), now)
    expect(core.match.world!.tanks.find(t => t.id === victim)!.alive).toBe(false)
    expect(kept).toHaveLength(1)
    const r = kept[0]
    expect(r.tanks).toHaveLength(2)
    expect(r.tanks.every(t => t.alive)).toBe(true)
    expect(r.tanks.map(t => t.hp).sort((x, y) => x - y)).toEqual([1, 100])
    expect(r.terrain).toHaveLength(129 * 129)
    expect(r.terrain[0]).toBe(10)
    expect(r.shot.aim).toEqual(aim)
    expect(r.shot.events.some(e => e.k === 'death')).toBe(true)
    expect(r.at).toBe(now)
  })
  it('carries each tank\'s paint and fittings, and nothing for a plain one', () => {
    const { shooter, aim } = setUpKill()
    Object.assign(core.match.players[0], { paint: 2, top: 1, gear: 2 })
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim } }), now)
    const [first, second] = kept[0].players
    expect(first).toMatchObject({ paint: 2, top: 1, gear: 2 })
    expect(Object.keys(second)).not.toEqual(expect.arrayContaining(['paint', 'top', 'gear']))
  })
  it('gives players stand-in ids and names fit for strangers', () => {
    const { shooter, aim } = setUpKill()
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim } }), now)
    const r = kept[0]
    expect(r.players.map(p => p.name).sort()).toEqual(['A player', 'Ann'])
    const ids = r.players.map(p => p.id)
    expect(ids).not.toContain('a')
    expect(ids).not.toContain('b')
    // everything in the replay points at the stand-ins
    expect(ids).toContain(r.shot.shooter)
    expect(r.tanks.map(t => t.id).sort()).toEqual([...ids].sort())
    const death = r.shot.events.find(e => e.k === 'death') as Extract<ReplayData['shot']['events'][number], { k: 'death' }>
    expect(ids).toContain(death.tank)
    expect(death.by).toBe(r.shot.shooter)
    expect(r.players.find(p => p.id === r.shot.shooter)!.name).toBe(shooter === 'a' ? 'Ann' : 'A player')
    // the room's own match is untouched by the renaming
    expect(core.match.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(JSON.stringify(r)).not.toContain('ABCDE')
  })
  it('sends the code out with the shot', () => {
    const { shooter, aim } = setUpKill()
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim } }), now)
    const shots = shotMsgs()
    expect(shots).toHaveLength(1)
    expect(shots[0].replay).toBe('TESTCODE')
    // the players' own copy of the shot keeps the room's ids
    expect((shots[0].effect as Extract<Effect, { e: 'shot' }>).shooter).toBe(shooter)
  })
  it('keeps nothing for a shot that does not end the round', () => {
    const shooter = currentPlayerId(core.match)!
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim: { weapon: 'slug', power: 20, elevation: 45, heading: 0 } } }), now)
    const shots = shotMsgs()
    expect(shots).toHaveLength(1)
    expect((shots[0].effect as Extract<Effect, { e: 'shot' }>).final).toBeFalsy()
    expect(kept).toHaveLength(0)
    expect(shots[0].replay).toBeUndefined()
  })
  it('still sends the shot when the replay cannot be kept', () => {
    const { shooter, aim } = setUpKill()
    ;(core as unknown as { io: { keepReplay: () => string } }).io.keepReplay = () => { throw new Error('storage is down') }
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim } }), now)
    expect(shotMsgs()).toHaveLength(1)
    expect(shotMsgs()[0].replay).toBeUndefined()
  })
})

describe('replay storage rules', () => {
  it('makes 8-character codes from the unambiguous alphabet', () => {
    for (let i = 0; i < 50; i++) expect(randomReplayCode()).toMatch(REPLAY_CODE)
    expect(randomReplayCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 255]))).toMatch(REPLAY_CODE)
    expect('ABCDEFG1').not.toMatch(REPLAY_CODE)
    expect('ABCDEFGO').not.toMatch(REPLAY_CODE)
  })
  it('drops the oldest once the list is full', () => {
    expect(admitReplay(['A', 'B'], 'C', 3)).toEqual({ order: ['A', 'B', 'C'], dropped: [] })
    expect(admitReplay(['A', 'B', 'C'], 'D', 3)).toEqual({ order: ['B', 'C', 'D'], dropped: ['A'] })
    expect(admitReplay(['A', 'B', 'C', 'D', 'E'], 'F', 3)).toEqual({ order: ['D', 'E', 'F'], dropped: ['A', 'B', 'C'] })
    // the same code twice takes one place
    expect(admitReplay(['A', 'B', 'C'], 'B', 3)).toEqual({ order: ['A', 'B', 'C'], dropped: [] })
  })
  it('refuses a replay that is too big', () => {
    const { shooter, aim } = setUpKill()
    core.receive(shooter, JSON.stringify({ t: 'act', action: { a: 'fire', aim } }), now)
    const text = packReplay(kept[0])!
    expect(text.length).toBeLessThan(MAX_REPLAY_CHARS)
    expect(JSON.parse(text)).toEqual(kept[0])
    const huge = { ...kept[0], terrain: Array.from({ length: 200_000 }, () => 12.34) }
    expect(packReplay(huge)).toBeNull()
  })
})
