import { describe, expect, it } from 'vitest'
import { pickRoom, roomLevel } from '../src/shared/quick'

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

describe('quick match by rank', () => {
  const at = (code: string, people: number, level?: number) => ({ code, players: people, people, seats: 8, ...(level === undefined ? {} : { level }) })
  it('prefers a room near the player\'s own rank points over a fuller one far away', () => {
    expect(pickRoom([at('FARRR', 5, 1300), at('NEARR', 2, 520)], [], 600)).toBe('NEARR')
    expect(pickRoom([at('FARRR', 5, 1300), at('NEARR', 2, 520)], [], 1250)).toBe('FARRR')
  })
  it('takes the fullest of the rooms that are near', () => {
    expect(pickRoom([at('AAAAA', 2, 650), at('BBBBB', 4, 500), at('CCCCC', 6, 1400)], [], 600)).toBe('BBBBB')
  })
  it('still joins a far room rather than leave the player alone in a new one', () => {
    expect(pickRoom([at('FARRR', 3, 1400)], [], 300)).toBe('FARRR')
  })
  it('puts a room whose level is not known between the near and the far', () => {
    expect(pickRoom([at('FARRR', 5, 1400), at('BLANK', 2), at('NEARR', 1, 350)], [], 300)).toBe('NEARR')
    expect(pickRoom([at('FARRR', 5, 1400), at('BLANK', 2)], [], 300)).toBe('BLANK')
  })
  it('goes by fullness alone when the player\'s points are not known, or are nonsense', () => {
    expect(pickRoom([at('FARRR', 5, 1400), at('NEARR', 2, 350)])).toBe('FARRR')
    expect(pickRoom([at('FARRR', 5, 1400), at('NEARR', 2, 350)], [], NaN)).toBe('FARRR')
  })
  it('keeps plain rules ahead of rank', () => {
    expect(pickRoom([{ ...at('ODDDD', 3, 600), custom: true }, at('PLAIN', 1, 1400)], [], 600)).toBe('PLAIN')
  })
})

describe('the level a room is listed at', () => {
  it('is the average of its people, someone without a rank counting as a beginner', () => {
    expect(roomLevel(['a', 'b'], { a: { placed: true, points: 900 }, b: { placed: true, points: 500 } })).toBe(700)
    expect(roomLevel(['a', 'b'], { a: { placed: true, points: 900 } })).toBe(600)
    expect(roomLevel(['a'], { a: { placed: false, points: 0 } })).toBe(300)
  })
  it('is not known for a room with nobody in it', () => {
    expect(roomLevel([], {})).toBeUndefined()
  })
})
