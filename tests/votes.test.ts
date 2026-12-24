import { describe, expect, it } from 'vitest'
import { SYSTEM, apply, createMatch, leadingMap, mapVotesOpen, publicView, type Action, type Match } from '../src/shared/match'

const T0 = 1000
const ok = (m: Match, by: string, action: Action) => { const fx = apply(m, by, action, T0); expect(fx.filter(e => e.e === 'reject')).toEqual([]) }
const why = (m: Match, by: string, action: Action) => { const fx = apply(m, by, action, T0); return fx[0]?.e === 'reject' ? fx[0].why : null }

/** three people and a bot, their match just finished */
function finished(): Match {
  const m = createMatch('ABCDE', 7)
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['c', 'Cy']]) ok(m, SYSTEM, { a: 'join', id, name })
  ok(m, 'a', { a: 'addBot', skill: 1 })
  ok(m, 'a', { a: 'start' })
  m.phase = 'over'
  return m
}
const tally = (m: Match, viewer?: string) => publicView(m, T0, false, viewer).votes

describe('votes at the end of a match', () => {
  it('are refused while the match is not over', () => {
    const m = finished()
    m.phase = 'playing'
    expect(why(m, 'a', { a: 'vote', again: true })).toBe('the match is not over')
    expect(m.votes).toBeUndefined()
    expect(tally(m)).toBeUndefined()
  })

  it('are only for the people in the room', () => {
    const m = finished()
    const bot = m.players.find(p => p.bot)!.id
    expect(why(m, bot, { a: 'vote', again: true })).toBe('only for players in the match')
    expect(why(m, 'nobody', { a: 'vote', again: true })).toBe('only for players in the match')
    expect(why(m, SYSTEM, { a: 'vote', again: true })).toBe('only for players in the match')
    expect(m.votes).toBeUndefined()
  })

  it('refuse a map that does not exist, and anything that is not a yes or a no', () => {
    const m = finished()
    expect(why(m, 'a', { a: 'vote', map: 'moon' as never })).toBe('no such map')
    expect(why(m, 'a', { a: 'vote', again: 'yes' as never })).toBe('bad vote')
    expect(m.votes).toBeUndefined()
  })

  it('show everyone the tallies, and each person their own vote', () => {
    const m = finished()
    expect(tally(m)).toEqual({ again: 0, of: 3, maps: {}, open: true })
    ok(m, 'a', { a: 'vote', again: true, map: 'canyon' })
    ok(m, 'b', { a: 'vote', map: 'canyon' })
    expect(tally(m)).toEqual({ again: 1, of: 3, maps: { canyon: 2 }, open: true })
    expect(tally(m, 'a')!.mine).toEqual({ again: true, map: 'canyon' })
    expect(tally(m, 'b')!.mine).toEqual({ map: 'canyon' })
    expect(tally(m, 'c')!.mine).toBeUndefined()
  })

  it('replace the vote a person gave before', () => {
    const m = finished()
    ok(m, 'a', { a: 'vote', again: true, map: 'canyon' })
    ok(m, 'a', { a: 'vote', map: 'peaks' })
    expect(m.votes).toEqual({ a: { map: 'peaks' } })
    expect(tally(m)).toMatchObject({ again: 0, maps: { peaks: 1 } })
    // a vote with nothing in it takes the vote back
    ok(m, 'a', { a: 'vote', again: false })
    expect(m.votes).toEqual({})
  })

  it('are dropped when the person leaves', () => {
    const m = finished()
    ok(m, 'a', { a: 'vote', again: true, map: 'canyon' })
    ok(m, SYSTEM, { a: 'connected', id: 'a', on: false })
    expect(m.votes).toEqual({})
    expect(tally(m)).toEqual({ again: 0, of: 2, maps: {}, open: true })
    ok(m, 'b', { a: 'vote', map: 'peaks' })
    ok(m, SYSTEM, { a: 'leave', id: 'b' })
    expect(m.votes).toEqual({})
  })

  it('pick the map the host goes back to the lobby with', () => {
    const m = finished()
    ok(m, 'b', { a: 'vote', map: 'peaks' })
    ok(m, 'c', { a: 'vote', map: 'peaks' })
    ok(m, 'a', { a: 'vote', map: 'islands' })
    ok(m, 'a', { a: 'rematch' })
    expect(m.phase).toBe('lobby')
    expect(m.config.map).toBe('peaks')
    expect(m.votes).toBeUndefined()
  })

  it('settle a tie for the map in play, or else the first on the list', () => {
    expect(leadingMap({}, 'plains')).toBe('plains')
    expect(leadingMap({ peaks: 2, canyon: 1 }, 'hills')).toBe('peaks')
    expect(leadingMap({ peaks: 1, canyon: 1 }, 'canyon')).toBe('canyon')
    expect(leadingMap({ peaks: 1, canyon: 1 }, 'peaks')).toBe('peaks')
    expect(leadingMap({ peaks: 1, canyon: 1, islands: 1 }, 'hills')).toBe('islands')
    // a count that means nothing is no vote at all
    expect(leadingMap({ peaks: 0 }, 'hills')).toBe('hills')
  })

  it('refuse a map vote where the room does not choose its own map', () => {
    const base = createMatch('A', 1).config
    expect(mapVotesOpen(base)).toBe(true)
    for (const c of [{ custom: true }, { campaign: 0 }, { daily: '2026-12-24' }, { tournament: { code: 'A', round: 0, slot: 0 } }]) expect(mapVotesOpen({ ...base, ...c })).toBe(false)
    for (const c of [{ custom: true }, { campaign: 2 }, { daily: '2026-12-24' }]) {
      const m = finished()
      Object.assign(m.config, c)
      expect(why(m, 'a', { a: 'vote', map: 'peaks' })).toBe('the map is set for this room')
      expect(tally(m)!.open).toBe(false)
      // they may still say they want another match
      ok(m, 'a', { a: 'vote', again: true })
      ok(m, 'a', { a: 'rematch' })
      expect(m.config.map).toBe('hills')
    }
    const cup = finished()
    cup.config.tournament = { code: 'A', round: 0, slot: 0 }
    expect(why(cup, 'a', { a: 'vote', map: 'peaks' })).toBe('not in a tournament match')
    expect(why(cup, 'a', { a: 'vote', again: true })).toBe('not in a tournament match')
  })

  it('start the rematch at once when everyone connected wants it', () => {
    const m = finished()
    ok(m, 'a', { a: 'vote', again: true, map: 'canyon' })
    ok(m, 'b', { a: 'vote', again: true, map: 'canyon' })
    expect(m.phase).toBe('over')
    const fx = apply(m, 'c', { a: 'vote', again: true }, T0)
    expect(fx).toEqual([{ e: 'state' }])
    expect(m.phase).toBe('lobby')
    expect(m.config.map).toBe('canyon')
    expect(m.votes).toBeUndefined()
    expect(m.players.every(p => p.score === 0)).toBe(true)
    expect(tally(m)).toBeUndefined()
  })

  it('do not wait for someone who has gone, but never start for one person alone', () => {
    const m = finished()
    ok(m, 'a', { a: 'vote', again: true })
    ok(m, 'b', { a: 'vote', again: true })
    ok(m, SYSTEM, { a: 'connected', id: 'c', on: false })
    expect(m.phase).toBe('lobby')
    expect(m.players.map(p => p.id)).not.toContain('c')

    const solo = finished()
    ok(solo, SYSTEM, { a: 'connected', id: 'b', on: false })
    ok(solo, SYSTEM, { a: 'connected', id: 'c', on: false })
    ok(solo, 'a', { a: 'vote', again: true })
    expect(solo.phase).toBe('over')
  })

  it('leave the host free to start again with no votes, and nobody else', () => {
    const m = finished()
    m.config.map = 'plains'
    expect(why(m, 'b', { a: 'rematch' })).toBe('only the host can do that')
    ok(m, 'a', { a: 'rematch' })
    expect(m.phase).toBe('lobby')
    expect(m.config.map).toBe('plains')
  })

  it('are gone by the time the next match starts', () => {
    const m = finished()
    ok(m, 'a', { a: 'rematch' })
    m.votes = { a: { again: true } }
    ok(m, 'a', { a: 'start' })
    expect(m.votes).toBeUndefined()
  })
})
