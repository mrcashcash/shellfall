import { describe, expect, it } from 'vitest'
import { FORFEIT_MS, forfeits, joinCup, newCup, resultCup, startCup, viewCup, type Cup } from '../src/shared/tournament'
import { PICK_SECS, SYSTEM, apply, createMatch } from '../src/shared/match'
import { makeRng } from '../src/shared/rng'
import { RoomCore } from '../src/server/core'

const T0 = 1_000_000
function cup(n: number): Cup {
  const c = newCup('ABCDE', 'Friday cup', 'p1', 'Ann', T0)
  for (let i = 2; i <= n; i++) joinCup(c, 'p' + i, 'N' + i)
  return c
}
/** hands out room codes R1, R2… the way the server would */
const rooms = () => { let n = 0; return () => 'R' + ++n }

describe('tournaments', () => {
  it('opens with its host signed up, and takes players until it is full or started', () => {
    const c = cup(3)
    expect(c.entrants.map(e => e.id)).toEqual(['p1', 'p2', 'p3'])
    expect(joinCup(c, 'p2', 'Again')).toBeNull()
    expect(c.entrants.length).toBe(3)
    for (let i = 4; i <= 16; i++) joinCup(c, 'p' + i, 'N')
    expect(joinCup(c, 'p17', 'Late')).toMatch(/full/)
    startCup(c, 'p1', makeRng(1), rooms(), T0)
    expect(joinCup(c, 'p18', 'Later')).toMatch(/started/)
  })
  it('only the host can start it, and only with two or more', () => {
    const alone = newCup('ABCDE', 'Cup', 'p1', 'Ann', T0)
    expect(startCup(alone, 'p1', makeRng(1), rooms(), T0)).toMatch(/two/)
    const c = cup(4)
    expect(startCup(c, 'p2', makeRng(1), rooms(), T0)).toMatch(/host/)
    expect(startCup(c, 'p1', makeRng(1), rooms(), T0)).toEqual([
      { room: 'R1', round: 0, slot: 0, players: [c.bracket!.rounds[0][0].a, c.bracket!.rounds[0][0].b] },
      { room: 'R2', round: 0, slot: 1, players: [c.bracket!.rounds[0][1].a, c.bracket!.rounds[0][1].b] },
    ])
    expect(c.status).toBe('running')
  })
  it('opens the next room as soon as both of its players are known, and ends with a champion', () => {
    const c = cup(4), next = rooms()
    startCup(c, 'p1', makeRng(1), next, T0)
    const [d0, d1] = c.bracket!.rounds[0]
    expect(resultCup(c, 0, 0, d0.a!, next, T0)).toEqual([])
    const opened = resultCup(c, 0, 1, d1.b!, next, T0 + 5)
    expect(opened).toEqual([{ room: 'R3', round: 1, slot: 0, players: [d0.a, d1.b] }])
    expect(c.bracket!.rounds[1][0].opened).toBe(T0 + 5)
    resultCup(c, 1, 0, d1.b!, next, T0 + 9)
    expect(c.status).toBe('done')
    expect(viewCup(c).champion).toBe(c.entrants.find(e => e.id === d1.b)!.name)
  })
  it('ignores a result for the wrong duel or a second result', () => {
    const c = cup(4), next = rooms()
    startCup(c, 'p1', makeRng(1), next, T0)
    const d0 = c.bracket!.rounds[0][0]
    expect(resultCup(c, 0, 0, 'p99', next, T0)).toBeNull()
    resultCup(c, 0, 0, d0.a!, next, T0)
    expect(resultCup(c, 0, 0, d0.b!, next, T0)).toBeNull()
    expect(d0.winner).toBe(d0.a)
  })
  it('shows names and room codes to the public, never ids', () => {
    const c = cup(4)
    startCup(c, 'p1', makeRng(1), rooms(), T0)
    const v = viewCup(c, 'p2')
    expect(JSON.stringify(v)).not.toMatch(/"p[1-4]"/)
    // room codes are for the two who play there: everyone else only learns that a duel is on
    expect(JSON.stringify(viewCup(c))).not.toMatch(/R1|R2/)
    expect(v.rounds[0][0].live).toBe(true)
    expect('room' in v.rounds[0][0]).toBe(false)
    expect(v.players).toEqual(['Ann', 'N2', 'N3', 'N4'])
    // and tells the asker where they play next
    const mine = c.bracket!.rounds[0].find(d => d.a === 'p2' || d.b === 'p2')!
    expect(v.yourRoom).toBe(mine.room)
    expect(viewCup(c, 'p1').host).toBe(true)
    expect(viewCup(c).yourRoom).toBeNull()
  })
  it('lists the duels that have waited too long for their players', () => {
    const c = cup(4), next = rooms()
    startCup(c, 'p1', makeRng(1), next, T0)
    expect(forfeits(c, T0 + FORFEIT_MS - 1)).toEqual([])
    resultCup(c, 0, 0, c.bracket!.rounds[0][0].a!, next, T0 + 10)
    expect(forfeits(c, T0 + FORFEIT_MS)).toEqual([{ round: 0, slot: 1, room: 'R2' }])
  })
})

describe('a tournament room', () => {
  const seeded = () => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'seed', allow: ['a', 'b'], tournament: { code: 'CUPPA', round: 0, slot: 1 } }, T0)
    return m
  }
  it('lets in only its two players and cannot be reconfigured', () => {
    const m = seeded()
    apply(m, SYSTEM, { a: 'join', id: 'x', name: 'X' }, T0)
    expect(m.players.length).toBe(0)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    expect(m.players.length).toBe(1)
    expect(apply(m, 'a', { a: 'addBot', skill: 1 }, T0).some(e => e.e === 'reject')).toBe(true)
    expect(apply(m, 'a', { a: 'config', config: { rounds: 10 } }, T0).some(e => e.e === 'reject')).toBe(true)
    expect(m.config.rounds).toBe(3)
    expect(m.config.open).toBe(false)
  })
  it('cannot be seeded by a player, or twice', () => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    expect(apply(m, 'a', { a: 'seed', allow: ['a'], tournament: { code: 'CUPPA', round: 0, slot: 0 } }, T0).some(e => e.e === 'reject')).toBe(true)
    expect(m.config.tournament).toBeUndefined()
  })
  it('starts by itself when both have arrived, and reports who won to the tournament', () => {
    const won: unknown[] = []
    let now = T0
    const io = { send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: () => {}, record: (r: unknown) => { won.push(r) } }
    const m = seeded()
    const core = new RoomCore(io as never, { match: m, emptySince: now })
    core.hello('a', 'Ann', now)
    expect(m.phase).toBe('lobby')
    core.hello('b', 'Bob', now)
    // neither had a room to choose a tank in together, so the match opens in a short stop where they can
    expect(m.phase).toBe('shop')
    now += PICK_SECS * 1000
    core.alarm(now)
    expect(m.phase).toBe('playing')
    m.round = m.config.rounds
    for (let i = 0; i < 60 && m.phase !== 'over'; i++) {
      now += 20_000
      if (m.phase === 'resolving') { core.alarm(now); continue }
      core.receive(m.order[m.turn], JSON.stringify({ t: 'act', action: { a: 'fire', aim: { heading: 0, elevation: 89, power: 8, weapon: 'slug' } } }), now)
    }
    const r = won[0] as { tournament?: { code: string; round: number; slot: number; winner: string } }
    expect(r.tournament).toMatchObject({ code: 'CUPPA', round: 0, slot: 1 })
    expect(['a', 'b']).toContain(r.tournament!.winner)
    // no rematch in a tournament room
    expect(apply(m, 'a', { a: 'rematch' }, now).some(e => e.e === 'reject')).toBe(true)
  })
})
