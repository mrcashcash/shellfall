import { describe, expect, it } from 'vitest'
import { SYSTEM, apply, createMatch, publicView, type Match } from '../src/shared/match'
import { CHECK_MS, FULL_WAIT, MIN_WAIT, QUEUES, queueOf, seatAt, startTime } from '../src/shared/queue'

const T0 = 1_000_000
function table(id: 'duel' | 'skirmish' | 'battle', ...ids: string[]): Match {
  const m = createMatch('ABCDE', 7)
  apply(m, SYSTEM, { a: 'queue', id }, T0)
  for (const p of ids) apply(m, SYSTEM, { a: 'join', id: p, name: p.toUpperCase() }, T0)
  return m
}
const tick = (m: Match, now: number) => apply(m, SYSTEM, { a: 'timeout' }, now)

describe('open games: the rules', () => {
  it('has three sizes, from a duel to a full eight', () => {
    expect(QUEUES.map(q => q.seats)).toEqual([2, 4, 8])
    for (const q of QUEUES) expect(q.min).toBeGreaterThanOrEqual(2)
    expect(queueOf('nope')).toBeUndefined()
  })
  it('does not count down below the least a game needs', () => {
    expect(startTime(queueOf('battle')!, 2, undefined, T0)).toBeUndefined()
    expect(startTime(queueOf('battle')!, 2, T0 + 5000, T0)).toBeUndefined()
  })
  it('counts a minute down from the moment enough are seated, and does not start over when another sits', () => {
    const q = queueOf('skirmish')!
    expect(startTime(q, 2, undefined, T0)).toBe(T0 + MIN_WAIT)
    expect(startTime(q, 3, T0 + MIN_WAIT, T0 + 20_000)).toBe(T0 + MIN_WAIT)
  })
  it('a full table starts in ten seconds, never later than it already would', () => {
    const q = queueOf('skirmish')!
    expect(startTime(q, 4, T0 + MIN_WAIT, T0 + 1000)).toBe(T0 + 1000 + FULL_WAIT)
    expect(startTime(q, 4, T0 + 3000, T0 + 1000)).toBe(T0 + 3000)
  })
  it('seats a player at the fullest table of the kind asked for', () => {
    const rooms = [
      { code: 'AAAAA', players: 1, seats: 4, queue: 'skirmish' }, { code: 'BBBBB', players: 3, seats: 4, queue: 'skirmish' },
      { code: 'CCCCC', players: 1, seats: 2, queue: 'duel' }, { code: 'DDDDD', players: 4, seats: 4, queue: 'skirmish' }, { code: 'EEEEE', players: 2, seats: 8 },
    ]
    expect(seatAt(rooms, 'skirmish')).toBe('BBBBB')
    expect(seatAt(rooms, 'skirmish', ['BBBBB'])).toBe('AAAAA')
    expect(seatAt(rooms, 'battle')).toBeNull()
  })
})

describe('open games: in a room', () => {
  it('has no host, so nobody can change it or start it by hand', () => {
    const m = table('skirmish', 'a', 'b')
    expect(m.hostId).toBe('')
    expect(apply(m, 'a', { a: 'start' }, T0)[0]).toMatchObject({ e: 'reject' })
    expect(apply(m, 'a', { a: 'addBot', skill: 1 }, T0)[0]).toMatchObject({ e: 'reject' })
    expect(m.config.open).toBe(true)
  })
  it('seats no more than its size', () => {
    const m = table('duel', 'a', 'b')
    expect(apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0)[0]).toMatchObject({ e: 'reject', why: 'room is full' })
  })
  it('counts down once enough are seated and stops if they leave', () => {
    const m = table('battle', 'a', 'b')
    expect(m.startsAt).toBeUndefined()
    apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + 1000)
    expect(m.startsAt).toBe(T0 + 1000 + MIN_WAIT)
    expect(publicView(m, T0, false).startsAt).toBe(T0 + 1000 + MIN_WAIT)
    apply(m, SYSTEM, { a: 'leave', id: 'c' }, T0 + 2000)
    expect(m.startsAt).toBeUndefined()
  })
  it('asks who is there when the count runs out, and begins the moment all have answered', () => {
    const m = table('duel', 'a', 'b')
    expect(m.startsAt).toBe(T0 + FULL_WAIT)
    tick(m, T0 + FULL_WAIT)
    expect(m.phase).toBe('lobby')
    expect(m.check).toEqual({ until: T0 + FULL_WAIT + CHECK_MS, here: [] })
    apply(m, 'a', { a: 'here' }, T0 + FULL_WAIT + 1000)
    expect(m.phase).toBe('lobby')
    apply(m, 'b', { a: 'here' }, T0 + FULL_WAIT + 2000)
    expect(m.phase).not.toBe('lobby')
    expect(m.check).toBeUndefined()
    expect(m.startsAt).toBeUndefined()
  })
  it('drops whoever did not answer and plays with the rest when they are still enough', () => {
    const m = table('skirmish', 'a', 'b', 'c')
    tick(m, m.startsAt!)
    const until = m.check!.until
    apply(m, 'a', { a: 'here' }, until - 5000)
    apply(m, 'b', { a: 'here' }, until - 4000)
    tick(m, until)
    expect(m.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(m.phase).not.toBe('lobby')
  })
  it('goes back to waiting when too few answered', () => {
    const m = table('duel', 'a', 'b')
    tick(m, m.startsAt!)
    const until = m.check!.until
    apply(m, 'a', { a: 'here' }, until - 5000)
    tick(m, until)
    expect(m.phase).toBe('lobby')
    expect(m.players.map(p => p.id)).toEqual(['a'])
    expect(m.check).toBeUndefined()
    expect(m.startsAt).toBeUndefined()
  })
  it('takes no new player while it is asking who is there', () => {
    const m = table('skirmish', 'a', 'b')
    tick(m, m.startsAt!)
    expect(apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, m.check!.until - 1)[0]).toMatchObject({ e: 'reject' })
  })
  it('counts down again after a match when the players stay', () => {
    const m = table('duel', 'a', 'b')
    tick(m, m.startsAt!)
    apply(m, 'a', { a: 'here' }, T0 + 11_000); apply(m, 'b', { a: 'here' }, T0 + 11_000)
    m.phase = 'over'
    apply(m, 'a', { a: 'vote', again: true }, T0 + 500_000)
    apply(m, 'b', { a: 'vote', again: true }, T0 + 500_000)
    expect(m.phase).toBe('lobby')
    expect(m.startsAt).toBe(T0 + 500_000 + FULL_WAIT)
  })
})

describe('open games: people going during the roll-call', () => {
  it('does not begin with too few when the last one left answers', () => {
    const m = table('duel', 'a', 'b')
    tick(m, m.startsAt!)
    apply(m, SYSTEM, { a: 'leave', id: 'b' }, T0 + 12_000)
    const fx = apply(m, 'a', { a: 'here' }, T0 + 13_000)
    expect(fx.some(e => e.e === 'reject')).toBe(false)
    expect(m.phase).toBe('lobby')
    expect(m.check).toBeUndefined()
    expect(m.startsAt).toBeUndefined()
  })
  it('gives a seat back to someone who reloaded during the roll-call', () => {
    const m = table('duel', 'a', 'b')
    tick(m, m.startsAt!)
    apply(m, SYSTEM, { a: 'leave', id: 'b' }, T0 + 12_000)
    expect(apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, T0 + 13_000).some(e => e.e === 'reject')).toBe(false)
    expect(m.players.map(p => p.id)).toEqual(['a', 'b'])
  })
  it('forgets the roll-call when everyone has gone', () => {
    const m = table('duel', 'a', 'b')
    tick(m, m.startsAt!)
    apply(m, SYSTEM, { a: 'leave', id: 'a' }, T0 + 12_000)
    apply(m, SYSTEM, { a: 'leave', id: 'b' }, T0 + 12_000)
    expect(m.check).toBeUndefined()
    expect(apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + 13_000).some(e => e.e === 'reject')).toBe(false)
  })
})

describe('open games: an answer goes with the seat', () => {
  it('forgets the answer of someone who left during the roll-call', () => {
    const m = table('skirmish', 'a', 'b', 'c')
    tick(m, m.startsAt!)
    apply(m, 'c', { a: 'here' }, T0 + 61_000)
    apply(m, SYSTEM, { a: 'leave', id: 'c' }, T0 + 62_000)
    expect(m.check!.here).toEqual([])
  })
})
