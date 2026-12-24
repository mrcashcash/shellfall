import { describe, expect, it } from 'vitest'
import { START_RATING, rate, resultOf, weekOf } from '../src/shared/ranking'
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
  it('is ranked only for two or more humans and no bots, in an ordinary match', () => {
    expect(resultOf(finished(humans('a', 'b'), { a: 1 }), T0)!.ranked).toBe(true)
    const withBot = finished(m => { humans('a', 'b')(m); apply(m, 'a', { a: 'addBot', skill: 1 }, T0) }, { a: 1 })
    expect(resultOf(withBot, T0)!.ranked).toBe(false)
    const range = finished(m => { humans('a')(m); apply(m, 'a', { a: 'config', config: { mode: 'range' } }, T0) }, { a: 1 })
    expect(resultOf(range, T0)!.ranked).toBe(false)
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
  it('moves two equal players apart by the same amount', () => {
    const d = rate({}, [{ id: 'a', place: 1 }, { id: 'b', place: 2 }])
    expect(d.a).toBeGreaterThan(0)
    expect(d.a + d.b).toBe(0)
  })
  it('pays more for beating a stronger player than a weaker one', () => {
    const up = rate({ a: 1000, b: 1400 }, [{ id: 'a', place: 1 }, { id: 'b', place: 2 }]).a
    const down = rate({ a: 1400, b: 1000 }, [{ id: 'a', place: 1 }, { id: 'b', place: 2 }]).a
    expect(up).toBeGreaterThan(down)
    expect(down).toBeGreaterThan(0)
  })
  it('gives nothing for a tie between equals, and sums to zero in a crowd', () => {
    expect(rate({}, [{ id: 'a', place: 1 }, { id: 'b', place: 1 }])).toEqual({ a: 0, b: 0 })
    const d = rate({ a: 1300 }, [{ id: 'a', place: 1 }, { id: 'b', place: 2 }, { id: 'c', place: 3 }, { id: 'd', place: 4 }])
    expect(Math.abs(d.a + d.b + d.c + d.d)).toBeLessThanOrEqual(2)
    expect(d.b).toBeGreaterThan(d.c)
    expect(d.c).toBeGreaterThan(d.d)
    expect(Math.abs(d.d)).toBeLessThanOrEqual(32)
  })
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

describe('seasons', () => {
  it('turns over with the calendar month, in UTC', async () => {
    const { seasonOf } = await import('../src/shared/ranking')
    expect(seasonOf(Date.UTC(2026, 11, 1))).toBe(seasonOf(Date.UTC(2026, 11, 31, 23, 59)))
    expect(seasonOf(Date.UTC(2027, 0, 1))).toBe(seasonOf(Date.UTC(2026, 11, 31)) + 1)
  })
  it('pulls every rating a third of the way back to the start when a season ends', async () => {
    const { regress } = await import('../src/shared/ranking')
    expect(regress(1300)).toBe(1200)
    expect(regress(700)).toBe(800)
    expect(regress(1000)).toBe(1000)
  })
  it('names the season as a year and a month', async () => {
    const { seasonOf, seasonLabel } = await import('../src/shared/ranking')
    expect(seasonLabel(seasonOf(Date.UTC(2026, 11, 24)))).toBe('2026-12')
    expect(seasonLabel(seasonOf(Date.UTC(2027, 0, 2)))).toBe('2027-01')
  })
})
