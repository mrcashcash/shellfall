import { describe, expect, it } from 'vitest'
import { MEDALS, earned } from '../src/shared/achievements'
import type { MatchView } from '../src/shared/match'

type P = MatchView['players'][number]
const p = (id: string, score: number, more: Partial<P> = {}) => ({ id, score, kills: 0, bot: 0, stats: { shots: 0, hits: 0, dmg: 0, best: 0, crates: 0 }, ...more }) as P
const view = (players: P[], config: Partial<MatchView['config']> = {}) => ({ players, config: config as MatchView['config'] })

describe('medals', () => {
  it('has a name and a way to earn each one, with no repeats', () => {
    expect(new Set(MEDALS.map(m => m.id)).size).toBe(MEDALS.length)
    for (const m of MEDALS) { expect(m.name).toBeTruthy(); expect(m.how).toBeTruthy() }
  })
  it('gives nothing for losing quietly', () => {
    expect(earned(view([p('a', 10), p('b', 50)]), 'a')).toEqual([])
  })
  it('rewards a win, and says what kind of win it was', () => {
    expect(earned(view([p('a', 90), p('b', 50)]), 'a')).toEqual(['first-win'])
    expect(earned(view([p('a', 90), p('b', 50, { bot: 3 })], { mode: 'hill' }), 'a')).toEqual(['first-win', 'giant-killer', 'king'])
    expect(earned(view([p('a', 90), p('b', 1)], { mode: 'flag', rules: { weather: 'storm' } as never }), 'a')).toEqual(['first-win', 'courier', 'storm-rider'])
    expect(earned(view([p('a', 9), p('b', 1), p('c', 1), p('d', 1), p('e', 1), p('f', 1)], { mode: 'bare' }), 'a')).toEqual(['first-win', 'full-house', 'bare-hands'])
  })
  it('rewards shooting, whoever wins', () => {
    const me = p('a', 0, { kills: 3, stats: { shots: 6, hits: 3, dmg: 200, best: 60, crates: 3 } })
    expect(earned(view([me, p('b', 50)]), 'a')).toEqual(['sharpshooter', 'heavy-hitter', 'clean-sweep', 'crate-hunter'])
    const few = p('a', 0, { stats: { shots: 5, hits: 5, dmg: 10, best: 59, crates: 2 } })
    expect(earned(view([few, p('b', 50)]), 'a')).toEqual([])
  })
  it('judges the range by score, not by beating anyone', () => {
    expect(earned(view([p('a', 1500, { kills: 9 })], { mode: 'range' }), 'a')).toEqual(['marksman'])
    expect(earned(view([p('a', 1499)], { mode: 'range' }), 'a')).toEqual([])
  })
  it('counts campaign levels won', () => {
    expect(earned(view([p('a', 0), p('b', 5)]), 'a', [1, 2, 3, 1, 1])).toEqual(['halfway'])
    expect(earned(view([p('a', 0), p('b', 5)]), 'a', Array(10).fill(1))).toEqual(['halfway', 'veteran'])
    expect(earned(view([p('a', 0), p('b', 5)]), 'a', [1, 0, 3, 0])).toEqual([])
  })
})
