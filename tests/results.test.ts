import { describe, expect, it } from 'vitest'
import type { MatchView } from '../src/shared/match'
import { headline, winnersOf } from '../src/client/ui/results'

const p = (id: string, score: number, team?: number) => ({ id, name: id.toUpperCase(), score, kills: 0, team })
const view = (players: ReturnType<typeof p>[], config: Record<string, unknown> = {}) => ({ players, config } as unknown as MatchView)

describe('the line at the head of the results', () => {
  it('names the winner, and tells the winner they won', () => {
    const v = view([p('a', 300), p('b', 120)])
    expect(headline(v, 'a')).toEqual({ key: 'over.win', args: { name: 'A' }, mood: 'won' })
    expect(headline(v, 'b')).toEqual({ key: 'over.win', args: { name: 'A' }, mood: 'lost' })
  })
  it('calls a shared top score a tie, a draw for those level at the top and a loss for the rest', () => {
    const v = view([p('a', 200), p('b', 200), p('c', 10)])
    expect(headline(v, 'a')).toEqual({ key: 'over.tie', args: {}, mood: 'draw' })
    expect(headline(v, 'c').mood).toBe('lost')
  })
  it('breaks a tie on score by kills when it picks who to name, as the table does', () => {
    const v = view([{ ...p('a', 200), kills: 1 }, { ...p('b', 200), kills: 3 }])
    expect(headline(v, 'b').key).toBe('over.tie')
  })
  it('ranks the sides in a team match by what their members scored together', () => {
    const v = view([p('a', 50, 0), p('b', 40, 0), p('c', 80, 1), p('d', 0, 1)], { teams: true })
    expect(headline(v, 'b')).toEqual({ key: 'over.team.win', args: { team: 0 }, mood: 'won' })
    expect(headline(v, 'c').mood).toBe('lost')
  })
  it('calls level sides level', () => {
    const v = view([p('a', 50, 0), p('c', 50, 1)], { teams: true })
    expect(headline(v, 'a')).toEqual({ key: 'over.level', args: {}, mood: 'draw' })
  })
  it('gives someone who only watched no mood of their own', () => {
    expect(headline(view([p('a', 300), p('b', 120)]), 'z').mood).toBe('watched')
  })
})

describe('whose tanks stand on the banner', () => {
  it('is the winner alone', () => {
    expect(winnersOf(view([p('a', 300), p('b', 120)]))).toEqual(['a'])
  })
  it('is everyone level at the top in a tie', () => {
    expect(winnersOf(view([p('a', 200), p('b', 200), p('c', 10)]))).toEqual(['a', 'b'])
  })
  it('is the winning side, best scorer first', () => {
    expect(winnersOf(view([p('a', 50, 0), p('b', 40, 0), p('c', 80, 1), p('d', 20, 1)], { teams: true }))).toEqual(['c', 'd'])
  })
  it('is nobody when the sides finish level, or when no one played', () => {
    expect(winnersOf(view([p('a', 50, 0), p('c', 50, 1)], { teams: true }))).toEqual([])
    expect(winnersOf(view([]))).toEqual([])
  })
  it('shows four at most', () => {
    expect(winnersOf(view(['a', 'b', 'c', 'd', 'e', 'f'].map(id => p(id, 100))))).toHaveLength(4)
  })
})

import { xpOfMatch } from '../src/client/ui/results'

const A16 = 'a'.repeat(16), B16 = 'b'.repeat(16)
describe('the experience the results show', () => {
  it('is what the server will give: full among people', () => {
    const v = view([{ ...p(A16, 300), kills: 2 }, p(B16, 120)])
    expect(xpOfMatch(v, A16)).toBe(160)
    expect(xpOfMatch(v, B16)).toBe(52)
  })
  it('is halved against bots alone', () => {
    const v = view([{ ...p(A16, 100), kills: 1 }, { ...p('bot1', 0), bot: 1 } as ReturnType<typeof p>])
    expect(xpOfMatch(v, A16)).toBe(62)
  })
  it('is nothing on the range, or for someone who only watched', () => {
    expect(xpOfMatch(view([p(A16, 900)], { mode: 'range' }), A16)).toBe(0)
    expect(xpOfMatch(view([p(A16, 300), p(B16, 120)]), 'c'.repeat(16))).toBe(0)
  })
})
