import { describe, expect, it } from 'vitest'
import { SYSTEM, apply, createMatch, publicView, type Match } from '../src/shared/match'
import { CHECK_MS, FILL_WAIT, FULL_WAIT, MAX_WATCH, MIN_WAIT, QUEUES, SEAT_GRACE, mayJoin, modeOfDay, queueOf, seatAt, shown, startTime } from '../src/shared/queue'
import { dayOf } from '../src/shared/daily'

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
    expect(QUEUES.slice(0, 3).map(q => q.seats)).toEqual([2, 4, 8])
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

describe('open games: starting against bots', () => {
  it('tells a table with too few when its players may ask, two minutes after the first sat down', () => {
    const m = table('battle', 'a')
    expect(publicView(m, T0, false).fillAt).toBe(T0 + FILL_WAIT)
    apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, T0 + 50_000)
    expect(publicView(m, T0, false).fillAt).toBe(T0 + FILL_WAIT)
    apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + 60_000)
    expect(publicView(m, T0, false).fillAt).toBeUndefined()
  })
  it('counts the two minutes afresh once the table has been empty', () => {
    const m = table('duel', 'a')
    apply(m, SYSTEM, { a: 'leave', id: 'a' }, T0 + 1000)
    apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, T0 + 90_000)
    expect(publicView(m, T0, false).fillAt).toBe(T0 + 90_000 + FILL_WAIT)
  })
  it('refuses before that time, to someone not seated, and when enough are seated', () => {
    const m = table('battle', 'a', 'b')
    expect(apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT - 1)[0]).toMatchObject({ e: 'reject' })
    expect(apply(m, 'z', { a: 'fill' }, T0 + FILL_WAIT)[0]).toMatchObject({ e: 'reject' })
    expect(m.phase).toBe('lobby')
    expect(m.players).toHaveLength(2)
    apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + FILL_WAIT)
    expect(apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT + 1)[0]).toMatchObject({ e: 'reject' })
  })
  it('is refused in a room that is not an open game', () => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    expect(apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT)[0]).toMatchObject({ e: 'reject' })
  })
  it('adds steady bots up to the least the kind needs and begins at once, with no roll-call', () => {
    const m = table('battle', 'a')
    expect(apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT).some(e => e.e === 'reject')).toBe(false)
    expect(m.players.map(p => p.bot)).toEqual([0, 2, 2])
    expect(m.phase).not.toBe('lobby')
    expect(m.check).toBeUndefined()
    expect(publicView(m, T0, false).fillAt).toBeUndefined()
  })
  it('evens the sides of a table played in teams', () => {
    const m = table('battle', 'a', 'b')
    m.config.teams = true
    for (const p of m.players) p.team = 0
    expect(apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT).some(e => e.e === 'reject')).toBe(false)
    // two bots make it four; who is on which side is settled by rank as it begins
    expect(m.players.map(p => p.bot)).toEqual([0, 0, 2, 2])
    expect(m.players.filter(p => p.team === 0)).toHaveLength(2)
    expect(m.players.filter(p => p.team === 1)).toHaveLength(2)
  })
  it('sends the bots away when the table goes back to waiting, and lets one player ask for the next game', () => {
    const m = table('duel', 'a')
    apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT)
    m.phase = 'over'
    apply(m, 'a', { a: 'vote', again: true }, T0 + 500_000)
    expect(m.phase).toBe('lobby')
    expect(m.players.map(p => p.id)).toEqual(['a'])
    expect(publicView(m, T0, false).fillAt).toBe(T0 + 500_000 + FILL_WAIT)
  })
})

describe('open games: a seat survives a short drop', () => {
  const drop = (m: Match, id: string, now: number) => apply(m, SYSTEM, { a: 'connected', id, on: false }, now)
  it('keeps the seat of someone whose connection went, but does not count them as seated', () => {
    const m = table('duel', 'a', 'b')
    drop(m, 'b', T0 + 1000)
    expect(m.players.map(p => [p.id, p.connected])).toEqual([['a', true], ['b', false]])
    expect(m.startsAt).toBeUndefined()
    expect(apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + 2000)[0]).toMatchObject({ e: 'reject', why: 'room is full' })
  })
  it('is as if they never left when they are back in time', () => {
    const m = table('skirmish', 'a', 'b')
    const colour = m.players[1].color
    drop(m, 'b', T0 + 1000)
    apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, T0 + 1000 + SEAT_GRACE - 1)
    tick(m, T0 + 1000 + SEAT_GRACE)
    expect(m.players.map(p => [p.id, p.connected, p.color])).toEqual([['a', true, m.players[0].color], ['b', true, colour]])
    expect(m.startsAt).toBe(T0 + 1000 + SEAT_GRACE - 1 + MIN_WAIT)
  })
  it('gives the seat up when the twenty seconds pass', () => {
    const m = table('duel', 'a', 'b')
    drop(m, 'b', T0 + 1000)
    tick(m, T0 + 1000 + SEAT_GRACE - 1)
    expect(m.players).toHaveLength(2)
    tick(m, T0 + 1000 + SEAT_GRACE)
    expect(m.players.map(p => p.id)).toEqual(['a'])
    expect(apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + 30_000).some(e => e.e === 'reject')).toBe(false)
  })
  it('still takes the seat away at once from someone who leaves on purpose', () => {
    const m = table('duel', 'a', 'b')
    apply(m, SYSTEM, { a: 'leave', id: 'b' }, T0 + 1000)
    expect(m.players.map(p => p.id)).toEqual(['a'])
  })
  it('leaves out of the match whoever is still away when the roll-call ends', () => {
    const m = table('skirmish', 'a', 'b', 'c')
    tick(m, m.startsAt!)
    const until = m.check!.until
    apply(m, 'c', { a: 'here' }, until - 9000)
    drop(m, 'c', until - 8000)
    apply(m, 'a', { a: 'here' }, until - 7000)
    apply(m, 'b', { a: 'here' }, until - 6000)
    expect(m.phase).toBe('lobby')
    tick(m, until)
    expect(m.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(m.phase).not.toBe('lobby')
  })
  it('begins as soon as a held seat is given up, when everyone else has answered', () => {
    const m = table('skirmish', 'a', 'b', 'c')
    drop(m, 'c', m.startsAt! - 1000)
    const gone = m.startsAt! - 1000 + SEAT_GRACE
    tick(m, m.startsAt!)
    apply(m, 'a', { a: 'here' }, gone - 5000)
    apply(m, 'b', { a: 'here' }, gone - 4000)
    expect(m.phase).toBe('lobby')
    tick(m, gone)
    expect(m.players.map(p => p.id)).toEqual(['a', 'b'])
    expect(m.phase).not.toBe('lobby')
  })
  it('does not begin against bots while a seat is kept for someone who dropped, and begins without them once it is given up', () => {
    const m = table('battle', 'a', 'b')
    const gone = T0 + FILL_WAIT - 1000 + SEAT_GRACE
    drop(m, 'b', T0 + FILL_WAIT - 1000)
    expect(publicView(m, T0, false).fillAt).toBeUndefined()
    expect(apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT)[0]).toMatchObject({ e: 'reject' })
    expect(m.players.map(p => p.id)).toEqual(['a', 'b'])
    tick(m, gone)
    expect(publicView(m, T0, false).fillAt).toBe(T0 + FILL_WAIT)
    apply(m, 'a', { a: 'fill' }, gone)
    expect(m.players.map(p => p.id)).toEqual(['a', 'bot1', 'bot2'])
  })
  it('lets a player give up their own seat at once, and nobody else\'s', () => {
    const m = table('duel', 'a', 'b')
    expect(apply(m, 'a', { a: 'leave', id: 'b' }, T0 + 1000)[0]).toMatchObject({ e: 'reject' })
    expect(m.players).toHaveLength(2)
    expect(apply(m, 'b', { a: 'leave', id: 'b' }, T0 + 1000).some(e => e.e === 'reject')).toBe(false)
    expect(m.players.map(p => p.id)).toEqual(['a'])
    expect(m.away).toBeUndefined()
    expect(apply(m, SYSTEM, { a: 'join', id: 'c', name: 'C' }, T0 + 2000).some(e => e.e === 'reject')).toBe(false)
  })
  it('takes a leave only from the system once the match is on, and in a room that is not an open game', () => {
    const m = table('duel', 'a', 'b')
    m.phase = 'playing'
    expect(apply(m, 'b', { a: 'leave', id: 'b' }, T0 + 1000)[0]).toMatchObject({ e: 'reject' })
    const room = createMatch('ABCDE', 7)
    apply(room, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    expect(apply(room, 'a', { a: 'leave', id: 'a' }, T0)[0]).toMatchObject({ e: 'reject' })
  })
  it('changes nothing outside open games', () => {
    const m = createMatch('ABCDE', 7)
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0)
    apply(m, SYSTEM, { a: 'join', id: 'b', name: 'B' }, T0)
    drop(m, 'b', T0 + 1000)
    expect(m.players.map(p => p.id)).toEqual(['a'])
  })
})

describe('open games: more kinds', () => {
  const seat = (m: Match, ...ids: string[]) => { for (const p of ids) apply(m, SYSTEM, { a: 'join', id: p, name: p.toUpperCase() }, T0) }
  const kind = (id: string, ...ids: string[]) => { const m = createMatch('ABCDE', 7); apply(m, SYSTEM, { a: 'queue', id }, T0); seat(m, ...ids); return m }
  /** runs the wait and the roll-call out, with everyone answering */
  function begin(m: Match) {
    tick(m, m.startsAt!)
    for (const p of [...m.players]) apply(m, p.id, { a: 'here' }, m.check ? m.check.until - 1 : T0)
  }
  it('adds beginners, two team kinds and the mode of the day after the first three', () => {
    expect(QUEUES.slice(3)).toEqual([
      { id: 'rookie', seats: 4, min: 2, rounds: 3, max: 600 },
      { id: 'pairs', seats: 4, min: 4, rounds: 3, teams: true },
      { id: 'squads', seats: 8, min: 6, rounds: 3, teams: true },
      { id: 'day', seats: 4, min: 2, rounds: 3, mode: 'day' },
    ])
  })
  it('rotates the mode of the day through three, by the UTC day', () => {
    const days = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map(modeOfDay)
    expect(new Set(days.slice(0, 3))).toEqual(new Set(['hill', 'flag', 'bare']))
    expect(days[3]).toBe(days[0])
    expect(modeOfDay('1970-01-01')).toBe('hill')
    expect(modeOfDay('nonsense')).toBe('hill')
  })
  it('keeps the beginners\' table for the unplaced and those under 600 points', () => {
    const q = queueOf('rookie')!
    expect(mayJoin(q, undefined)).toBe(true)
    expect(mayJoin(q, { placed: false, points: 1000 })).toBe(true)
    expect(mayJoin(q, { placed: true, points: 599 })).toBe(true)
    expect(mayJoin(q, { placed: true, points: 600 })).toBe(false)
    expect(mayJoin(queueOf('battle')!, { placed: true, points: 2000 })).toBe(true)
  })
  it('plays the mode of the day at its table, whatever day the table was made', () => {
    const m = kind('day')
    expect(m.config.mode).toBe(modeOfDay(dayOf(T0)))
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0 + 86_400_000)
    expect(m.config.mode).toBe(modeOfDay(dayOf(T0 + 86_400_000)))
    expect(m.config.mode).not.toBe(modeOfDay(dayOf(T0)))
    expect(kind('skirmish').config.mode).toBe('classic')
  })
  it('uses the mode presets at open tables and changes them when the daily rotation changes', () => {
    const m = createMatch('ABCDE', 5)
    const today = modeOfDay(dayOf(T0)), tomorrow = modeOfDay(dayOf(T0 + 86_400_000))
    m.config.balance = { modes: { [today]: { rounds: 7, cash: 900 }, [tomorrow]: { turnSecs: 65, cash: 2400 } } }
    apply(m, SYSTEM, { a: 'queue', id: 'day' }, T0)
    expect(m.config).toMatchObject({ mode: today, rounds: 7, turnSecs: 40, cash: 900 })
    apply(m, SYSTEM, { a: 'join', id: 'a', name: 'A' }, T0 + 86_400_000)
    expect(m.config).toMatchObject({ mode: tomorrow, rounds: 3, turnSecs: 65, cash: 2400 })
    expect(m.players[0].money).toBe(2400)
  })
  it('seats a team kind in two sides, and needs all four for 2 v 2', () => {
    const m = kind('pairs', 'a', 'b', 'c')
    expect(m.config.teams).toBe(true)
    expect(m.startsAt).toBeUndefined()
    seat(m, 'd')
    expect(m.startsAt).toBe(T0 + FULL_WAIT)
    begin(m)
    expect(m.phase).toBe('playing')
    expect(m.players.filter(p => p.team === 0)).toHaveLength(2)
    expect(kind('skirmish', 'a').config.teams).toBe(false)
  })
  it('balances the sides by rank points when the game begins: the two strongest are not together', () => {
    const m = kind('squads', 'a', 'b', 'c', 'd', 'e', 'f')
    // as seated, a c e are one side: put the strong ones all there
    const points: Record<string, number> = { a: 1500, c: 1400, e: 1300, b: 400, d: 350 }
    for (const [id, n] of Object.entries(points)) expect(apply(m, SYSTEM, { a: 'rank', id, points: n }, T0)).not.toContainEqual(expect.objectContaining({ e: 'reject' }))
    expect(m.players.filter(p => p.team === 0).map(p => p.id)).toEqual(['a', 'c', 'e'])
    begin(m)
    expect(m.phase).toBe('playing')
    const side = (t: number) => m.players.filter(p => p.team === t)
    expect(side(0)).toHaveLength(3)
    expect(side(1)).toHaveLength(3)
    // the strongest gets the three weakest, which is as even as these six can be made; f has no rank and counts as a beginner
    const top = m.players.find(p => p.id === 'a')!.team
    expect(side(top!).map(p => p.id).sort()).toEqual(['a', 'b', 'd'])
  })
  it('plays an odd count 4 v 3', () => {
    const m = kind('squads', 'a', 'b', 'c', 'd', 'e', 'f', 'g')
    begin(m)
    expect(m.phase).toBe('playing')
    expect([0, 1].map(t => m.players.filter(p => p.team === t).length).sort()).toEqual([3, 4])
  })
  it('takes a rank only from the room, and forgets it with the seat', () => {
    const m = kind('squads', 'a', 'b')
    expect(apply(m, 'a', { a: 'rank', id: 'a', points: 9999 }, T0)).toEqual([{ e: 'reject', to: 'a', why: 'not allowed' }])
    apply(m, SYSTEM, { a: 'rank', id: 'a', points: 900 }, T0)
    expect(m.rank).toEqual({ a: 900 })
    apply(m, SYSTEM, { a: 'leave', id: 'a' }, T0)
    expect(m.rank).toBeUndefined()
  })
  it('starts a team kind against bots with even sides', () => {
    const m = kind('squads', 'a')
    apply(m, 'a', { a: 'fill' }, T0 + FILL_WAIT)
    expect(m.phase).toBe('playing')
    expect(m.players).toHaveLength(6)
    expect(m.players.filter(p => p.team === 0)).toHaveLength(3)
  })
})

describe('open games: watching', () => {
  const rooms = [
    { code: 'AAAAA', players: 2, seats: 4, queue: 'skirmish', watch: true }, { code: 'BBBBB', players: 1, seats: 4, queue: 'skirmish' },
  ]
  it('never seats a player at a table that is only to be watched', () => {
    expect(seatAt(rooms, 'skirmish')).toBe('BBBBB')
    expect(seatAt(rooms, 'skirmish', ['BBBBB'])).toBeNull()
  })
  it('lists the rooms with a seat, then at most ten to watch, newest first, and no held seats', () => {
    const watch = Array.from({ length: 12 }, (_, i) => ({ code: `W${i}`, players: 4, watch: true }))
    const got = shown([{ code: 'HELD', players: 0 }, ...watch, { code: 'OPEN', players: 1 }], 30)
    expect(got.map(r => r.code)).toEqual(['OPEN', ...watch.slice(0, MAX_WATCH).map(r => r.code)])
    expect(MAX_WATCH).toBe(10)
    expect(shown([{ code: 'A', players: 1 }, { code: 'B', players: 1 }], 1).map(r => r.code)).toEqual(['A'])
  })
})
