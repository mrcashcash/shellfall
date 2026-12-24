import { describe, expect, it } from 'vitest'
import { clock, openStage, waitingAt } from '../src/client/ui/openGame'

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
