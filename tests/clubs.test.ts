import { describe, expect, it } from 'vitest'
import { CLUB_BEST, CLUB_ID, GOAL_REWARD, RECENT_SHOWN, MAX_INVITES, MAX_MEMBERS, POSTS_KEPT, POSTS_SHOWN, POST_GAP_MS, cleanClubName, cleanPost, cleanTag, clubPoints, goalTarget, goodColour, heir, inRooms, mayAnswer, mayInvite, mayKick, mayRule, mayUnpost, nameKey, newClubId, recentMatches } from '../src/shared/clubs'

describe('a club name', () => {
  it('is kept as typed, with the ends and doubled spaces taken off', () => {
    expect(cleanClubName('  Night   Owls ')).toBe('Night Owls')
  })
  it('loses anything that could be markup or a control character', () => {
    expect(cleanClubName('<b>Owls</b>\u0007')).toBe('bOwls/b')
  })
  it('is three to twenty-four characters once cleaned', () => {
    expect(cleanClubName(' ab ')).toBeNull()
    expect(cleanClubName('abc')).toBe('abc')
    expect(cleanClubName('x'.repeat(24))).toBe('x'.repeat(24))
    expect(cleanClubName('x'.repeat(25))).toBeNull()
  })
  it('is nothing when it is not text', () => {
    expect(cleanClubName(42)).toBeNull()
    expect(cleanClubName(undefined)).toBeNull()
  })
  it('is the same club whatever the capitals', () => {
    expect(nameKey('Night Owls')).toBe(nameKey('NIGHT owls'))
  })
})

describe('a club tag', () => {
  it('is two to four letters or digits, kept in capitals', () => {
    expect(cleanTag('owl')).toBe('OWL')
    expect(cleanTag(' a1 ')).toBe('A1')
    expect(cleanTag('ABCD')).toBe('ABCD')
  })
  it('is refused when too short, too long, or holding anything else', () => {
    expect(cleanTag('a')).toBeNull()
    expect(cleanTag('abcde')).toBeNull()
    expect(cleanTag('a b')).toBeNull()
    expect(cleanTag('é1')).toBeNull()
    expect(cleanTag(null)).toBeNull()
  })
})

describe('a club colour', () => {
  it('is one of the eight seats of the palette', () => {
    expect(goodColour(0)).toBe(true)
    expect(goodColour(7)).toBe(true)
    expect(goodColour(8)).toBe(false)
    expect(goodColour(-1)).toBe(false)
    expect(goodColour(1.5)).toBe(false)
    expect(goodColour('1')).toBe(false)
  })
})

describe('a club id', () => {
  it('is short, random and of the one shape', () => {
    const a = newClubId(), b = newClubId()
    expect(CLUB_ID.test(a)).toBe(true)
    expect(a).not.toBe(b)
  })
})

describe('club points', () => {
  const m = (points: number, placed = true) => ({ points, placed })
  it('are nothing when nobody is placed', () => {
    expect(clubPoints([])).toBe(0)
    expect(clubPoints([m(900, false)])).toBe(0)
  })
  it('are the rounded average of the placed members when there are five or fewer', () => {
    expect(clubPoints([m(1000), m(501), m(2000, false)])).toBe(751)
  })
  it('count only the five best', () => {
    expect(CLUB_BEST).toBe(5)
    expect(clubPoints([m(100), m(600), m(500), m(400), m(300), m(200), m(0)])).toBe(400)
  })
})

describe('who takes over when the owner leaves', () => {
  const who = (id: string, role: 'owner' | 'officer' | 'member', since: number) => ({ id, role, since })
  it('is the longest-standing officer', () => {
    expect(heir([who('o', 'owner', 1), who('m', 'member', 2), who('b', 'officer', 9), who('a', 'officer', 5)], 'o')).toBe('a')
  })
  it('is the longest-standing member when there is no officer', () => {
    expect(heir([who('o', 'owner', 1), who('m', 'member', 7), who('n', 'member', 3)], 'o')).toBe('n')
  })
  it('is nobody when the owner was the last one in', () => {
    expect(heir([who('o', 'owner', 1)], 'o')).toBeNull()
  })
})

describe('what a role may do', () => {
  it('lets the owner and officers answer requests', () => {
    expect(mayAnswer('owner')).toBe(true)
    expect(mayAnswer('officer')).toBe(true)
    expect(mayAnswer('member')).toBe(false)
  })
  it('lets the owner remove anyone but the owner', () => {
    expect(mayKick('owner', 'officer')).toBe(true)
    expect(mayKick('owner', 'member')).toBe(true)
    expect(mayKick('owner', 'owner')).toBe(false)
  })
  it('lets an officer remove members only', () => {
    expect(mayKick('officer', 'member')).toBe(true)
    expect(mayKick('officer', 'officer')).toBe(false)
    expect(mayKick('officer', 'owner')).toBe(false)
  })
  it('lets a member remove nobody', () => {
    expect(mayKick('member', 'member')).toBe(false)
  })
  it('keeps roles and settings for the owner', () => {
    expect(mayRule('owner')).toBe(true)
    expect(mayRule('officer')).toBe(false)
    expect(mayRule('member')).toBe(false)
  })
  it('holds a club to thirty', () => {
    expect(MAX_MEMBERS).toBe(30)
  })
})

describe('a line on the club board', () => {
  it('is kept as typed, with the ends taken off and control characters made spaces', () => {
    expect(cleanPost('  gg\tall \n')).toBe('gg all')
  })
  it('is one to two hundred characters: nothing is refused, and the rest of a long one is cut', () => {
    expect(cleanPost('   ')).toBeNull()
    expect(cleanPost('x')).toBe('x')
    expect(cleanPost('x'.repeat(300))).toBe('x'.repeat(200))
  })
  it('is nothing when it is not text', () => {
    expect(cleanPost(7)).toBeNull()
    expect(cleanPost(undefined)).toBeNull()
  })
  it('is taken down by its author, the owner or an officer', () => {
    expect(mayUnpost('member', true)).toBe(true)
    expect(mayUnpost('member', false)).toBe(false)
    expect(mayUnpost('officer', false)).toBe(true)
    expect(mayUnpost('owner', false)).toBe(true)
  })
  it('waits five seconds after the same member\'s last, and the club keeps two hundred', () => {
    expect(POST_GAP_MS).toBe(5000)
    expect(POSTS_KEPT).toBe(200)
    expect(POSTS_SHOWN).toBe(50)
  })
})

describe('the weekly goal', () => {
  it('is three missions a member', () => {
    expect(goalTarget(4)).toBe(12)
    expect(goalTarget(15)).toBe(45)
  })
  it('is never under six nor over forty-five', () => {
    expect(goalTarget(0)).toBe(6)
    expect(goalTarget(1)).toBe(6)
    expect(goalTarget(2)).toBe(6)
    expect(goalTarget(30)).toBe(45)
  })
  it('pays each member a hundred and fifty experience', () => {
    expect(GOAL_REWARD).toBe(150)
  })
})

describe('inviting', () => {
  it('is for the owner and officers', () => {
    expect(mayInvite('owner')).toBe(true)
    expect(mayInvite('officer')).toBe(true)
    expect(mayInvite('member')).toBe(false)
  })
  it('stops at twenty waiting', () => {
    expect(MAX_INVITES).toBe(20)
  })
})

describe("a club's recent matches", () => {
  const row = (at: number, players: unknown, mode = 'classic') => ({ at, mode, players })
  const two = [{ id: 'a', name: 'Ann', place: 2 }, { id: '', name: 'Bot', place: 1, bot: 1 }]
  it('are the newest five, as given, with each player marked member or not', () => {
    const rows = [6, 5, 4, 3, 2, 1].map(at => row(at, two))
    const out = recentMatches(rows, ['a'])
    expect(out.map(m => m.at)).toEqual([6, 5, 4, 3, 2])
    expect(out[0]).toEqual({ at: 6, mode: 'classic', players: [{ name: 'Bot', place: 1, member: false }, { name: 'Ann', place: 2, member: true }] })
    expect(RECENT_SHOWN).toBe(5)
  })
  it('leave out a match of one, which was practice', () => {
    expect(recentMatches([row(2, [{ id: 'a', name: 'Ann', place: 1 }]), row(1, two)], ['a']).map(m => m.at)).toEqual([1])
  })
  it('give away no ids, and survive rubbish', () => {
    expect(JSON.stringify(recentMatches([row(1, two)], ['a']))).not.toContain('"id"')
    expect(recentMatches([row(1, 'x'), row(2, [null, 7])], ['a'])).toEqual([])
    expect(recentMatches([row(1, [{ id: 'a' }, {}])], ['a'])[0].players).toEqual([{ name: 'A player', place: 0, member: true }, { name: 'A player', place: 0, member: false }])
  })
})

describe('who is in a room', () => {
  it('is those of the ids asked that any room holds', () => {
    expect(inRooms(['a', 'b', 'c'], [{ ids: ['a', 'x'] }, {}, { ids: ['c', 'a'] }])).toEqual(['a', 'c'])
    expect(inRooms([], [{ ids: ['a'] }])).toEqual([])
  })
})
