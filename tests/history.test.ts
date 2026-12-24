import { describe, expect, it } from 'vitest'
import { deltaText, historyRows, whenText } from '../src/shared/history'
import { en } from '../src/client/lang/en'

const ME = 'aaaaaaaaaaaaaaaa'
const row = (players: unknown, more: object = {}) => ({ at: 1_000, mode: 'classic', map: 'hills', ranked: 0, players: JSON.stringify(players), ...more })

describe('a player\'s recent matches', () => {
  it('says where they placed, out of how many, and who else played', () => {
    const [r] = historyRows([row([{ id: 'b', name: 'Brick', score: 300, place: 1, bot: 1 }, { id: ME, name: 'Ada', score: 120, place: 2, bot: 0 }, { id: 'c', name: 'Cy', score: 10, place: 3, bot: 0 }])], ME)
    expect(r).toEqual({ at: 1_000, mode: 'classic', map: 'hills', ranked: false, delta: null, replay: null, place: 2, of: 3, won: false, score: 120, others: ['Brick', 'Cy'] })
  })
  it('marks a win, and a match that counted toward the rating', () => {
    const [r] = historyRows([row([{ id: ME, name: 'Ada', score: 9, place: 1, bot: 0 }, { id: 'c', name: 'Cy', score: 1, place: 2, bot: 0 }], { ranked: 1 })], ME)
    expect(r.won).toBe(true)
    expect(r.ranked).toBe(true)
  })
  it('does not call a match played alone a win', () => {
    expect(historyRows([row([{ id: ME, name: 'Ada', score: 9, place: 1, bot: 0 }], { mode: 'range' })], ME)[0].won).toBe(false)
  })
  it('leaves out a row it cannot read or that the player is not in, and keeps the order given', () => {
    const rows = historyRows([
      { at: 3, mode: 'classic', map: 'hills', ranked: 0, players: 'not json' },
      row([{ id: 'x', name: 'X', score: 1, place: 1, bot: 0 }], { at: 2 }),
      row([{ id: ME, name: 'Ada', score: 1, place: 1, bot: 0 }, { id: '', name: 'gone', score: 0, place: 2, bot: 0 }], { at: 1 }),
      null as never,
    ], ME)
    expect(rows.map(r => r.at)).toEqual([1])
  })
  it('reads the players whether they arrive as text or already as a list', () => {
    const seats = [{ id: ME, name: 'Ada', score: 5, place: 1, bot: 0 }, { id: 'c', name: 'Cy', score: 1, place: 2, bot: 0 }]
    const [r] = historyRows([{ at: 7, mode: 'classic', map: 'hills', ranked: true, players: seats }], ME)
    expect(r).toMatchObject({ at: 7, place: 1, of: 2, won: true, ranked: true, others: ['Cy'] })
  })
  it('carries what a rated match did to the rank points, and nothing for anything that is not a number', () => {
    const seats = [{ id: ME, name: 'Ada', score: 5, place: 1, bot: 0 }, { id: 'c', name: 'Cy', score: 1, place: 2, bot: 0 }]
    const deltas = [18, -12, 0, null, undefined, NaN, Infinity, '7']
    const rows = historyRows(deltas.map(delta => row(seats, { delta }) as never), ME)
    expect(rows.map(r => r.delta)).toEqual([18, -12, 0, null, null, null, null, null])
  })
  it('writes a change in rank points with its sign, and nothing when there was none to show', () => {
    expect(deltaText(18)).toBe('+18')
    expect(deltaText(-12)).toBe('\u221212')
    expect(deltaText(0)).toBe('0')
    expect(deltaText(7.6)).toBe('+8')
    expect(deltaText(null)).toBe('')
  })
  it('says how long ago in the largest whole unit', () => {
    const now = 10 * 86_400_000
    expect(whenText(now - 20_000, now)).toEqual({ unit: 'now', n: 0 })
    expect(whenText(now - 5 * 60_000, now)).toEqual({ unit: 'min', n: 5 })
    expect(whenText(now - 3 * 3_600_000, now)).toEqual({ unit: 'hour', n: 3 })
    expect(whenText(now - 2 * 86_400_000, now)).toEqual({ unit: 'day', n: 2 })
    // a clock that is behind never gives a time in the future
    expect(whenText(now + 5_000, now)).toEqual({ unit: 'now', n: 0 })
  })
  it('has the words the list is drawn with', () => {
    for (const k of ['profile.history', 'profile.history.none', 'profile.history.won', 'profile.history.place', 'profile.history.vs', 'profile.history.solo', 'profile.history.custom', 'profile.history.pts', 'profile.history.ranked', 'when.now', 'when.min', 'when.hour', 'when.day'])
      expect((en as Record<string, string>)[k], k).toBeTruthy()
  })
})

describe('a kept replay in the list of matches', () => {
  const seats = [{ id: 'me', name: 'Me', score: 10, place: 1 }, { id: 'x', name: 'X', score: 5, place: 2 }]
  const one = (replay: unknown) => historyRows([{ at: 1, mode: 'classic', map: 'hills', ranked: 1, players: seats, replay: replay as string }], 'me')[0]
  it('is carried when it is a replay code', () => {
    expect(one('ABCD2345').replay).toBe('ABCD2345')
  })
  it('is left out when there is none, or when what is stored is not a code', () => {
    expect(one(undefined).replay).toBeNull()
    expect(one(null).replay).toBeNull()
    expect(one('../admin').replay).toBeNull()
    expect(one(12345678).replay).toBeNull()
  })
})
