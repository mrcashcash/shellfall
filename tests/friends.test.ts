import { describe, expect, it } from 'vitest'
import { MAX_FRIENDS, friendLists, linkOf, mayAdd } from '../src/shared/friends'

const A = 'a'.repeat(16), B = 'b'.repeat(16), C = 'c'.repeat(16), D = 'd'.repeat(16)

describe('how two accounts stand to each other', () => {
  it('is friendship only when each has asked for the other', () => {
    expect(linkOf(false, false)).toBe('none')
    expect(linkOf(true, false)).toBe('asked')
    expect(linkOf(false, true)).toBe('asking')
    expect(linkOf(true, true)).toBe('friends')
  })
})

describe('the lists a player sees', () => {
  it('sorts everyone into friends, those asking, and those asked', () => {
    expect(friendLists([B, C], [B, D])).toEqual({ friends: [B], asked: [C], asking: [D] })
  })
  it('is empty for someone with nobody', () => {
    expect(friendLists([], [])).toEqual({ friends: [], asked: [], asking: [] })
  })
})

describe('who may be added', () => {
  const names = { [A]: 'ann', [B]: 'bob' }
  it('is another account, by an account', () => {
    expect(mayAdd(A, B, names, 0)).toBeNull()
  })
  it('is never oneself, a guest, or by a guest', () => {
    expect(mayAdd(A, A, names, 0)).toBe('self')
    expect(mayAdd(A, C, names, 0)).toBe('guest')
    expect(mayAdd(C, A, names, 0)).toBe('login')
  })
  it('is nobody once the list is full, and nothing that is not an id', () => {
    expect(mayAdd(A, B, names, MAX_FRIENDS)).toBe('full')
    expect(mayAdd(A, 'nope', names, 0)).toBe('guest')
  })
})
