import { describe, expect, it } from 'vitest'
import { pickRoom } from '../src/shared/quick'

const room = (code: string, players: number, more: Partial<{ seats: number; custom: boolean }> = {}) => ({ code, players, seats: 8, ...more })

describe('quick match', () => {
  it('picks the fullest room that still has a seat', () => {
    expect(pickRoom([room('AAAAA', 2), room('BBBBB', 5), room('CCCCC', 8), room('DDDDD', 3)])).toBe('BBBBB')
  })
  it('opens a new room when none has a seat', () => {
    expect(pickRoom([])).toBeNull()
    expect(pickRoom([room('CCCCC', 8)])).toBeNull()
  })
  it('prefers plain rules, so a newcomer is not dropped into something odd', () => {
    expect(pickRoom([room('AAAAA', 6, { custom: true }), room('BBBBB', 2)])).toBe('BBBBB')
    expect(pickRoom([room('AAAAA', 6, { custom: true })])).toBe('AAAAA')
  })
  it('goes by how many people are there, not by bots filling the seats', () => {
    expect(pickRoom([{ code: 'BOTSS', players: 7, people: 1, seats: 8 }, { code: 'HUMAN', players: 3, people: 3, seats: 8 }])).toBe('HUMAN')
  })
  it('skips rooms it was told were just tried', () => {
    expect(pickRoom([room('AAAAA', 5), room('BBBBB', 2)], ['AAAAA'])).toBe('BBBBB')
  })
})
