import { describe, expect, it } from 'vitest'
import { clock, firstRing, openStage, sidesOf, sizeNote, waitingAt } from '../src/client/ui/openGame'
import { sameTable } from '../src/client/ui/results'

describe('open games, as the player sees them', () => {
  const rooms = [
    { code: 'AAAAA', players: 1, seats: 4, queue: 'skirmish' },
    { code: 'BBBBB', players: 3, seats: 4, queue: 'skirmish' },
    { code: 'CCCCC', players: 4, seats: 4, queue: 'skirmish' },
    { code: 'DDDDD', players: 5, seats: 8 },
  ]
  it('counts who is waiting at the fullest table of a kind that still has a seat', () => {
    expect(waitingAt(rooms, 'skirmish')).toBe(3)
  })
  it('counts nobody when no table of the kind has a seat, and never a hosted room', () => {
    expect(waitingAt(rooms, 'duel')).toBe(0)
    expect(waitingAt(rooms, 'battle')).toBe(0)
  })
  it('does not count a table that is listed only to be watched', () => {
    expect(waitingAt([{ players: 3, seats: 4, queue: 'skirmish', watch: true }, { players: 1, seats: 4, queue: 'skirmish' }], 'skirmish')).toBe(1)
  })

  it('says in a few words what each kind of table is', () => {
    const q = { rounds: 3 }
    expect(sizeNote({ ...q, id: 'duel', seats: 2, min: 2 }, '2026-12-25')).toEqual({ key: 'open.size.two', args: {} })
    expect(sizeNote({ ...q, id: 'battle', seats: 8, min: 3 }, '2026-12-25')).toEqual({ key: 'open.size.upTo', args: { n: 8 } })
    expect(sizeNote({ ...q, id: 'rookie', seats: 4, min: 2, max: 600 }, '2026-12-25')).toEqual({ key: 'open.size.max', args: { n: 600 } })
    expect(sizeNote({ ...q, id: 'pairs', seats: 4, min: 4, teams: true }, '2026-12-25')).toEqual({ key: 'open.size.exact', args: { n: 4 } })
    expect(sizeNote({ ...q, id: 'squads', seats: 8, min: 6, teams: true }, '2026-12-25')).toEqual({ key: 'open.size.range', args: { min: 6, n: 8 } })
    // the mode of the day is named, and it is one of the three that take turns
    expect(sizeNote({ ...q, id: 'day', seats: 4, min: 2, mode: 'day' }, '2026-12-25').key).toMatch(/^mode\.(hill|flag|bare)\.name$/)
  })

  it('splits a table into its two sides once everyone has one', () => {
    const a = { id: 'a', team: 0 }, b = { id: 'b', team: 1 }, c = { id: 'c', team: 0 }, d: { id: string; team?: number } = { id: 'd' }
    expect(sidesOf([a, b, c])).toEqual([[a, c], [b]])
    expect(sidesOf([a, d])).toBeNull()
    expect(sidesOf([])).toBeNull()
  })

  it('rings once for a roll-call, whichever of the table and the bar asks first, and again for the next one', () => {
    expect(firstRing(5000)).toBe(true)
    expect(firstRing(5000)).toBe(false)
    expect(firstRing(9000)).toBe(true)
  })

  it('offers the next game at the same table to those who played, and counts who is staying', () => {
    const v = (votes: object | undefined, queue?: string) => ({ config: { queue }, votes, players: [{ id: 'a', bot: 0, connected: true }, { id: 'b', bot: 0, connected: false }, { id: 'bot1', bot: 2, connected: true }] }) as unknown as Parameters<typeof sameTable>[0]
    const votes = { again: 1, of: 2, maps: {}, open: true, mine: { again: true } }
    expect(sameTable(v(votes, 'skirmish'), 'a')).toEqual({ canVote: true, staying: true, count: { n: 1, of: 2 } })
    expect(sameTable(v({ ...votes, mine: undefined }, 'skirmish'), 'watcher')).toEqual({ canVote: false, staying: false, count: { n: 1, of: 2 } })
    expect(sameTable(v(votes, 'skirmish'), 'b')!.canVote).toBe(false)
    // a table of one still offers it: the next game fills from whoever sits down
    expect(sameTable(v({ again: 0, of: 1, maps: {}, open: true }, 'duel'), 'a')).toMatchObject({ canVote: true, count: { n: 0, of: 1 } })
    // a hosted room keeps its vote bar
    expect(sameTable(v(votes), 'a')).toBeNull()
    expect(sameTable(v(undefined, 'skirmish'), 'a')).toBeNull()
  })

  it('writes the time left as minutes and seconds, rounding a started second up', () => {
    expect(clock(42_000)).toBe('0:42')
    expect(clock(60_000)).toBe('1:00')
    expect(clock(4_100)).toBe('0:05')
    expect(clock(-300)).toBe('0:00')
  })

  it('tells the stages of the wait apart', () => {
    expect(openStage({}, 'me')).toBe('short')
    expect(openStage({ startsAt: 5 }, 'me')).toBe('count')
    expect(openStage({ startsAt: 5, check: { until: 9, here: ['you'] } }, 'me')).toBe('call')
    expect(openStage({ check: { until: 9, here: ['you', 'me'] } }, 'me')).toBe('answered')
  })
})
