import { describe, expect, it } from 'vitest'
import { waitOf } from '../src/client/ui/waitBar'

describe('the bar that keeps a seat in sight while the player looks at something else', () => {
  const seat = (id: string, connected = true) => ({ id, connected })
  const table = { phase: 'lobby', config: { queue: 'skirmish' }, players: [seat('a'), seat('b'), seat('c')] }

  it('says which kind of table it is and how many are seated', () => {
    expect(waitOf(table, 'a')).toEqual({ kind: 'skirmish', seated: 3, seats: 4, stage: 'short' })
  })
  it('does not count a seat whose player has dropped for a moment', () => {
    expect(waitOf({ ...table, players: [seat('a'), seat('b', false), seat('c')] }, 'a')?.seated).toBe(2)
  })
  it('carries the moment the game starts once the countdown runs', () => {
    expect(waitOf({ ...table, startsAt: 5000 }, 'a')).toMatchObject({ stage: 'count', at: 5000 })
  })
  it('turns into the roll-call until this player has answered it', () => {
    expect(waitOf({ ...table, startsAt: 5000, check: { until: 9000, here: ['b'] } }, 'a')).toMatchObject({ stage: 'call', at: 9000 })
    expect(waitOf({ ...table, check: { until: 9000, here: ['a', 'b'] } }, 'a')).toMatchObject({ stage: 'answered', at: 9000, here: 2 })
  })
  it('is not there without a seat at an open game that has yet to begin', () => {
    expect(waitOf(null, 'a')).toBeNull()
    expect(waitOf(table, 'z')).toBeNull()
    expect(waitOf({ ...table, phase: 'playing' }, 'a')).toBeNull()
    expect(waitOf({ ...table, config: {} }, 'a')).toBeNull()
    expect(waitOf({ ...table, config: { queue: 'no such kind' } }, 'a')).toBeNull()
  })
})
