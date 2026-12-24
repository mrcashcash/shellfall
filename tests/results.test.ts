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

import type { ProfileRank } from '../src/shared/rated'
import { rankLine, ratedView } from '../src/client/ui/results'

const NOW = 1_800_000_000_000
const change = (delta: number, more: Partial<{ at: number; note: string; moved: string }> = {}) => ({ at: NOW - 4000, points: 800 + delta, delta, note: '', moved: '', ...more })
const standing = (left: number, games: number) => ({
  rank: { tier: 'captain', division: 2, points: 870, into: 3, span: 67, placed: left === 0, left },
  sure: true, next: null, rated: games, history: Array.from({ length: games }, (_, i) => ({ at: NOW - (games - i) * 1000 })),
} as unknown as ProfileRank)

describe('the rank line on the results', () => {
  it('says how many points a rated match gave or took, the loss with a real minus sign', () => {
    expect(rankLine(change(18), standing(0, 9), NOW, true)).toEqual({ headline: { key: 'over.rank.gain', args: { n: 18 } }, moved: null, note: null })
    expect(rankLine(change(-12), standing(0, 9), NOW, true)?.headline).toEqual({ key: 'over.rank.loss', args: { n: '−12' } })
    expect(rankLine(change(0), standing(0, 9), NOW, true)?.headline).toEqual({ key: 'over.rank.same', args: {} })
  })
  it('counts the placement matches played while the player is unplaced', () => {
    expect(rankLine(change(30), standing(3, 2), NOW, true)?.headline).toEqual({ key: 'over.rank.placement', args: { n: 2, total: 5 } })
  })
  it('says placement is done when the fifth rated match has just finished, and leaves the name to the screen', () => {
    expect(rankLine(change(30), standing(0, 5), NOW, true)?.headline).toEqual({ key: 'over.rank.placed', args: {} })
    expect(rankLine(change(30), standing(0, 6), NOW, true)?.headline.key).toBe('over.rank.gain')
  })
  it('passes on a move up or down and why the match counted for less, and nothing it does not know', () => {
    expect(rankLine(change(20, { moved: 'up', note: 'bots' }), standing(0, 9), NOW, true)).toMatchObject({ moved: 'up', note: 'bots' })
    expect(rankLine(change(-20, { moved: 'down', note: 'left' }), standing(0, 9), NOW, true)).toMatchObject({ moved: 'down', note: 'left' })
    expect(rankLine(change(5, { moved: 'sideways', note: 'weather' }), standing(0, 9), NOW, true)).toMatchObject({ moved: null, note: null })
    expect(rankLine(change(5, { note: 'repeat' }), standing(0, 9), NOW, true)?.note).toBe('repeat')
  })
  it('shows nothing for a match that was not rated, or with nothing to go on', () => {
    expect(rankLine(change(18), standing(0, 9), NOW, false)).toBeNull()
    expect(rankLine(null, standing(0, 9), NOW, true)).toBeNull()
    expect(rankLine(undefined, standing(0, 9), NOW, true)).toBeNull()
    expect(rankLine(change(18), undefined, NOW, true)).toBeNull()
  })
  it('goes by the matches rated, not by how much history is kept, to tell the end of placement', () => {
    const veteran = { ...standing(0, 5), rated: 45 } as unknown as ProfileRank
    expect(rankLine(change(30), veteran, NOW, true)?.headline.key).toBe('over.rank.gain')
  })
  it('does not call a match rated when someone brought their own money', () => {
    const v = { players: [{ bot: 0 }, { bot: 0 }], config: { mode: 'classic' } }
    expect(ratedView(v as never)).toBe(true)
    expect(ratedView({ ...v, banked: true } as never)).toBe(false)
  })
  it('shows nothing for a change left over from an earlier match', () => {
    const TEN = 10 * 60_000
    expect(rankLine(change(18, { at: NOW - TEN - 1 }), standing(0, 9), NOW, true)).toBeNull()
    expect(rankLine(change(18, { at: NOW + TEN + 1 }), standing(0, 9), NOW, true)).toBeNull()
    expect(rankLine(change(18, { at: NOW - TEN }), standing(0, 9), NOW, true)).not.toBeNull()
    expect(rankLine(change(18, { at: NOW + TEN }), standing(0, 9), NOW, true)).not.toBeNull()
  })
})

describe('whether the match counts toward rank, as far as the browser can tell', () => {
  const bot = (id: string) => ({ ...p(id, 0), bot: 1 }) as ReturnType<typeof p>
  it('counts between two people, or one person and a bot', () => {
    expect(ratedView(view([p('a', 300), p('b', 120)]))).toBe(true)
    expect(ratedView(view([p('a', 300), bot('x')], { mode: 'classic', campaign: null, daily: null }))).toBe(true)
  })
  it('does not count alone, or among bots only', () => {
    expect(ratedView(view([p('a', 300)]))).toBe(false)
    expect(ratedView(view([bot('x'), bot('y')]))).toBe(false)
  })
  it('does not count on the range, in a daily challenge or on a campaign level', () => {
    const two = [p('a', 300), p('b', 120)]
    expect(ratedView(view(two, { mode: 'range' }))).toBe(false)
    expect(ratedView(view(two, { daily: '2026-12-24' }))).toBe(false)
    expect(ratedView(view(two, { campaign: 0 }))).toBe(false)
  })
})

import { changedVote, voteBar } from '../src/client/ui/results'

describe('the votes under the results', () => {
  const seat = (id: string, bot = 0, connected = true) => ({ ...p(id, 0), bot, connected })
  const over = (votes: MatchView['votes'], config: Record<string, unknown> = { map: 'hills' }) => ({ players: [seat('a'), seat('b'), seat('bot1', 1)], config, votes } as unknown as MatchView)

  it('show the count, the maps in list order, and what the viewer chose', () => {
    const bar = voteBar(over({ again: 1, of: 2, maps: { canyon: 1, peaks: 1 }, open: true, mine: { again: true, map: 'peaks' } }), 'a')!
    expect(bar).toMatchObject({ canVote: true, again: true, count: { n: 1, of: 2 }, leader: 'canyon' })
    expect(bar.maps!.map(k => k.id)).toEqual(['hills', 'islands', 'canyon', 'plains', 'peaks'])
    expect(bar.maps!.find(k => k.id === 'peaks')).toEqual({ id: 'peaks', votes: 1, mine: true })
    expect(bar.maps!.find(k => k.id === 'hills')).toEqual({ id: 'hills', votes: 0, mine: false })
  })
  it('name no map while nobody has voted for one, and offer none where the room does not choose', () => {
    expect(voteBar(over({ again: 0, of: 2, maps: {}, open: true }), 'a')).toMatchObject({ again: false, leader: null })
    expect(voteBar(over({ again: 0, of: 2, maps: {}, open: false }), 'a')).toMatchObject({ maps: null, leader: null })
  })
  it('let only the people in the match vote', () => {
    const v = over({ again: 0, of: 2, maps: {}, open: true })
    expect(voteBar(v, 'watcher')!.canVote).toBe(false)
    expect(voteBar(v, 'bot1')!.canVote).toBe(false)
  })
  it('are left out when there is nothing to vote on', () => {
    expect(voteBar(over(undefined), 'a')).toBeNull()
    // alone with bots, the host simply plays again
    expect(voteBar(over({ again: 0, of: 1, maps: {}, open: true }), 'a')).toBeNull()
    // a campaign level has its own buttons
    expect(voteBar(over({ again: 0, of: 2, maps: {}, open: false }, { map: 'hills', campaign: 3 }), 'a')).toBeNull()
  })
  it('change one half of a vote and keep the other', () => {
    expect(changedVote(undefined, 'again')).toEqual({ again: true })
    expect(changedVote({ again: true, map: 'peaks' }, 'again')).toEqual({ again: false, map: 'peaks' })
    expect(changedVote({ again: true }, 'canyon')).toEqual({ again: true, map: 'canyon' })
    // choosing the same map twice takes the choice back
    expect(changedVote({ again: true, map: 'canyon' }, 'canyon')).toEqual({ again: true })
  })
})
