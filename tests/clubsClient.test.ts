import { describe, expect, it } from 'vitest'
import { cleanTag, formProblem, mayRemove } from '../src/client/clubs'
import { cleanClub } from '../src/client/ranks'

describe('club tag as typed', () => {
  it('is upper case letters and digits, four at most', () => {
    expect(cleanTag('ab-c1 de')).toBe('ABC1')
    expect(cleanTag(' x ')).toBe('X')
  })
})

describe('the start-a-club form', () => {
  it('wants a name of 3 to 24 and a tag of 2 to 4', () => {
    expect(formProblem('  ab ', 'ABC')).toBe('club.new.badName')
    expect(formProblem('x'.repeat(25), 'ABC')).toBe('club.new.badName')
    expect(formProblem('Night Owls', 'A')).toBe('club.new.badTag')
    expect(formProblem('Night Owls', 'OWL')).toBeNull()
  })
})

describe('who may remove whom', () => {
  it('lets the owner remove anyone else, an officer only members, a member nobody', () => {
    expect(mayRemove('owner', 'officer')).toBe(true)
    expect(mayRemove('owner', 'member')).toBe(true)
    expect(mayRemove('owner', 'owner')).toBe(false)
    expect(mayRemove('officer', 'member')).toBe(true)
    expect(mayRemove('officer', 'officer')).toBe(false)
    expect(mayRemove('officer', 'owner')).toBe(false)
    expect(mayRemove('member', 'member')).toBe(false)
  })
})

describe('the club part of a rank answer', () => {
  it('keeps a well shaped tag and colour', () => {
    expect(cleanClub({ tag: 'OWL', clubColour: 3 })).toEqual({ tag: 'OWL', clubColour: 3 })
  })
  it('drops anything else, since the tag is shown and the colour picks from a list', () => {
    expect(cleanClub({ tag: '<b>', clubColour: 3 })).toEqual({})
    expect(cleanClub({ tag: 'OWL', clubColour: 9 })).toEqual({ tag: 'OWL' })
    expect(cleanClub({ tag: 'owl' })).toEqual({})
    expect(cleanClub(null)).toEqual({})
  })
})
