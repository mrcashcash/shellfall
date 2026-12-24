import { describe, expect, it } from 'vitest'
import { boardCell, boardColumns, boardUrl, type BoardTab } from '../src/shared/boardRows'
import { dayOf, weekKey } from '../src/shared/daily'

const NOON = Date.UTC(2026, 11, 24, 12)

describe('boardUrl', () => {
  it('gives each tab its address', () => {
    expect(boardUrl('all', NOON)).toBe('/api/leaderboard')
    expect(boardUrl('week', NOON)).toBe('/api/leaderboard?span=week')
    expect(boardUrl('season', NOON)).toBe('/api/leaderboard?span=season')
    expect(boardUrl('marksman', NOON)).toBe('/api/leaderboard?span=marksman')
    expect(boardUrl('daily', NOON)).toBe('/api/daily/2026-12-24')
    expect(boardUrl('daily', NOON)).toBe(`/api/daily/${dayOf(NOON)}`)
    expect(boardUrl('twist', NOON)).toBe(`/api/daily/${weekKey(NOON)}`)
  })
})

describe('boardColumns', () => {
  const keys = (tab: BoardTab) => boardColumns(tab).map(c => `${c.key}:${c.label}`)
  it('shows points, wins and matches on the rating tables', () => {
    for (const tab of ['all', 'week', 'season'] as const) expect(keys(tab)).toEqual(['points:tables.points', 'won:tables.won', 'played:tables.played'])
  })
  it('shows grade, hit rate and shots for marksmen', () => {
    expect(keys('marksman')).toEqual(['grade:tables.grade', 'hitRate:tables.hitRate', 'shots:tables.shots'])
  })
  it('shows only the score on the challenges', () => {
    for (const tab of ['daily', 'twist'] as const) expect(keys(tab)).toEqual(['score:tables.score'])
  })
  it('marks every column as a number', () => {
    for (const tab of ['all', 'week', 'season', 'marksman', 'daily', 'twist'] as const) expect(boardColumns(tab).every(c => c.num)).toBe(true)
  })
})

describe('boardCell', () => {
  it('rounds plain numbers', () => {
    expect(boardCell({ points: 812.6 }, 'points')).toBe('813')
    expect(boardCell({ score: 40 }, 'score')).toBe('40')
    expect(boardCell({ won: 0 }, 'won')).toBe('0')
  })
  it('shows the hit rate as a whole percent', () => {
    expect(boardCell({ hitRate: 0.42 }, 'hitRate')).toBe('42%')
    expect(boardCell({ hitRate: 0.555 }, 'hitRate')).toBe('56%')
    expect(boardCell({ hitRate: 1 }, 'hitRate')).toBe('100%')
    expect(boardCell({ hitRate: 0 }, 'hitRate')).toBe('0%')
  })
  it('shows the grade as its letter then its score', () => {
    expect(boardCell({ grade: 72, letter: 'A' }, 'grade')).toBe('A 72')
    expect(boardCell({ grade: 95.4, letter: 'S' }, 'grade')).toBe('S 95')
  })
  it('leaves out a letter it does not know', () => {
    expect(boardCell({ grade: 72, letter: '<b>' }, 'grade')).toBe('72')
    expect(boardCell({ grade: 72, letter: 5 }, 'grade')).toBe('72')
    expect(boardCell({ grade: 72 }, 'grade')).toBe('72')
  })
  it('reads anything missing or not a number as nought', () => {
    expect(boardCell({}, 'points')).toBe('0')
    expect(boardCell({ points: 'lots' }, 'points')).toBe('0')
    expect(boardCell({ points: null }, 'points')).toBe('0')
    expect(boardCell({ points: NaN }, 'points')).toBe('0')
    expect(boardCell({ points: Infinity }, 'points')).toBe('0')
    expect(boardCell({ points: '12' }, 'points')).toBe('0')
    expect(boardCell({ hitRate: 'half' }, 'hitRate')).toBe('0%')
    expect(boardCell({ letter: 'B' }, 'grade')).toBe('B 0')
    expect(boardCell({}, 'grade')).toBe('0')
  })
})
