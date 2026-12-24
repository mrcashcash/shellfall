import { describe, expect, it } from 'vitest'
import { START_RATING, resultOf, weekOf } from '../src/shared/ranking'
import { SYSTEM, apply, createMatch, type Match } from '../src/shared/match'
import { dailyActions } from '../src/shared/daily'
import { RoomCore } from '../src/server/core'

const T0 = Date.UTC(2026, 11, 24, 12)

function finished(setup: (m: Match) => void, scores: Record<string, number>): Match {
  const m = createMatch('ABCDE', 9)
  setup(m)
  m.phase = 'over'
  for (const p of m.players) p.score = scores[p.id] ?? 0
  return m
}
const humans = (...ids: string[]) => (m: Match) => { for (const id of ids) apply(m, SYSTEM, { a: 'join', id, name: 'N' + id }, T0) }

describe('match results', () => {
  it('lists everyone by place, ties sharing one', () => {
    const r = resultOf(finished(humans('a', 'b', 'c'), { a: 50, b: 90, c: 50 }), T0)!
    expect(r.players.map(p => [p.id, p.place])).toEqual([['b', 1], ['a', 2], ['c', 2]])
    expect(r.at).toBe(T0)
  })
  it('is rated with one person and a bot, but not alone, on the range, or when someone brought their own money', () => {
    expect(resultOf(finished(humans('a', 'b'), { a: 1 }), T0)!.ranked).toBe(true)
    const withBot = finished(m => { humans('a')(m); apply(m, 'a', { a: 'addBot', skill: 1 }, T0) }, { a: 1 })
    expect(resultOf(withBot, T0)!.ranked).toBe(true)
    expect(resultOf(finished(humans('a'), { a: 1 }), T0)!.ranked).toBe(false)
    const range = finished(m => { humans('a')(m); apply(m, 'a', { a: 'config', config: { mode: 'range' } }, T0) }, { a: 1 })
    expect(resultOf(range, T0)!.ranked).toBe(false)
    const banked = finished(m => { humans('a', 'b')(m); m.banked = true }, { a: 1 })
    expect(resultOf(banked, T0)!.ranked).toBe(false)
  })
  it('places every member of a team by the team\'s total, and says which side each was on', () => {
    const m = finished(m => { humans('a', 'b', 'c', 'd')(m); m.config.teams = true; m.players.forEach((p, i) => { p.team = i < 2 ? 0 : 1 }) }, { a: 10, b: 90, c: 60, d: 60 })
    const r = resultOf(m, T0)!
    const by = Object.fromEntries(r.players.map(p => [p.id, p]))
    expect([by.a.place, by.b.place, by.c.place, by.d.place]).toEqual([2, 2, 1, 1])
    expect([by.a.team, by.c.team]).toEqual([0, 1])
    // level on total: both sides share first place
    const level = resultOf(finished(m => { humans('a', 'b')(m); m.config.teams = true; m.players[0].team = 0; m.players[1].team = 1 }, { a: 5, b: 5 }), T0)!
    expect(level.players.map(p => p.place)).toEqual([1, 1])
    // no sides in an ordinary match
    expect(resultOf(finished(humans('a', 'b'), { a: 1 }), T0)!.players[0].team).toBeUndefined()
  })
  it('places someone who walked out below everyone who stayed, whatever they had scored', () => {
    const m = finished(humans('a', 'b', 'c'), { a: 90, b: 50, c: 20 })
    m.players[0].connected = false
    const r = resultOf(m, T0)!
    expect(r.players.map(p => [p.id, p.place])).toEqual([['b', 1], ['c', 2], ['a', 3]])
    // two who left are ordered by score among themselves, still under the one who stayed
    m.players[1].connected = false
    expect(resultOf(m, T0)!.players.map(p => [p.id, p.place])).toEqual([['c', 1], ['a', 2], ['b', 3]])
  })
  it('carries the day of a daily challenge, and nothing for a match still going', () => {
    const m = createMatch('ABCDE', 9)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    for (const act of dailyActions('2026-12-24')) apply(m, 'a', act, T0)
    expect(resultOf(m, T0)).toBeNull()
    m.phase = 'over'
    expect(resultOf(m, T0)!.daily).toBe('2026-12-24')
    expect(resultOf(m, T0)!.ranked).toBe(false)
  })
})

describe('ratings', () => {
  it('starts everyone level', () => { expect(START_RATING).toBe(1000) })
})

describe('weeks', () => {
  it('begins on Monday, UTC', () => {
    const mon = Date.UTC(2026, 11, 21), sun = Date.UTC(2026, 11, 27, 23, 59)
    expect(weekOf(mon)).toBe(weekOf(sun))
    expect(weekOf(Date.UTC(2026, 11, 28))).toBe(weekOf(mon) + 1)
    expect(weekOf(Date.UTC(2026, 11, 20, 23, 59))).toBe(weekOf(mon) - 1)
  })
})

describe('the room reports a finished match once', () => {
  it('when the last round ends, and not again on later messages', () => {
    const got: unknown[] = []
    let now = T0
    const io = { send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: () => {}, record: (r: unknown) => { got.push(r) } }
    const m = createMatch('ABCDE', 42)
    const core = new RoomCore(io as never, { match: m, emptySince: now })
    core.hello('a', 'Ann', now); core.hello('b', 'Bob', now)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), now)
    expect(got.length).toBe(0)
    m.round = m.config.rounds
    for (let i = 0; i < 60 && m.phase !== 'over'; i++) {
      now += 20_000
      if (m.phase === 'resolving') { core.alarm(now); continue }
      core.receive(m.order[m.turn], JSON.stringify({ t: 'act', action: { a: 'fire', aim: { heading: 0, elevation: 89, power: 8, weapon: 'slug' } } }), now)
    }
    expect(m.phase).toBe('over')
    expect(got.length).toBe(1)
    expect((got[0] as { ranked: boolean }).ranked).toBe(true)
    now += 5000
    core.receive('a', JSON.stringify({ t: 'chat', text: 'gg' }), now)
    core.alarm(now + 60_000)
    expect(got.length).toBe(1)
    // a room woken from storage with the match already over does not report it again
    const again = new RoomCore(io as never, { match: m, emptySince: null })
    again.hello('a', 'Ann', now + 90_000)
    expect(got.length).toBe(1)
  })
})

describe('a match everyone walked out of', () => {
  it('is written down when the empty room is cleared, with those who left placed as leavers', () => {
    const got: { ranked: boolean; players: { id: string; finished?: boolean; bot: number }[]; tournament?: unknown }[] = []
    let now = T0, saved: unknown = 'untouched'
    const io = { send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: (s: unknown) => { saved = s }, record: (r: never) => { got.push(r) } }
    const core = new RoomCore(io as never, { match: createMatch('ABCDE', 42), emptySince: now })
    core.hello('a', 'Ann', now)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'addBot', skill: 1 } }), now)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), now)
    core.close('a', now)
    core.alarm(now + 60_000)
    expect(got.length).toBe(0)
    now += 11 * 60_000
    core.alarm(now)
    expect(saved).toBeNull()
    expect(got.length).toBe(1)
    expect(got[0].ranked).toBe(true)
    expect(got[0].players.find(p => p.id === 'a')!.finished).toBe(false)
  })
  it('still sends someone through when it was a tournament duel: the one with the better score', () => {
    const got: { tournament?: { winner: string } }[] = []
    const io = { send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: () => {}, record: (r: never) => { got.push(r) } }
    const m = createMatch('ABCDE', 42)
    const core = new RoomCore(io as never, { match: m, emptySince: T0 })
    core.hello('a', 'Ann', T0); core.hello('b', 'Bob', T0)
    core.receive('a', JSON.stringify({ t: 'act', action: { a: 'start' } }), T0)
    m.config.tournament = { code: 'CUP01', round: 0, slot: 0 }
    m.players.find(p => p.id === 'b')!.score = 40
    core.close('a', T0); core.close('b', T0)
    core.alarm(T0 + 11 * 60_000)
    expect(got.length).toBe(1)
    expect(got[0].tournament?.winner).toBe('b')
  })
  it('writes nothing for a room that emptied in the lobby', () => {
    const got: unknown[] = []
    const io = { send: () => {}, broadcast: () => {}, setAlarm: () => {}, save: () => {}, record: (r: unknown) => { got.push(r) } }
    const core = new RoomCore(io as never, { match: createMatch('ABCDE', 42), emptySince: T0 })
    core.hello('a', 'Ann', T0)
    core.close('a', T0)
    core.alarm(T0 + 11 * 60_000)
    expect(got.length).toBe(0)
  })
})

describe('seasons', () => {
  it('turns over with the calendar month, in UTC', async () => {
    const { seasonOf } = await import('../src/shared/ranking')
    expect(seasonOf(Date.UTC(2026, 11, 1))).toBe(seasonOf(Date.UTC(2026, 11, 31, 23, 59)))
    expect(seasonOf(Date.UTC(2027, 0, 1))).toBe(seasonOf(Date.UTC(2026, 11, 31)) + 1)
  })
  it('names the season as a year and a month', async () => {
    const { seasonOf, seasonLabel } = await import('../src/shared/ranking')
    expect(seasonLabel(seasonOf(Date.UTC(2026, 11, 24)))).toBe('2026-12')
    expect(seasonLabel(seasonOf(Date.UTC(2027, 0, 2)))).toBe('2027-01')
  })
})
