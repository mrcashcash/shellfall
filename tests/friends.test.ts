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
  it('is another account, by an account that has played with them', () => {
    expect(mayAdd(A, B, names, 0, true)).toBeNull()
  })
  it('is never a stranger: someone neither played with nor already asking', () => {
    expect(mayAdd(A, B, names, 0, false)).toBe('stranger')
    expect(mayAdd(A, B, names, 0)).toBe('stranger')
  })
  it('says the same of a stranger whether or not they are an account, so nobody can learn who is', () => {
    expect(mayAdd(A, C, names, 0, false)).toBe('stranger')
  })
  it('is never oneself, a guest, or by a guest', () => {
    expect(mayAdd(A, A, names, 0, true)).toBe('self')
    expect(mayAdd(A, C, names, 0, true)).toBe('guest')
    expect(mayAdd(C, A, names, 0, true)).toBe('login')
  })
  it('is nobody once the list is full, and nothing that is not an id', () => {
    expect(mayAdd(A, B, names, MAX_FRIENDS, true)).toBe('full')
    expect(mayAdd(A, 'nope', names, 0, true)).toBe('stranger')
  })
})

import { shownName } from '../src/shared/friends'

describe('the name shown for someone on a list', () => {
  it('is their login name only once the two are friends', () => {
    expect(shownName('friends', 'bob', 'Bobby')).toBe('bob')
  })
  it('is the name they played under until then, so asking never gives away a login name', () => {
    expect(shownName('asked', 'bob', 'Bobby')).toBe('Bobby')
    expect(shownName('asking', 'bob', 'Bobby')).toBe('Bobby')
  })
  it('is a plain word when they never played together', () => {
    expect(shownName('asking', 'bob', undefined)).toBe('A player')
  })
})
