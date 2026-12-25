import { describe, expect, it } from 'vitest'
import { MAX_CHALLENGES, challengeProblem, cleanWar, mayChallenge, warResult, warSide, warTime, type ClubWar } from '../src/shared/clubs'
import { SYSTEM, apply, createMatch, type Match } from '../src/shared/match'
import { RoomCore, type Saved } from '../src/server/core'
import type { MatchResult } from '../src/shared/ranking'

const T0 = 1_000_000
const OWLS = 'owls0000', RATS = 'rats0000'
const WAR: ClubWar = { id: 'chal0001', size: 2, a: { id: OWLS, tag: 'OWL', colour: 1 }, b: { id: RATS, tag: 'RAT', colour: 4 } }
const why = (fx: ReturnType<typeof apply>) => { const r = fx.find(e => e.e === 'reject'); return r && r.e === 'reject' ? r.why : null }

describe('a challenge between clubs', () => {
  it('is sent and answered by the owner and officers, not by members', () => {
    expect(mayChallenge('owner')).toBe(true)
    expect(mayChallenge('officer')).toBe(true)
    expect(mayChallenge('member')).toBe(false)
  })
  it('is for two, three or four a side', () => {
    for (const size of [2, 3, 4]) expect(challengeProblem(OWLS, RATS, size, 0, false)).toBeNull()
    for (const size of [1, 5, 2.5, '2', undefined]) expect(challengeProblem(OWLS, RATS, size, 0, false)).toBe('a club match is 2, 3 or 4 a side')
  })
  it('is not sent to oneself', () => {
    expect(challengeProblem(OWLS, OWLS, 2, 0, false)).toBe('a club cannot challenge itself')
  })
  it('is one at a time between two clubs', () => {
    expect(challengeProblem(OWLS, RATS, 2, 0, true)).toBe('there is already a challenge between these clubs')
  })
  it('is one of five a club may have waiting at most', () => {
    expect(challengeProblem(OWLS, RATS, 2, MAX_CHALLENGES - 1, false)).toBeNull()
    expect(challengeProblem(OWLS, RATS, 2, MAX_CHALLENGES, false)).toBe('too many challenges are waiting')
  })
  it('may name a time to come, within two months, or none', () => {
    expect(warTime(undefined, T0)).toBeNull()
    expect(warTime(null, T0)).toBeNull()
    expect(warTime(T0 + 3_600_000, T0)).toBe(T0 + 3_600_000)
    expect(warTime(T0 + 3_600_000.4, T0)).toBe(T0 + 3_600_000)
    expect(warTime(T0 - 1, T0)).toBeUndefined()
    expect(warTime(T0 + 61 * 86_400_000, T0)).toBeUndefined()
    expect(warTime('soon', T0)).toBeUndefined()
    expect(warTime(NaN, T0)).toBeUndefined()
  })
})

describe('what a room is told of a club match', () => {
  it('is kept only when every part of it reads', () => {
    expect(cleanWar(WAR)).toEqual(WAR)
    expect(cleanWar({ ...WAR, more: 1, a: { ...WAR.a, name: 'x' } })).toEqual(WAR)
    expect(cleanWar(null)).toBeNull()
    expect(cleanWar({ ...WAR, size: 5 })).toBeNull()
    expect(cleanWar({ ...WAR, id: 'nope' })).toBeNull()
    expect(cleanWar({ ...WAR, b: { ...WAR.b, tag: 'toolong' } })).toBeNull()
    expect(cleanWar({ ...WAR, b: { ...WAR.b, colour: 9 } })).toBeNull()
    expect(cleanWar({ ...WAR, b: WAR.a })).toBeNull()
  })
  it('puts the first club on side 0, the second on side 1, and anyone else on neither', () => {
    expect(warSide(WAR, OWLS)).toBe(0)
    expect(warSide(WAR, RATS)).toBe(1)
    expect(warSide(WAR, 'cats0000')).toBeNull()
    expect(warSide(WAR, undefined)).toBeNull()
  })
})

describe('counting a club match', () => {
  it('goes to the club whose side came first', () => {
    expect(warResult(WAR, [{ team: 0, place: 2 }, { team: 1, place: 1 }, { team: 1, place: 1 }, { team: 0, place: 2 }])).toEqual({ id: WAR.id, a: OWLS, b: RATS, winner: RATS })
    expect(warResult(WAR, [{ team: 0, place: 1 }, { team: 1, place: 2 }]).winner).toBe(OWLS)
  })
  it('is a draw when the sides are level, or one of them is not there', () => {
    expect(warResult(WAR, [{ team: 0, place: 1 }, { team: 1, place: 1 }]).winner).toBe('')
    expect(warResult(WAR, [{ team: 0, place: 1 }]).winner).toBe('')
    expect(warResult(WAR, []).winner).toBe('')
  })
})

/** A fresh room made into the match between the two clubs. */
function warRoom(): Match {
  const m = createMatch('ABCDE', 7)
  expect(why(apply(m, SYSTEM, { a: 'war', war: WAR }, T0))).toBeNull()
  return m
}
const sit = (m: Match, id: string, club?: string) => why(apply(m, SYSTEM, { a: 'join', id, name: id.toUpperCase(), ...(club ? { club } : {}) }, T0))

describe('the room of a club match', () => {
  it('is made by the server only, before anyone is in it', () => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'ann', name: 'Ann' }, T0)
    expect(why(apply(m, 'ann', { a: 'war', war: WAR }, T0))).toBe('not allowed')
    expect(why(apply(m, SYSTEM, { a: 'war', war: WAR }, T0))).toBe('not allowed')
    expect(why(apply(createMatch('ABCDE', 7), SYSTEM, { a: 'war', war: { ...WAR, size: 9 } }, T0))).toBe('not allowed')
    expect(m.config.clubMatch).toBeUndefined()
  })
  it('is played in two sides, on everyone the same money, and is not on the public list', () => {
    const m = warRoom()
    expect(m.config.clubMatch).toEqual(WAR)
    expect(m.config.teams).toBe(true)
    expect(m.config.open).toBe(false)
    expect(m.config.bank).toBe(false)
  })
  it('seats each member on their own club\'s side', () => {
    const m = warRoom()
    expect(sit(m, 'rat1', RATS)).toBeNull()
    expect(sit(m, 'owl1', OWLS)).toBeNull()
    expect(sit(m, 'rat2', RATS)).toBeNull()
    expect(m.players.map(p => [p.id, p.team])).toEqual([['rat1', 1], ['owl1', 0], ['rat2', 1]])
  })
  it('lets anyone else only watch', () => {
    const m = warRoom()
    expect(sit(m, 'cat1', 'cats0000')).toBe('that room is a club match')
    expect(sit(m, 'none')).toBe('that room is a club match')
    expect(m.players).toHaveLength(0)
  })
  it('holds no more on a side than the match is for', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS); sit(m, 'owl2', OWLS)
    expect(sit(m, 'owl3', OWLS)).toBe('that side is full')
    expect(sit(m, 'rat1', RATS)).toBeNull()
    sit(m, 'rat2', RATS)
    expect(sit(m, 'rat3', RATS)).toBe('that side is full')
    expect(m.players).toHaveLength(4)
  })
  it('gives a seat back on the right side after a reload', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS); sit(m, 'rat1', RATS)
    apply(m, SYSTEM, { a: 'connected', id: 'rat1', on: false }, T0)
    expect(m.players.map(p => p.id)).toEqual(['owl1'])
    expect(sit(m, 'rat1', RATS)).toBeNull()
    expect(m.players.find(p => p.id === 'rat1')!.team).toBe(1)
  })
  it('lets nobody change sides', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS); sit(m, 'rat1', RATS)
    expect(why(apply(m, 'rat1', { a: 'setup', team: 0 }, T0))).toBe('not in a club match')
    expect(why(apply(m, 'rat1', { a: 'setup', body: 2 }, T0))).toBeNull()
    expect(m.players.find(p => p.id === 'rat1')!.team).toBe(1)
  })
  it('leaves the host nothing but the start', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS); sit(m, 'rat1', RATS)
    expect(m.hostId).toBe('owl1')
    expect(why(apply(m, 'owl1', { a: 'config', config: { rounds: 10, teams: false } }, T0))).toBe('not in a club match')
    expect(why(apply(m, 'owl1', { a: 'addBot', skill: 1 }, T0))).toBe('not in a club match')
    expect(why(apply(m, 'owl1', { a: 'kick', target: 'rat1' }, T0))).toBe('not in a club match')
    expect(why(apply(m, 'owl1', { a: 'sides', sides: { rat1: 0, owl1: 1 } }, T0))).toBe('not in a club match')
    expect(why(apply(m, 'owl1', { a: 'map', data: null }, T0))).toBe('not in a club match')
    expect(m.config.rounds).toBe(5)
    expect(m.players).toHaveLength(2)
  })
  it('begins only when both sides have the same number, at least one each', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS)
    expect(why(apply(m, 'owl1', { a: 'start' }, T0))).toBe('both sides need the same number')
    sit(m, 'owl2', OWLS)
    expect(why(apply(m, 'owl1', { a: 'start' }, T0))).toBe('both sides need the same number')
    sit(m, 'rat1', RATS)
    expect(why(apply(m, 'owl1', { a: 'start' }, T0))).toBe('both sides need the same number')
    expect(why(apply(m, 'rat1', { a: 'start' }, T0))).toBe('only the host can start')
    sit(m, 'rat2', RATS)
    expect(why(apply(m, 'owl1', { a: 'start' }, T0))).toBeNull()
    expect(m.phase).toBe('playing')
  })
  it('is not settled by one player a side: a club match needs at least two each', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS); sit(m, 'rat1', RATS)
    expect(why(apply(m, 'owl1', { a: 'start' }, T0))).toBe('a club match needs at least two a side')
  })
  it('is played once: nobody asks for another in the same room', () => {
    const m = warRoom()
    sit(m, 'owl1', OWLS); sit(m, 'rat1', RATS)
    apply(m, 'owl1', { a: 'start' }, T0)
    m.phase = 'over'
    expect(why(apply(m, 'owl1', { a: 'rematch' }, T0))).toBe('not in a club match')
    expect(why(apply(m, 'rat1', { a: 'vote', again: true }, T0))).toBe('not in a club match')
    expect(m.phase).toBe('over')
  })
})

describe('a finished club match', () => {
  it('goes to the books with the challenge it settles and the club that won', () => {
    const results: (MatchResult & { clubMatch?: unknown })[] = []
    const core = new RoomCore({ send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: (_: Saved | null) => {}, record: r => { results.push(r) } }, { match: warRoom(), emptySince: T0 })
    core.hello('owl1', 'Olga', T0, undefined, OWLS)
    core.hello('rat1', 'Rob', T0, undefined, RATS)
    core.hello('cat1', 'Cas', T0, undefined, 'cats0000')
    expect(core.match.players.map(p => [p.id, p.team])).toEqual([['owl1', 0], ['rat1', 1]])
    core.hello('owl2', 'Odo', T0, undefined, OWLS)
    core.hello('rat2', 'Ria', T0, undefined, RATS)
    core.receive('owl1', JSON.stringify({ t: 'act', action: { a: 'start' } }), T0)
    expect(core.match.phase).toBe('playing')
    core.match.players[1].score = 50
    core.match.phase = 'over'
    core.receive('owl1', JSON.stringify({ t: 'ping' }), T0 + 1)
    core.close('cat1', T0 + 2)
    core.close('rat1', T0 + 2)
    expect(results).toHaveLength(1)
    expect(results[0].clubMatch).toEqual({ id: WAR.id, a: OWLS, b: RATS, winner: RATS })
  })
  it('says nothing of clubs for any other match', () => {
    const results: (MatchResult & { clubMatch?: unknown })[] = []
    const core = new RoomCore({ send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: (_: Saved | null) => {}, record: r => { results.push(r) } }, { match: createMatch('ABCDE', 7), emptySince: T0 })
    core.hello('a', 'Ann', T0); core.hello('b', 'Bob', T0)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), T0)
    core.match.phase = 'over'
    core.close('b', T0 + 2)
    expect(results).toHaveLength(1)
    expect('clubMatch' in results[0]).toBe(false)
  })
})

import { voteBar } from '../src/client/ui/results'
import type { MatchView } from '../src/shared/match'

describe('the results of a club match', () => {
  it('offer no votes: the match is played once', () => {
    const seat = (id: string) => ({ id, bot: 0, connected: true })
    const over = (config: object) => ({ players: [seat('a'), seat('b')], config, votes: { again: 0, of: 2, maps: {}, open: true } } as unknown as MatchView)
    expect(voteBar(over({ map: 'hills' }), 'a')).not.toBeNull()
    expect(voteBar(over({ map: 'hills', clubMatch: WAR }), 'a')).toBeNull()
  })
})
