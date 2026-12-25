import { gainsOf } from '../../shared/level'
import { MAPS, leadingMap, type MatchView, type Vote } from '../../shared/match'
import type { MapId } from '../../shared/types'
import type { ProfileRank } from '../../shared/rated'
import { PLACEMENT } from '../../shared/tiers'

/** How the match went for the one looking at the results. Someone who only watched has no stake in it. */
export type Mood = 'won' | 'lost' | 'draw' | 'watched'

export interface Headline {
  /** which line to show: a winner by name, a winning side, a tie at the top, or sides that finish level */
  key: 'over.win' | 'over.team.win' | 'over.tie' | 'over.level'
  /** what the line needs filled in; `team` is the side's number, for the screen to put into words */
  args: { name?: string; team?: number }
  mood: Mood
}

const rank = <P extends { score: number; kills: number }>(list: readonly P[]): P[] => [...list].sort((a, b) => b.score - a.score || b.kills - a.kills)

/** The line at the head of the results, and what it means for `you`. It ranks as the table under it does. */
export function headline(v: Pick<MatchView, 'players' | 'config'>, you: string): Headline {
  const me = v.players.find(p => p.id === you)
  if (v.config.teams) {
    const sides = [0, 1].map(t => ({ t, score: v.players.filter(p => p.team === t).reduce((s, p) => s + p.score, 0) })).sort((a, b) => b.score - a.score)
    if (sides[0].score === sides[1].score) return { key: 'over.level', args: {}, mood: me ? 'draw' : 'watched' }
    return { key: 'over.team.win', args: { team: sides[0].t }, mood: !me ? 'watched' : me.team === sides[0].t ? 'won' : 'lost' }
  }
  const ranked = rank(v.players), top = ranked[0]
  if (ranked.length > 1 && ranked[1].score === top.score) return { key: 'over.tie', args: {}, mood: !me ? 'watched' : me.score === top.score ? 'draw' : 'lost' }
  return { key: 'over.win', args: { name: top.name }, mood: !me ? 'watched' : top.id === you ? 'won' : 'lost' }
}

/** the most tanks the banner has room for */
export const BANNER_ROOM = 4

/** Whose tanks stand on the banner, best first: the winner, those level at the top, or the winning side. Nobody when the sides finish level. */
export function winnersOf(v: Pick<MatchView, 'players' | 'config'>): string[] {
  const ranked = rank(v.players)
  if (!ranked.length) return []
  const h = headline(v, '')
  const who = h.key === 'over.level' ? [] : h.key === 'over.team.win' ? ranked.filter(p => p.team === h.args.team) : ranked.filter(p => p.score === ranked[0].score)
  return who.slice(0, BANNER_ROOM).map(p => p.id)
}

/** The experience this match is worth to `you`, worked out as the server does it. For show only: the server gives it. */
export function xpOfMatch(v: Pick<MatchView, 'players' | 'config'>, you: string): number {
  const players = v.players.map(p => ({ id: p.id, name: p.name, score: p.score, kills: p.kills ?? 0, bot: p.bot ?? 0, finished: !!p.bot || p.connected !== false, place: 1 + v.players.filter(q => q.score > p.score).length }))
  return gainsOf({ mode: v.config.mode ?? 'classic', players }).find(g => g.id === you)?.xp ?? 0
}

/** The medals the match just finished added to this player's tally, for the results to show large. Set as the match ends. */
export const justWon: { ids: string[] } = { ids: [] }

/** What the results say of the player's rank after the match. The screen puts the rank's name into `args` where the line wants one. */
export interface RankLine {
  headline: { key: 'over.rank.gain' | 'over.rank.loss' | 'over.rank.same' | 'over.rank.placement' | 'over.rank.placed'; args: Record<string, string | number> }
  /** set when the match took them up or down a division or tier */
  moved: 'up' | 'down' | null
  /** why the match counted for less than usual, when it did */
  note: 'repeat' | 'left' | 'bots' | null
}

/** a change older than this belongs to an earlier match */
const FRESH = 10 * 60_000

/** Whether the match just finished counts toward rank, as far as the browser can tell: the server has the last word. */
export function ratedView(v: Pick<MatchView, 'players' | 'config' | 'banked'>): boolean {
  return !v.banked && v.players.length >= 2 && v.players.some(p => !p.bot) && v.config.mode !== 'range' && !v.config.daily && v.config.campaign == null
}

/**
 * The rank line for the results, from the newest change the server holds. Null when there is nothing to say: the match
 * was not rated, the server sent no standing, or the newest change is not from this match.
 */
export function rankLine(last: { at: number; delta: number; note: string; moved: string } | null | undefined, standing: ProfileRank | undefined, now: number, rated: boolean): RankLine | null {
  if (!rated || !last || !standing || Math.abs(now - last.at) > FRESH) return null
  const { rank } = standing
  const headline: RankLine['headline'] = !rank.placed ? { key: 'over.rank.placement', args: { n: PLACEMENT - rank.left, total: PLACEMENT } }
    // the fifth rated match is the one that ends placement
    : standing.rated === PLACEMENT ? { key: 'over.rank.placed', args: {} }
    : last.delta > 0 ? { key: 'over.rank.gain', args: { n: last.delta } }
    : last.delta < 0 ? { key: 'over.rank.loss', args: { n: '−' + Math.abs(last.delta) } }
    : { key: 'over.rank.same', args: {} }
  return {
    headline,
    moved: last.moved === 'up' || last.moved === 'down' ? last.moved : null,
    note: last.note === 'repeat' || last.note === 'left' || last.note === 'bots' ? last.note : null,
  }
}

/** What the strip of votes under the results shows to `you`. */
export interface VoteBar {
  /** only the people who played may vote; someone watching sees the tallies */
  canVote: boolean
  /** whether `you` have asked for another match */
  again: boolean
  count: { n: number; of: number }
  /** every map in list order with its votes, or null where the room does not choose its map */
  maps: { id: MapId; votes: number; mine: boolean }[] | null
  /** the map the next match would be played on, once anyone has voted for one */
  leader: MapId | null
}

/** The votes as the results show them. Null when there is nothing to vote on: a level, a club match, or nobody else to agree with. */
export function voteBar(v: Pick<MatchView, 'players' | 'config' | 'votes'>, you: string): VoteBar | null {
  const votes = v.votes
  if (!votes || votes.of < 2 || v.config.campaign != null || v.config.clubMatch) return null
  const any = MAPS.some(id => (votes.maps[id] ?? 0) > 0)
  return {
    canVote: v.players.some(p => p.id === you && !p.bot && p.connected !== false),
    again: !!votes.mine?.again,
    count: { n: votes.again, of: votes.of },
    maps: votes.open ? MAPS.map(id => ({ id, votes: votes.maps[id] ?? 0, mine: votes.mine?.map === id })) : null,
    leader: votes.open && any ? leadingMap(votes.maps, v.config.map) : null,
  }
}

/** What the results of an open game show in place of the votes: one button for the next game at the same table. */
export interface TableBar {
  /** only the people who played, and are still here, may stay */
  canVote: boolean
  /** whether `you` have said they are staying */
  staying: boolean
  count: { n: number; of: number }
}

/** Null anywhere but an open game. Nobody hosts one and its map is not chosen, so staying is all there is to say, even alone. */
export function sameTable(v: Pick<MatchView, 'players' | 'config' | 'votes'>, you: string): TableBar | null {
  if (!v.config.queue || !v.votes) return null
  return {
    canVote: v.players.some(p => p.id === you && !p.bot && p.connected !== false),
    staying: !!v.votes.mine?.again,
    count: { n: v.votes.again, of: v.votes.of },
  }
}

/** The whole vote to send after one press: 'again' flips that half, a map chooses it, or takes it back if it was already chosen. */
export function changedVote(mine: Vote | undefined, what: 'again' | MapId): Vote {
  if (what === 'again') return { ...mine, again: !mine?.again }
  const { map, ...rest } = mine ?? {}
  return map === what ? rest : { ...rest, map: what }
}
