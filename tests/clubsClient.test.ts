import { describe, expect, it } from 'vitest'
import { bestOf, cleanChallenges, cleanInvites, cleanPosts, cleanRecent, cleanTag, cleanWars, clubsPath, formProblem, goalOf, invitable, mayRemove, mayUnpost, postFits, recordOf, warAt, warWait } from '../src/client/clubs'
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

describe('the weekly goal as shown', () => {
  it('keeps a well shaped goal and how full its bar is', () => {
    expect(goalOf({ week: '2026-W52', done: 3, target: 12, reward: 150, met: false })).toEqual({ done: 3, target: 12, reward: 150, met: false, share: 0.25 })
  })
  it('never shows more than the target, and reads as met once it is reached', () => {
    expect(goalOf({ done: 20, target: 12, reward: 150, met: true })).toEqual({ done: 12, target: 12, reward: 150, met: true, share: 1 })
  })
  it('is nothing when the server sends none or an odd one', () => {
    expect(goalOf(undefined)).toBeNull()
    expect(goalOf({ done: 'x', target: 12 })).toBeNull()
    expect(goalOf({ done: 1, target: 0 })).toBeNull()
  })
})

describe('the message board', () => {
  it('keeps only well shaped posts', () => {
    const good = { id: 7, by: 'Ada', role: 'officer', mine: true, text: 'hi', at: 5 }
    expect(cleanPosts([good, { id: 'x', text: 'no' }, null, { ...good, id: 8, role: 'king', mine: 1 }])).toEqual([good, { ...good, id: 8, role: '', mine: false }])
    expect(cleanPosts('nope')).toEqual([])
  })
  it('lets the author, the owner and an officer delete a post', () => {
    expect(mayUnpost('member', true)).toBe(true)
    expect(mayUnpost('member', false)).toBe(false)
    expect(mayUnpost('officer', false)).toBe(true)
    expect(mayUnpost('owner', false)).toBe(true)
  })
  it('wants 1 to 200 characters once the ends are trimmed', () => {
    expect(postFits('  ')).toBe(false)
    expect(postFits(' a ')).toBe(true)
    expect(postFits('x'.repeat(200))).toBe(true)
    expect(postFits('x'.repeat(201))).toBe(false)
  })
})

describe('who can be invited', () => {
  const friends = [{ id: 'f1', name: 'Ada' }, { id: 'f2', name: 'Bo' }]
  const met = [{ id: 'm1', name: 'Cy', last: 5 }, { id: 'f1', name: 'Ada', last: 9 }, { id: 'm2', name: 'Di', last: 8 }]
  it('lists friends first, then the people played with, newest first, each once', () => {
    expect(invitable(friends, met, [])).toEqual([{ id: 'f1', name: 'Ada' }, { id: 'f2', name: 'Bo' }, { id: 'm2', name: 'Di' }, { id: 'm1', name: 'Cy' }])
  })
  it('leaves out members and people already invited', () => {
    expect(invitable(friends, met, ['f2', 'm2'])).toEqual([{ id: 'f1', name: 'Ada' }, { id: 'm1', name: 'Cy' }])
  })
  it('takes odd lists as empty and skips entries without an id', () => {
    expect(invitable(null, 'x', [])).toEqual([])
    expect(invitable([{ name: 'No id' }, null], [], [])).toEqual([])
  })
})

describe('invitations received', () => {
  it('keeps only well shaped ones, the colour as a number', () => {
    const good = { id: 'c1', name: 'Night Owls', tag: 'OWL', colour: 3 }
    expect(cleanInvites([good, { id: 'c2', name: 'x' }, null, { ...good, id: 'c3', colour: 'red' }])).toEqual([good, { ...good, id: 'c3', colour: 0 }])
    expect(cleanInvites(undefined)).toEqual([])
  })
})

describe("a club's recent matches", () => {
  const m = (at: number) => ({ at, mode: 'ffa', players: [{ name: 'Bo', place: 2, member: false }, { name: 'Ada', place: 1, member: true }] })
  it('orders each match by place and keeps the newest five', () => {
    const got = cleanRecent([m(1), m(2), m(3), m(4), m(5), m(6)])
    expect(got).toHaveLength(5)
    expect(got[0]).toEqual({ at: 1, mode: 'ffa', players: [{ name: 'Ada', place: 1, member: true }, { name: 'Bo', place: 2, member: false }] })
  })
  it('drops what is not shaped like a match or a player', () => {
    expect(cleanRecent([{ at: 1, mode: 'ffa', players: [] }, { at: 'x', mode: 'ffa', players: [{ name: 'A', place: 1 }] }, null])).toEqual([])
    expect(cleanRecent([{ at: 1, mode: 'ffa', players: [{ name: 'A', place: 1 }, { name: 7, place: 2 }] }])).toEqual([{ at: 1, mode: 'ffa', players: [{ name: 'A', place: 1, member: false }] }])
    expect(cleanRecent('nope')).toEqual([])
  })
})

describe('the best shot of the week', () => {
  it('is kept when it has a name and damage done, whole', () => {
    expect(bestOf({ name: 'Ada', dmg: 87.6, at: 5 })).toEqual({ name: 'Ada', dmg: 88, at: 5 })
  })
  it('is nothing when there is none or it is odd', () => {
    expect(bestOf(null)).toBeNull()
    expect(bestOf({ name: 'Ada', dmg: 0, at: 5 })).toBeNull()
    expect(bestOf({ name: 3, dmg: 9, at: 5 })).toBeNull()
  })
})

describe('club matches', () => {
  const owls = { id: 'c1', name: 'Night Owls', tag: 'OWL', colour: 3 }
  const ch = { id: 'h1', against: owls, size: 3, at: null }
  it('asks for the list in the order wanted', () => {
    expect(clubsPath('', 'points')).toBe('')
    expect(clubsPath('a b', 'points')).toBe('?q=a%20b')
    expect(clubsPath('', 'wins')).toBe('?sort=wins')
    expect(clubsPath('owl', 'wins')).toBe('?q=owl&sort=wins')
  })
  it('reads the day and time typed as a moment to come, none as none, and anything else as wrong', () => {
    const then = new Date(2027, 0, 5, 20, 30).getTime()
    expect(warAt('2027-01-05T20:30', then - 60_000)).toBe(then)
    expect(warAt('  ', then)).toBeNull()
    expect(warAt('soon', then)).toBeUndefined()
    expect(warAt('2027-01-05T20:30', then + 60_000)).toBeUndefined()
    expect(warAt('2027-01-05T20:30', then - 90 * 86_400_000)).toBeUndefined()
  })
  it('keeps only well shaped challenges, and a room code only when it is one', () => {
    const got = cleanChallenges({ incoming: [ch, null, { id: 'h2', size: 2 }, { ...ch, id: 'h3', size: 9 }], outgoing: 'x', agreed: [{ ...ch, at: 5, code: 'ABCDE' }, { ...ch, id: 'h4', at: 'x', code: '<b>' }] })
    expect(got).toEqual({ incoming: [ch], outgoing: [], agreed: [{ ...ch, at: 5, code: 'ABCDE' }, { ...ch, id: 'h4' }] })
    expect(cleanChallenges(null)).toEqual({ incoming: [], outgoing: [], agreed: [] })
  })
  it('keeps the matches played, a club that is gone with no name, the newest ten', () => {
    const gone = { at: 2, against: { id: '', name: '', tag: '', colour: 0 }, won: null }
    expect(cleanWars([{ at: 9, against: owls, won: true }, gone, { at: 'x', against: owls, won: false }, { at: 1, against: owls, won: 'yes' }, null]))
      .toEqual([{ at: 9, against: owls, won: true }, gone, { at: 1, against: owls, won: null }])
    expect(cleanWars(Array.from({ length: 12 }, (_, i) => ({ at: i, against: owls, won: false })))).toHaveLength(10)
    expect(cleanWars('nope')).toEqual([])
  })
  it('reads a record as whole numbers, nothing as none', () => {
    expect(recordOf({ wins: 3, losses: 1 })).toEqual({ wins: 3, losses: 1 })
    expect(recordOf({ wins: 'x' })).toEqual({ wins: 0, losses: 0 })
    expect(recordOf(null)).toEqual({ wins: 0, losses: 0 })
  })
  it('says why a club match cannot start yet', () => {
    expect(warWait([])).toBe('lobby.war.needBoth')
    expect(warWait([{ team: 0 }, { team: 0 }])).toBe('lobby.war.needBoth')
    expect(warWait([{ team: 0 }, { team: 0 }, { team: 1 }])).toBe('lobby.war.uneven')
    expect(warWait([{ team: 0 }, { team: 1 }])).toBe('lobby.war.two')
    expect(warWait([{ team: 0 }, { team: 1 }, { team: 0 }, { team: 1 }])).toBeNull()
  })
})
