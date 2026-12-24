import { describe, expect, it } from 'vitest'
import { PLACEMENT, TIERS, rankChange, rankOf, rankPoints, tierLevel } from '../src/shared/tiers'
import { en } from '../src/client/lang/en'

/** a settled player whose rank points come out as given */
const at = (points: number) => ({ r: points + 120, rd: 60 })

describe('rank points', () => {
  it('are the cautious figure: the estimate less twice the doubt, never below nothing', () => {
    expect(rankPoints({ r: 1000, rd: 350 })).toBe(300)
    expect(rankPoints({ r: 1000, rd: 60 })).toBe(880)
    expect(rankPoints({ r: 200, rd: 350 })).toBe(0)
  })
})

describe('tiers', () => {
  it('begin where the table says', () => {
    expect(TIERS.map(t => [t.id, t.from])).toEqual([['recruit', 0], ['gunner', 400], ['sergeant', 600], ['captain', 800], ['major', 1000], ['colonel', 1200], ['general', 1400]])
    expect(rankOf(at(399), 9).tier).toBe('recruit')
    expect(rankOf(at(400), 9).tier).toBe('gunner')
    expect(rankOf(at(1399), 9).tier).toBe('colonel')
    expect(rankOf(at(1400), 9).tier).toBe('general')
    expect(rankOf(at(2600), 9).tier).toBe('general')
  })
  it('split into three divisions, III lowest, and the top tier has none', () => {
    expect(rankOf(at(400), 9).division).toBe(3)
    expect(rankOf(at(466), 9).division).toBe(3)
    expect(rankOf(at(467), 9).division).toBe(2)
    expect(rankOf(at(533), 9).division).toBe(2)
    expect(rankOf(at(534), 9).division).toBe(1)
    expect(rankOf(at(599), 9).division).toBe(1)
    expect(rankOf(at(1500), 9).division).toBe(0)
  })
  it('say how far through the division a player is', () => {
    const r = rankOf(at(500), 9)
    expect(r.points).toBe(500)
    expect(r.into).toBe(33)
    expect(r.span).toBe(67)
    expect(rankOf(at(0), 9)).toMatchObject({ tier: 'recruit', division: 3, into: 0 })
  })
  it('keep a player in placement for the first few rated matches', () => {
    expect(PLACEMENT).toBe(5)
    expect(rankOf(at(900), 3)).toMatchObject({ placed: false, left: 2 })
    expect(rankOf(at(900), 5)).toMatchObject({ placed: true, left: 0 })
  })
  it('take a tier away only once the player is well below its floor', () => {
    expect(rankOf(at(790), 9, 'captain')).toMatchObject({ tier: 'captain', division: 3, into: 0 })
    expect(rankOf(at(775), 9, 'captain').tier).toBe('captain')
    expect(rankOf(at(774), 9, 'captain').tier).toBe('sergeant')
    // the guard holds a tier, it never grants one, and it does not hold two tiers up
    expect(rankOf(at(790), 9, 'sergeant').tier).toBe('sergeant')
    expect(rankOf(at(590), 9, 'captain').tier).toBe('gunner')
    expect(rankOf(at(790), 9, 'nonsense').tier).toBe('sergeant')
  })
  it('tell a promotion from a demotion from a move inside a division', () => {
    expect(rankChange(rankOf(at(460), 9), rankOf(at(470), 9))).toBe('up')
    expect(rankChange(rankOf(at(610), 9), rankOf(at(590), 9, 'sergeant'))).toBe(null)
    expect(rankChange(rankOf(at(610), 9), rankOf(at(560), 9, 'sergeant'))).toBe('down')
    expect(rankChange(rankOf(at(410), 9), rankOf(at(420), 9))).toBe(null)
    // leaving placement is not a promotion: there was no rank before
    expect(rankChange(rankOf(at(410), 4), rankOf(at(900), 5))).toBe(null)
  })
  it('count up from 1 for recruit to 7 for general, and as 0 with no rank yet', () => {
    expect(TIERS.map(t => tierLevel(t.id, true))).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(tierLevel('general', false)).toBe(0)
    expect(tierLevel('nonsense', true)).toBe(0)
    expect(tierLevel('', true)).toBe(0)
  })
  it('have the words they are shown with', () => {
    const E = en as Record<string, string>
    for (const t of TIERS) expect(E[`rank.${t.id}`], t.id).toBeTruthy()
    for (const k of ['rank.placement', 'rank.points', 'rank.division.1', 'rank.division.2', 'rank.division.3', 'rank.next', 'rank.settling', 'rank.sure', 'rank.promoted', 'rank.demoted']) expect(E[k], k).toBeTruthy()
  })
})
